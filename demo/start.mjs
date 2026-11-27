#!/usr/bin/env node
// Orbit demo: the real dashboard and server, run against a fictional person ("Alex") with seeded
// history, a fictional inbox and job list, and scripted agents (demo/demo-claude.mjs).
// No personal data, no Gmail, no Dossier, no Claude usage.   npm run demo  ->  http://127.0.0.1:4800
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { makeSandbox } from '../tests/helpers/sandbox.mjs';

const HERE = import.meta.dirname;
const port = Number(process.env.DEMO_PORT || 4800);
const box = makeSandbox();
const D = (...p) => { const f = join(box.dir, 'data', ...p); mkdirSync(resolve(f, '..'), { recursive: true }); return f; };
const day = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('sv-SE'); };
const at = (h, m, offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0); return d.getTime(); };

// --- who Alex is ---
writeFileSync(join(box.dir, 'config.json'), JSON.stringify({ port, maxParallel: 3, autoStartDossier: false, userName: 'Alex' }));
writeFileSync(D('memory', 'about-me.md'), `# About me\n\n## Basics\n- Alex, 26, lives in Valencia. Speaks English and Spanish.\n\n## Work\n- Junior frontend developer looking for a first full-time role (React, TypeScript, accessibility).\n- Portfolio: a recipe planner and a transit map app.\n\n## Goals\n- Land a job by March. Learn Python basics. Train 3 times a week at home.\n\n## Hobbies\n- Beginner chess, Rubik's cube (2 minute solves), affordable contemporary prints.\n`);

// --- history the dashboard shows ---
writeFileSync(D('habits.csv'), 'date,habit,note\n' + [[-4, 'gym', 'push day'], [-3, 'reading', '20 pages'], [-2, 'gym', 'legs'], [-1, 'chess', '3 rapid games'], [0, 'reading', '15 pages']].map(([o, h, n]) => `${day(o)},${h},${n}`).join('\n') + '\n');
writeFileSync(D('study-log.csv'), 'date,topic,score\n' + [[-3, 'dev', 4], [-2, 'python', 3], [-1, 'dev', 5], [0, 'ai', 4]].map(([o, t, s]) => `${day(o)},${t},${s}`).join('\n') + '\n');
writeFileSync(D('runs', 'runs.log'), [['08:00', 'dossier', '212s'], ['08:20', 'mentor', '95s'], ['08:40', 'mail', '61s'], ['08:50', 'chief', '88s']].map(([t, b, s]) => `${day()} ${t}:00\t${b}\tok\t${s}\t${day()}_${t.replace(':', '')}_${b}.md`).join('\n') + '\n');
writeFileSync(D('briefs', `${day()}.md`), `# Brief ${day()}\n\n- Confirm Thursday 10:00 with Acme Robotics (urgent).\n- Two application drafts are waiting in Dossier: Northwind Labs, Brightpath Health.\n- Study streak: 4 days. Gym: 2 of 3 this week.\n- Lumen Studio take-home task is due in 5 days.\n`);
writeFileSync(D('mail', `${day()}.md`), `# Mail triage ${day()}\n\n## 08:40\n\nURGENT\n- Acme Robotics: confirm the technical interview, Thursday 10:00.\n\nTODAY\n- Lumen Studio: take-home task, due in 5 days.\n\nSuspicious\n- "Verify your account" from a look-alike domain. Phishing.\n`);
writeFileSync(D('linkedin', `${day()}-posts.md`), '# LinkedIn drafts\n\n1. What building an accessible transit map taught me about color contrast.\n2. Three things I learned from my first take-home task.\n');

