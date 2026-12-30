# Automatio for YouTrack

Ask an AI agent a question from any issue. It looks things up on the web and answers in the same window, and one click adds the answer as a comment.

![An answer on an issue](store/answer.png)

Example: open an issue, choose **Show more** (the three dots under the title), **Ask Automatio**, tick **Send the summary and the description of this issue along** and ask `What can we plant from September to November?`

* You can close the window while the agent works. The answer is there when you open it again on the same issue.
* Only you see your questions and answers until you press **Add as comment**.
* The answer keeps its headings, lists, links and tables.

## Getting started

You need YouTrack 2026.2 or later and an account at [automatio.ai](https://automatio.ai). Automatio is a paid service. A new account has free credits and needs no card. What a question costs depends on the work.

1. Install the app from JetBrains Marketplace, or upload `automatio.zip` from the [releases](https://github.com/automatio-co/automatio-youtrack/releases) under **Administration**, **Apps**.
2. Make an API key at [automatio.ai/integrations](https://automatio.ai/integrations?tab=api-keys). Give it only what questions need. Everybody who may comment on issues can ask with it, and its owner pays.
3. In YouTrack open **Administration**, **Apps**, **Automatio**, **Settings** and paste the key. A project can have its own key.
4. Add the app to the projects that may use it (**Projects** tab of the app).

The menu entry is there for people who may comment on the issue.

## What is sent, and where

The app sends to automatio.ai, over HTTPS and from your YouTrack server: the question, and the ID, summary and description of the issue when the person ticks the box. Nothing is sent before somebody presses **Ask**. The answer comes back to YouTrack. No other service is used, and there is no tracking. How Automatio treats what it receives: [privacy](https://automatio.ai/privacy), [terms](https://automatio.ai/terms-of-service).

The key is a secret setting of YouTrack. The last five questions and answers of a person are kept in YouTrack, in a property of that person that only the app reads.

An AI agent can be wrong. Check an answer before you use it.

## Work on it

```sh
npm ci --ignore-scripts
npm run check    # types
npm run build    # dist/ and automatio.zip, checked with JetBrains' validator
npm test         # works the app in a real YouTrack, see .github/workflows/test.yml
```

`public/backend.js` runs in YouTrack, `src/widgets/ask/` is the window.

MIT license. Help: support@automatio.ai
