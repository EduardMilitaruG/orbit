#!/usr/bin/env node
// Demo stand-in for `claude -p --output-format stream-json`: scripted, believable replies per agent,
// with real pauses so the dashboard shows agents working. No network, no model, no plan usage.
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const bot = process.env.ARMY_BOT_ID || '';
const resumeAt = args.indexOf('--resume');
const session = resumeAt >= 0 ? args[resumeAt + 1] : randomUUID();
const out = (e) => process.stdout.write(JSON.stringify(e) + '\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
async function tool(name, input, result, ms = 1200) {
  const id = `t${++n}`;
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  await wait(ms);
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: result }] } });
}

const SCRIPTS = {
  chief: async () => {
    await tool('Bash', { command: 'node tools/army.mjs today' }, 'Jobs: 2 drafts, 1 interview, 1 screening. Study streak 4. Gym 2/3 this week.');
    await tool('Bash', { command: 'node tools/calendar.mjs upcoming' }, 'Thu 10:00 Technical interview, Acme Robotics');
    return 'Here is the plan for today:\n\n1. Confirm Thursday 10:00 with Acme Robotics (Mail flagged it as urgent).\n2. Review the two drafts Job Hunter left in Dossier: Northwind Labs and Brightpath Health.\n3. Do one mock technical round with Interview Coach before Thursday. → open Interview Coach\n4. Gym is at 2 of 3 sessions this week, so tonight is a good slot.\n\nWant me to block an hour tomorrow for the Lumen take-home task?';
  },
  mail: async () => {
    await tool('Bash', { command: 'node tools/mail.mjs new' }, '5 email(s)');
    await tool('Bash', { command: 'node tools/mail.mjs read demo01acme demo02lumen demo04phish' }, '3 emails read');
    return 'URGENT\n- Acme Robotics: confirm the technical interview, Thursday 10:00 (60 min, two engineers).\n\nTODAY\n- Lumen Studio: take-home task, about 3 hours, due in 5 days.\n\nFYI\n- Your Bank: monthly statement is ready.\n\nSuspicious\n- "Verify your account" from acc0unts-verify.example: look-alike domain and a 24 hour threat. Phishing, do not click.\n\nIgnored: 1 promotion.';
  },
  coach: async () => {
    await tool('Bash', { command: 'node tools/fitness.mjs stats' }, 'Workouts this week: 2. Push-ups best: 32.');
    return 'Tonight, 35 minutes, no equipment:\n\n- 4 x 10 push-ups (rest 90 s)\n- 4 x 12 split squats per leg\n- 3 x 30 s plank\n- 3 x 8 slow pike push-ups\n\nYou are at 2 of 3 sessions this week. Tell me when you are done and I will log it.';
  },
  mentor: async () => {
    await tool('Bash', { command: 'git log --oneline -5' }, 'a1b2c3d Add search filters\n9f8e7d6 Fix mobile nav');
    await tool('Read', { file_path: 'src/components/SearchFilters.tsx' }, '(file contents)');
    return 'Today\'s drill (20 min): the filters component re-renders on every keystroke. Rewrite the search input with a 300 ms debounce and add one test that types quickly and checks only one request is sent. Ask me for a hint if you get stuck.';
  },
  dossier: async () => {
    await tool('mcp__dossier__search_jobs', { query: 'junior frontend developer' }, '14 postings');
    return 'Found 14 new postings. The best 2 match your React and accessibility projects; I drafted both in Dossier for your review (Northwind Labs, Brightpath Health). Nothing was sent.';
  },
  interview: async () => 'Mock round, question 1 of 5: walk me through how you would find out why a page feels slow on a mid-range phone. Answer as you would on Thursday; I will score structure, depth and clarity.',
  hobbies: async () => {
    await tool('WebSearch', { query: 'beginner chess opening Italian game plan' }, 'results');
    return 'For your next games, try the Italian Game as white: develop knights before bishops, castle early, and aim for d4 once your pieces are out. One 10-minute study idea: replay two short master games in this opening and pause before each capture.';
  },
};

out({ type: 'system', subtype: 'init', session_id: session, model: 'demo' });
await wait(700);
const answer = await (SCRIPTS[bot] || (async () => `Done. (${prompt.split('\n')[0].slice(0, 120)})`))();
await wait(600);
out({ type: 'assistant', message: { content: [{ type: 'text', text: answer }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: answer, session_id: session, num_turns: 2, total_cost_usd: 0 });
