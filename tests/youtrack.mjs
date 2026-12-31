/**
 * Installs the app in a real YouTrack and works it in a browser, with a stand-in for automatio.ai.
 *     npm run build && YOUTRACK=http://localhost:8080 node tests/youtrack.mjs
 * YouTrack must be new, with the administrator admin / admin (the workflow shows how to start it).
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const BASE = process.env.YOUTRACK ?? 'http://localhost:8080';
const PORT = 8766;
const HERE = import.meta.dirname;
const OUT = join(HERE, '..', 'out');
mkdirSync(OUT, {recursive: true});
const NAMES = 'Questions? Ask @admin, @ann or write to garden@ann.example. In code `@ann` stays.';
const ANSWER = `${readFileSync(join(HERE, 'answer.md'), 'utf8')}\n\n${NAMES}`;

// The service
const calls = [];
const looks = {};
const server = http.createServer(async (request, response) => {
  let text = '';
  for await (const part of request) text += part;
  const path = request.url.replace('/api/v1', '');
  calls.push({method: request.method, path, body: text ? JSON.parse(text) : undefined, agent: request.headers['user-agent']});
  const send = (code, body) => response.writeHead(code, {'content-type': 'application/json'}).end(JSON.stringify(body));
  if (request.headers.authorization !== 'Bearer test-key') return send(401, {error: 'This API key is not valid.'});
  if (path === '/agent') {
    const goal = calls.at(-1).body.goal;
    if (goal.startsWith('no credits')) return send(402, {error: 'No credits left.', remedy: {action: 'Add credits at https://automatio.ai/pricing.'}});
    const job = goal.startsWith('ask back') ? 'job-back' : `job-${calls.length}`;
    looks[job] = 0;
    return send(202, {jobId: job});
  }
  const job = path.replace('/agent/', '');
  if (!(job in looks)) return send(404, {error: 'Not found.'});
  if (looks[job]++ < 1) return send(200, {jobId: job, status: 'running'});
  if (job === 'job-back') return send(200, {jobId: job, status: 'awaiting_input'});
  return send(200, {jobId: job, status: 'completed', result: ANSWER});
}).listen(PORT);

// YouTrack
const json = async (response) => {
  const text = await response.text();
  if (!response.ok || text.startsWith('<')) throw new Error(`${response.url} ${response.status} ${text.slice(0, 600)}`);
  return text ? JSON.parse(text) : undefined;
};
const basic = (login) => `Basic ${Buffer.from(`${login}:${login}`).toString('base64')}`;
const hub = (path, body, login = 'admin') => fetch(`${BASE}/hub/api/rest${path}`, {method: body ? 'POST' : 'GET', headers: {authorization: basic(login), accept: 'application/json', 'content-type': 'application/json'}, body: body && JSON.stringify(body)}).then(json);
const api = (token, path, body, raw = false) => fetch(`${BASE}/api${path}`, {method: body ? 'POST' : 'GET', headers: {authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json'}, body: body && JSON.stringify(body)}).then((response) => (raw ? response : json(response)));

let service;
for (let left = 150; !service; left--) {
  try { service = (await hub('/services?fields=id,applicationName')).services.find((one) => one.applicationName === 'YouTrack'); } catch (error) { if (!left) throw error; }
  if (!service) { assert.ok(left, 'YouTrack is ready'); await new Promise((done) => setTimeout(done, 3000)); }
}
const scope = [{id: '0-0-0-0-0'}, {id: service.id}];
const tokenOf = async (login) => (await hub('/users/me/permanenttokens?fields=id,token', {name: `test-${Date.now()}`, scope}, login)).token;
const admin = await tokenOf('admin');
let me;
for (let left = 60; !me; left--) {
  try { me = await api(admin, '/users/me?fields=id,login'); } catch (error) { if (!left) throw error; await new Promise((done) => setTimeout(done, 3000)); }
}
const project = await api(admin, '/admin/projects?fields=id,shortName', {name: 'Garden shop', shortName: 'SHOP', leader: {id: me.id}});
const issue = await api(admin, '/issues?fields=id,idReadable', {project: {id: project.id}, summary: 'Write the planting guide for the autumn page', description: 'We need one table: what to plant from **September** to November, and how deep.'});
console.log('issue', issue.idReadable);

const cli = (...words) => execFileSync('npx', ['youtrack-app', ...words, '--host', BASE, '--token', admin], {encoding: 'utf8'});
const copy = mkdtempSync(join(tmpdir(), 'automatio-'));
cpSync(join(HERE, '..', 'dist'), copy, {recursive: true});
const backend = readFileSync(join(copy, 'backend.js'), 'utf8');
assert.ok(backend.includes("'https://automatio.ai/api/v1'"));
writeFileSync(join(copy, 'backend.js'), backend.replace('https://automatio.ai/api/v1', `http://localhost:${PORT}/api/v1`));
writeFileSync(join(OUT, 'note.txt'), 'here');
console.log(cli('app', 'upload', '--directory', copy));
console.log(cli('app', 'attach', '--app', 'automatio', '--project', 'SHOP'));
console.log(cli('app', 'enable', '--app', 'automatio'));
const setKey = (key) => cli('app', 'settings-set', '--app', 'automatio', '--settings', JSON.stringify({apiKey: key}));

// Ann is in the project's team, Rita may read issues and not comment, Olaf has an account and no access
const people = {};
for (const login of ['ann', 'rita', 'olaf']) {
  await hub('/users?fields=id', {login, name: login[0].toUpperCase() + login.slice(1), details: [{type: 'LoginuserdetailsJSON', login, password: {type: 'PlainpasswordJSON', value: login}}]});
  for (let left = 20; !people[login]; left--) {
    const users = await api(admin, '/users?fields=id,login&$top=50');
    people[login] = users.find((user) => user.login === login)?.id;
    if (!people[login]) { assert.ok(left, `${login} is not in ${JSON.stringify(users)}`); await new Promise((done) => setTimeout(done, 1500)); }
  }
}
await api(admin, `/admin/projects/${project.id}/team/ownUsers?fields=id`, {id: people.ann});
const roles = await api(admin, '/roles?fields=id,name,permissions(id,key)&$top=50');
const wanted = roles.find((role) => role.name === 'System Admin').permissions.filter((one) => /\.(READ_ISSUE|READ_COMMENT)$|project-read(-basic)?$/.test(one.key));
const reader = await api(admin, '/roles?fields=id,name,permissions(key)', {name: 'Reader', permissions: wanted.map(({id}) => ({id}))}).catch(async (error) => {
  console.log('role', error.message.slice(0, 300));
  const made = await hub('/roles?fields=id', {key: 'reader', name: 'Reader'});
  return api(admin, `/roles/${made.id}?fields=id,name,permissions(key)`, {permissions: wanted.map(({id}) => ({id}))});
});
console.log('reader', JSON.stringify(reader), 'wanted', wanted.map((one) => one.key).join(' '));
await api(admin, '/assignedRoles?fields=id', {scope: {$type: 'GlobalScope'}, holder: {id: people.rita, $type: 'User'}, role: {id: reader.id}, $type: 'AssignedRole'});
const ann = await tokenOf('ann');
const rita = await tokenOf('rita');
const olaf = await tokenOf('olaf');

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1280, height: 860}});
page.setDefaultTimeout(20_000);
const requests = [];
page.on('request', (request) => request.url().includes('xtensionEndpoints') && requests.push(request.url()));
page.on('console', (message) => message.type() === 'error' && console.log('page:', message.text().slice(0, 300)));
let shots = 0;
const picture = (name) => page.screenshot({path: join(OUT, `${++shots}-${name}.png`)});
const frame = page.frameLocator('iframe');
const question = frame.getByLabel('Question for the AI agent');
const ask = async (text) => {
  await question.fill(text);
  await frame.getByRole('button', {name: 'Ask', exact: true}).click();
};
const openDialog = async () => {
  await page.locator('[title="Show more"], [aria-label="Show more"]').first().click();
  await page.waitForTimeout(700);
  await picture('menu');
  await page.getByText('Ask Automatio', {exact: true}).click();
  await question.waitFor();
};
try {
  await page.goto(`${BASE}/issue/${issue.idReadable}`);
  await page.locator('input[name=username], #username').first().fill('ann');
  await page.locator('input[name=password], #password').first().fill('ann');
  await page.locator('button[type=submit]').first().click();
  await page.locator('[data-test~="edit-issue-button"]').first().waitFor({timeout: 60_000});
  await page.waitForTimeout(3000);
  if (await page.getByText('Skip the tour').count()) await page.getByText('Skip the tour').click();

  await page.locator('[title="Show more"], [aria-label="Show more"]').first().click();
  await page.getByText('Print issue').waitFor();
  console.log('entry without a key', await page.getByText('Ask Automatio', {exact: true}).count());
  await page.keyboard.press('Escape');
  setKey('wrong-key');
  await page.reload();
  await page.locator('[data-test~="edit-issue-button"]').first().waitFor({timeout: 60_000});
  await page.waitForTimeout(2000);
  await openDialog();
  await ask('When do I plant garlic?');
  await frame.getByText('This API key is not valid.').waitFor({timeout: 30_000});
  setKey('test-key');
  await ask('no credits');
  await frame.getByText('No credits left. Add credits at').waitFor({timeout: 30_000});
  await ask('ask back');
  await frame.getByText('The agent has a question back.').waitFor({timeout: 40_000});

  await frame.getByRole('checkbox').check({force: true});
  await ask('What can we plant from September to November?');
  await frame.getByText('The agent is working.').waitFor();
  await picture('working');
  await frame.getByRole('table').waitFor({timeout: 40_000});
  await picture('answer');
  const goal = calls.filter((call) => call.path === '/agent').at(-1).body.goal;
  assert.equal(goal, `What can we plant from September to November?\n\nMy question is about this issue in YouTrack:\n\nSHOP-1 ${'Write the planting guide for the autumn page'}\n\nWe need one table: what to plant from **September** to November, and how deep.`);
  await frame.getByRole('button', {name: 'Add as comment'}).click();
  await frame.getByRole('button', {name: 'Added'}).waitFor();
  const comments = await api(admin, `/issues/${issue.idReadable}/comments?fields=text,author(login)`);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].author.login, 'ann');
  assert.ok(comments[0].text.includes('| **Garlic** |'));
  // An answer may not call people: the same words typed by a person do, the comment of the app does not
  const typed = await api(admin, `/issues/${issue.idReadable}/comments?fields=textPreview`, {text: NAMES});
  const [{textPreview, text}] = await api(admin, `/issues/${issue.idReadable}/comments?fields=text,textPreview`);
  const names = (html) => (html.match(/<a[^>]*(?:users\/|\/hub\/|title)[^>]*>[^<]*/g) ?? []);
  console.log('typed', typed.textPreview, '\nadded', textPreview.slice(-600));
  assert.ok(names(typed.textPreview).length >= 2, 'YouTrack knows the names');
  assert.deepEqual(names(textPreview), []);
  assert.ok(text.includes('garden@ann.example. In code `@ann` stays.'));
  await picture('added');
  await frame.getByText('Check what matters').scrollIntoViewIfNeeded();

  // Closed and opened again, in the dark theme: the answer is still there
  await page.emulateMedia({colorScheme: 'dark'});
  await page.reload();
  await page.locator('[data-test~="edit-issue-button"]').first().waitFor({timeout: 60_000});
  await page.waitForTimeout(2000);
  await openDialog();
  await frame.getByRole('table').waitFor();
  assert.equal(await question.inputValue(), 'What can we plant from September to November?');
  await picture('again');

  console.log('client', [...new Set(calls.map((call) => call.agent))]);
  const urls = [...new Set(requests)];
  assert.equal(urls.length, 3);
  const call = async (token, name) => {
    const response = await fetch(urls.find((url) => url.endsWith(`/${name}`)), {method: 'POST', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json'}, body: JSON.stringify({question: 'Hello'})});
    return [response.status, await response.text()];
  };
  const reads = async (token) => (await api(token, `/issues/${issue.idReadable}?fields=id`, undefined, true)).status;
  for (let left = 20; left && (await reads(rita)) !== 200; left--) await new Promise((done) => setTimeout(done, 1500));
  assert.deepEqual([await reads(rita), await reads(olaf)], [200, 404]);
  const before = calls.length;
  for (const [name, token] of [['rita', rita], ['olaf', olaf]]) for (const path of ['ask', 'check', 'comment']) {
    const [status, text] = await call(token, path);
    console.log(name, path, status, text.slice(0, 200));
    assert.ok([403, 404].includes(status), `${name} may not ${path}`);
  }
  assert.equal(calls.length, before, 'nothing was sent for them');
  assert.deepEqual(await call(admin, 'check'), [200, '{"state":"none"}'], 'another person does not see the answer');
  assert.equal((await call(admin, 'comment'))[0], 409);
  console.log('all ok');
} finally {
  await picture('last');
  await browser.close();
  server.close();
  console.log(cli('app', 'info', '--app', 'automatio').slice(0, 1500), cli('app', 'requirement-errors', '--app', 'automatio').slice(0, 1500));
  console.log(cli('app', 'logs', '--app', 'automatio').slice(-3000));
}