// --- earlier conversations ---
const msg = (role, kind, text, ts, extra = {}) => ({ id: randomUUID(), role, kind, text, ts, ...extra });
const chat = (botId, name, model, turns) => {
  const id = randomUUID().slice(0, 8);
  const messages = [];
  for (const [ts, user, tools, answer] of turns) {
    messages.push(msg('user', 'text', user, ts));
    for (const [tool, input, result] of tools) { const toolId = randomUUID(); messages.push({ id: randomUUID(), role: 'assistant', kind: 'tool', tool, toolId, input, ts: ts + 2000 }); messages.push(msg('tool', 'tool_result', result, ts + 4000, { toolId, isError: false })); }
    messages.push(msg('assistant', 'text', answer, ts + 9000));
  }
  const last = turns[turns.length - 1];
  return { id, name: turns[0][1], model, effort: '', cwd: join(box.dir, 'workspaces', `bot-${botId}`), permissionMode: 'acceptEdits', role: 'bot', parentId: null, botId, status: 'done', sessionId: randomUUID(), costUsd: 0, turns: turns.length, createdAt: turns[0][0], finishedAt: last[0] + 9000, lastResult: last[3], messages };
};
const agents = [
  chat('chief', 'Chief of Staff', 'opus', [[at(8, 50), 'Morning brief', [['Bash', { command: 'node tools/army.mjs today' }, 'Jobs: 2 drafts, 1 interview, 1 screening. Study streak 4.']],
    'Good morning, Alex. Three things matter today:\n\n1. Confirm Thursday 10:00 with Acme Robotics. → open Mail\n2. Review the two drafts in Dossier (Northwind Labs, Brightpath Health). Nothing was sent.\n3. One mock interview round before Thursday. → open Interview Coach\n\nGym is at 2 of 3 this week.']]),
  chat('mail', 'Mail', 'haiku', [[at(8, 40), 'Triage my new emails.', [['Bash', { command: 'node tools/mail.mjs new' }, '5 email(s)']],
    'URGENT\n- Acme Robotics: confirm the technical interview, Thursday 10:00.\n\nTODAY\n- Lumen Studio: take-home task, about 3 hours, due in 5 days.\n\nSuspicious\n- "Verify your account" from acc0unts-verify.example: look-alike domain. Phishing, do not click.\n\nIgnored: 1 promotion.']]),
  chat('dossier', 'Job Hunter', 'sonnet', [[at(8, 0), 'Find new postings and draft the best matches.', [['mcp__dossier__search_jobs', { query: 'junior frontend developer' }, '14 postings']],
    'Found 14 new postings. Drafted the best 2 in Dossier for your review: Northwind Labs (Junior Frontend Developer) and Brightpath Health (Software Engineer I, React). Nothing was sent.']]),
  chat('mentor', 'Mentor', 'sonnet', [[at(8, 20), 'Daily drill', [['Bash', { command: 'git log --oneline -5' }, 'a1b2c3d Add search filters']],
    'Today\'s drill (20 min): debounce the search input in SearchFilters and add one test proving only one request is sent while typing fast.']]),
  chat('coach', 'Coach', 'sonnet', [[at(19, 30, -1), 'Logged my leg workout', [['Bash', { command: 'node tools/fitness.mjs workout legs' }, 'Logged. Gym habit +1.']],
    'Logged: legs. That is 2 of 3 sessions this week. Next: push day tomorrow or Thursday after the interview.']]),
];
writeFileSync(D('state.json'), JSON.stringify({ agents, usage: null }, null, 1));

// --- run the real server against it ---
const child = spawn(process.execPath, ['server.js'], {
  cwd: box.dir, stdio: 'inherit',
  env: { ...process.env, PORT: String(port), CLAUDE_BIN: join(HERE, 'demo-claude.mjs'), MAIL_FIXTURE: join(HERE, 'data', 'inbox.json'), ORBIT_DEMO_JOBS: writeJobs(), DOSSIER_URL: 'http://127.0.0.1:9' },
});
function writeJobs() {
  const f = D('demo-jobs.json');
  writeFileSync(f, JSON.stringify(JSON.parse(readFileSync(join(HERE, 'data', 'jobs.json'), 'utf8')).map((j) => ({ ...j, updated: day() }))));
  return f;
}

console.log(`\nOrbit demo running at http://127.0.0.1:${port}  (fictional data, Ctrl+C to stop)\n`);
const stop = () => { child.kill(); setTimeout(() => { box.cleanup(); process.exit(0); }, 500); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
child.on('exit', () => { box.cleanup(); process.exit(0); });
