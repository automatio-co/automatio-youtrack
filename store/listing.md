Ask an AI agent a question from any YouTrack issue. It looks things up on the web and answers in the same window, and one click adds the answer as a comment.

For teams that look things up while they work on issues: compare two libraries, find the page that explains an error, check a date or a price, or write down what others do.

**What it does**

* The entry **Ask Automatio** in the **Show more** menu of an issue opens a window for your question.
* Tick a box to send the summary and the description of the issue along.
* You can close the window while the agent works. The answer is there when you open it again on the same issue.
* Only you see your questions and answers until you press **Add as comment**. Tables, lists and links stay as they are.

**Getting started**

1. Make an account at automatio.ai. Automatio is a paid service. A new account has free credits and needs no card. What a question costs depends on the work.
2. Make an API key at automatio.ai, Integrations, API keys. Give it only what questions need.
3. In YouTrack open **Administration**, **Apps**, **Automatio**, **Settings** and paste the key. Everybody who may comment on issues can ask with it, and its owner pays. A project can have its own key.
4. Add the app to the projects that may use it, on its **Projects** tab. The menu entry is there after the key is saved.

**What is sent, and where**

Your YouTrack server sends the question to automatio.ai over HTTPS, and the ID, summary and description of the issue when the box is ticked. The service is an AI agent, and it needs this to answer. Nothing is sent before somebody presses **Ask**. The app uses no other service and no tracking. The key is a secret setting of YouTrack. The last five questions and answers of a person are kept in YouTrack.

Privacy policy: https://automatio.ai/privacy

An AI agent can be wrong. Check an answer before you use it.
