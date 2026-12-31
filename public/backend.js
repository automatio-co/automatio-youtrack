/**
 * The bridge between the dialog on an issue and automatio.ai.
 *
 * A question can take the agent minutes, so nothing here waits. `ask` starts a task and answers at once,
 * the dialog calls `check` every few seconds, and the async functions write down what the service said.
 * The last questions of a person are kept in a property of that person. Only the person can read them.
 */
const http = require('@jetbrains/youtrack-scripting-api/http');

const SERVICE = 'https://automatio.ai/api/v1';
const MAX_QUESTION = 4000;
const MAX_DESCRIPTION = 8000;
const MAX_ANSWER = 20000;
const KEEP_QUESTIONS = 5;
const NO_REPLY_MS = 90 * 1000;
const NO_REPLY = 'automatio.ai did not answer. Try again.';

function connect(ctx) {
  const connection = new http.Connection(SERVICE);
  connection.bearerAuth(ctx.settings.apiKey);
  connection.addHeader('Content-Type', 'application/json');
  return connection;
}

function readAnswers(user) {
  try {
    return JSON.parse(user.extensionProperties.answers || '{}');
  } catch (error) {
    return {};
  }
}

function saveAnswer(user, issueId, entry) {
  const answers = readAnswers(user);
  answers[issueId] = entry;
  const newest = Object.keys(answers).sort((a, b) => answers[b].askedAt - answers[a].askedAt).slice(0, KEEP_QUESTIONS);
  user.extensionProperties.answers = JSON.stringify(Object.fromEntries(newest.map((id) => [id, answers[id]])));
}

/** YouTrack tells a person about every @name in a comment. Words of the agent must not do that, so a joiner without width goes behind the @. Code stays as it is. */
function withoutMentions(text) {
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(/(^|[^\w.+-])@(?=\w)/g, '$1@\u2060'))).join('');
}

/** What the dialog may see of an entry */
function view(entry) {
  if (!entry) return { state: 'none' };
  const { state, question, answer, note, problem } = entry;
  return { state, question, answer, note, problem };
}

function refuse(ctx, code, error) {
  ctx.response.code = code;
  ctx.response.json({ error });
}

/** Changes the entry of the question that started this chain, unless the person asked something new since */
function update(ctx, change) {
  const user = ctx.load('user');
  const issueId = ctx.load('issueId');
  const entry = readAnswers(user)[issueId];
  if (entry && entry.askedAt === ctx.load('askedAt')) saveAnswer(user, issueId, Object.assign(entry, change));
}

function follow(ctx, entry) {
  ctx.store('user', ctx.currentUser);
  ctx.store('issueId', ctx.issue.id);
  ctx.store('askedAt', entry.askedAt);
}

function reply(ctx) {
  try {
    return ctx.response.json() || {};
  } catch (error) {
    return {};
  }
}

function problemOf(ctx, body) {
  const words = [body.error, body.remedy && body.remedy.action].filter((part) => typeof part === 'string');
  return words.length ? words.join(' ').slice(0, 500) : NO_REPLY;
}

function goalOf(issue, question, withIssue) {
  if (!withIssue) return question;
  const description = (issue.description || '').slice(0, MAX_DESCRIPTION);
  return question + '\n\nMy question is about this issue in YouTrack:\n\n' + issue.id + ' ' + issue.summary + '\n\n' + description;
}

exports.httpHandler = {
  endpoints: [
    {
      scope: 'issue',
      method: 'POST',
      path: 'ask',
      permissions: ['CREATE_COMMENT'],
      handle: function (ctx) {
        let body;
        try {
          body = ctx.request.json();
        } catch (error) {
          body = null;
        }
        const question = body && typeof body.question === 'string' ? body.question.trim() : '';
        if (!question) return refuse(ctx, 400, 'Type a question first.');
        if (question.length > MAX_QUESTION) return refuse(ctx, 400, 'A question can have ' + MAX_QUESTION + ' characters.');
        if (!ctx.settings.apiKey) return refuse(ctx, 409, 'The API key is missing. An administrator adds it in the settings of the Automatio app.');

        const entry = { state: 'starting', question, askedAt: Date.now() };
        saveAnswer(ctx.currentUser, ctx.issue.id, entry);
        follow(ctx, entry);
        const task = {
          goal: goalOf(ctx.issue, question, body.withIssue === true),
          idempotencyKey: 'youtrack-' + entry.askedAt + '-' + Math.random().toString(36).slice(2)
        };
        connect(ctx).postAsync('/agent', null, JSON.stringify(task), 'onStarted');
        ctx.response.json(view(entry));
      }
    },
    {
      scope: 'issue',
      method: 'POST',
      path: 'check',
      permissions: ['CREATE_COMMENT'],
      handle: function (ctx) {
        const entry = readAnswers(ctx.currentUser)[ctx.issue.id];
        if (entry && entry.state === 'starting' && Date.now() - entry.askedAt > NO_REPLY_MS) {
          Object.assign(entry, { state: 'failed', problem: NO_REPLY });
          saveAnswer(ctx.currentUser, ctx.issue.id, entry);
        } else if (entry && entry.state === 'running' && ctx.settings.apiKey) {
          follow(ctx, entry);
          connect(ctx).getAsync('/agent/' + encodeURIComponent(entry.jobId), null, 'onTask');
        }
        ctx.response.json(view(entry));
      }
    },
    {
      scope: 'issue',
      method: 'POST',
      path: 'comment',
      permissions: ['CREATE_COMMENT'],
      handle: function (ctx) {
        const entry = readAnswers(ctx.currentUser)[ctx.issue.id];
        if (!entry || !entry.answer) return refuse(ctx, 409, 'There is no answer to add.');
        const question = entry.question.replace(/\s+/g, ' ');
        ctx.issue.addComment('**' + withoutMentions(question.replace(/\*/g, '\\*')) + '**\n\n' + withoutMentions(entry.answer) + '\n\n*Answer of an AI agent (Automatio). It can be wrong.*');
        ctx.response.json({ added: true });
      }
    }
  ],
  asyncFunctions: {
    onStarted: function (ctx) {
      const body = reply(ctx);
      if (ctx.response.isSuccess && body.jobId) update(ctx, { state: 'running', jobId: String(body.jobId) });
      else update(ctx, { state: 'failed', problem: problemOf(ctx, body) });
    },
    onTask: function (ctx) {
      const task = reply(ctx);
      if (!ctx.response.isSuccess) {
        // One lost reply is no reason to give up: the dialog asks again
        if (ctx.response.code >= 400 && ctx.response.code < 500 && ctx.response.code !== 429) update(ctx, { state: 'failed', problem: problemOf(ctx, task) });
        return;
      }
      if (task.status === 'running') return;
      if (task.status === 'awaiting_input') {
        update(ctx, { state: 'failed', problem: 'The agent has a question back. The owner of the API key can answer it in the chats at automatio.ai. Or ask again and say more.' });
      } else if (task.status !== 'completed') {
        update(ctx, { state: 'failed', problem: task.error ? String(task.error).slice(0, 500) : 'The task was stopped.' });
      } else if (task.resultWithheld) {
        update(ctx, { state: 'failed', problem: 'The answer uses private data of the owner of the API key. The owner can read it in the chats at automatio.ai.' });
      } else {
        update(ctx, { state: 'completed', answer: String(task.result || 'The agent gave no answer.').slice(0, MAX_ANSWER), note: task.stoppedEarly ? 'The agent stopped before it was finished.' : undefined });
      }
    }
  }
};
