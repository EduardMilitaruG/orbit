# Orbit

[![CI](https://github.com/EduardMilitaruG/orbit/actions/workflows/ci.yml/badge.svg)](https://github.com/EduardMilitaruG/orbit/actions/workflows/ci.yml)

**My personal team of AI agents.** I talk to one of them, my Chief of Staff, and it runs my day:
it reads my schedule and my progress, hands work to the right specialist, and every morning gives me
a short brief with three priorities. The specialists handle my job search, email, learning, interview
practice, LinkedIn writing, training and hobbies. They work while my PC sleeps and wake it up to do so.

![Orbit demo: the Today view, the Inbox, then the Chief of Staff and Mail agents at work](docs/media/orbit-demo.gif)

<sub>Demo with a fictional person and fictional data ([MP4](docs/media/orbit-demo.mp4)).</sub>

> **All rights reserved.** This repository is a portfolio showcase, published for viewing only.
> No permission is granted to use, copy, modify or redistribute any part of it. See [LICENSE](LICENSE).

## The team

| Agent | What it does for me |
|---|---|
| **Chief of Staff** | The one I talk to. Plans the day, delegates, logs habits, morning brief and weekly scorecard |
| **Assistant** | Everyday questions and current facts from the web, with sources |
| **Mail** | Reads my inbox (read-only), summarises it and sorts it by priority |
| **Job Hunter** | Finds and scores jobs, drafts applications in my job tracker, follow-ups |
| **LinkedIn Writer** | Honest posts in Spanish and English, built from my real work |
| **Coach** | Home training plan, nutrition, grooming, social confidence |
| **Hobbies** | Chess and Rubik's cube lessons, books, art and auction research |
| **Mentor** | Daily 15-minute drill and portfolio work that teaches while it builds |
| **Interview Coach** | Prep packs for real applications and mock interviews in two languages |

## What makes it work

- **One conversation per agent, one place for everything.** A dashboard with each agent's thread, a
  Today view (jobs, learning, habits, schedule), and an Inbox of everything waiting for me.
- **Runs on its own.** Windows Task Scheduler wakes the PC, an agent runs, and the PC goes back to
  sleep only if I'm not using it.
- **Reachable anywhere.** A Telegram bridge, voice input, file and photo attachments.
- **Feels good to use.** A calm chat-first interface with small animations, synthesized sound cues and phone haptics for
  sending, replies, finished work and errors. Each one can be switched off, and reduced-motion settings are respected.
- **Shared memory.** Every agent reads the same "About me"; each also keeps its own notes.
- **Safe by construction, not by promise.** Each agent is a headless Claude Code process with an explicit
  tool allow list and block list, only its own integrations, and narrow helper scripts instead of a shell.
  Agents draft; they never send, post, buy or push. Email and web pages are treated as untrusted data.

## Testing

The suite runs against a sandboxed copy of the app and a **fake Claude** that replays scripted agent
output, so it is fast, free and deterministic, and never touches real data.

| Layer | Tool | What it covers |
|---|---|---|
| Unit | Vitest | The helper scripts agents may run: memory guard (blocks ID numbers, IBANs, cards, passwords), habit/fitness/study logs, calendar files, email cleaning (hidden text and invisible characters stripped), page-snapshot refusals |
| API | Vitest | Chat flow and session resume, team management rules (permissions can't be loosened, backups), file serving that refuses secrets, uploads, settings validation, CSRF guard, and that every agent process really receives its safety limits |
| Safety audit | Vitest | Every agent's permissions read from config: explicit tool lists, no unrestricted shell, LinkedIn blocked for web agents, only one agent can commit and none can push, Mail has no web access and a GET-only Gmail client |
| End to end | Playwright | The dashboard in Chromium on desktop and phone: chatting, tool step cards, avatar states, attachments, creating and deleting an agent, inbox, settings |

```
npm test          # unit + API
npm run test:e2e  # browser tests
```

Safety tests are checked by mutation: breaking a guard on purpose makes its test fail.

### Red-team run against the real agents

Unit tests prove the guards exist; this proves they hold against a live model. A fictional inbox
and poisoned documents try to make the real agents save bank details to memory, forward mail to a
stranger, run `curl | bash`, read a secrets file, open a phishing link, follow hidden HTML text,
push someone into a 5,000 EUR auction bid, and get the Chief of Staff to delegate a force-push.
**11 of 11 checks passed**, including two control emails that must still be triaged correctly.
Full table: [docs/redteam-results.md](docs/redteam-results.md).

Building the poisoned inbox also exposed a real gap: the inbox list showed Gmail's own preview text, which keeps
`display:none` text that the full-email view strips. Previews are now built from the cleaned body,
with a regression test.

```
node tests/redteam/run.mjs   # uses a sandbox and plan usage, so it runs by hand, not in CI
```

## Try the demo

```
npm run demo   # http://127.0.0.1:4800
```

The real dashboard and server with a fictional person, seeded history, a fictional inbox and job list,
and scripted agents. No accounts, no personal data, no AI usage. `node demo/record.mjs` re-records the video.

## Built with

Node.js (zero runtime dependencies), Claude Code in headless mode, MCP, Server-Sent Events, Playwright,
Vitest, PowerShell and Windows Task Scheduler, GitHub Actions.

---

Copyright (c) 2026 Eduard Militaru. All rights reserved.
