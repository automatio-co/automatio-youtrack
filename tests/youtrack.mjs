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
const ANSWER = readFileSync(join(HERE, 'answer.md'), 'utf8');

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
  if (!response.ok) throw new Error(`${response.url} ${response.status} ${text.slice(0, 600)}`);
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
console.log(cli('app', 'settings', '--app', 'automatio'));

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1280, height: 800}});
page.on('request', (request) => request.url().includes('extensionEndpoints') && console.log('request', request.method(), request.url()));
page.on('console', (message) => message.type() === 'error' && console.log('page:', message.text().slice(0, 300)));
let shots = 0;
const picture = (name) => page.screenshot({path: join(OUT, `${++shots}-${name}.png`)});
try {
  await page.goto(`${BASE}/issue/${issue.idReadable}`);
  await page.waitForTimeout(8000);
  await picture('first');
  console.log(page.url());
  if (await page.locator('input[name=username], #username').count()) {
    await page.locator('input[name=username], #username').first().fill('admin');
    await page.locator('input[name=password], #password').first().fill('admin');
    await page.locator('button[type=submit]').first().click();
    await page.waitForTimeout(10000);
  }
  await picture('issue');
  console.log(page.url(), await page.locator('button').evaluateAll((all) => all.map((one) => `${one.getAttribute('aria-label') || one.title || one.innerText}#${one.dataset.test || ''}`).join(' | ')));
} finally {
  await picture('last');
  await browser.close();
  server.close();
}
