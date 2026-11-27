#!/usr/bin/env node
// A stand-in for `claude -p --output-format stream-json`, used by the test suite.
// It records every invocation (args + prompt) to $FAKE_CLAUDE_LOG and replies with scripted events:
//   prompt contains "TOOL:"   -> a tool_use + tool_result before the answer
//   prompt contains "FAIL:"   -> exits with an error and no result event
//   prompt contains "SLOW:"   -> waits 1.5 s before answering (to observe the running state)
//   prompt contains "ASK:"    -> the answer ends with a question
// Otherwise it answers "echo: <prompt>". It never calls any network or real model.
import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
prompt = prompt.trim();

if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, prompt, cwd: process.cwd(), env: { ARMY_BOT_ID: process.env.ARMY_BOT_ID || '', ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? null } }) + '\n');

const resumeAt = args.indexOf('--resume');
const session = resumeAt >= 0 ? args[resumeAt + 1] : randomUUID();
const out = (e) => process.stdout.write(JSON.stringify(e) + '\n');

if (prompt.includes('FAIL:')) { process.stderr.write('fake failure requested'); process.exit(2); }
if (prompt.includes('SLOW:')) await new Promise((r) => setTimeout(r, 1500));

out({ type: 'system', subtype: 'init', session_id: session, model: 'fake-model' });
out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: Math.floor(Date.now() / 1000) + 3600, rateLimitType: 'five_hour' } });
if (prompt.includes('TOOL:')) {
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool_1', name: 'Bash', input: { command: 'node tools/habits.mjs stats' } }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool_1', content: 'Habits, last 7 days: nothing logged' }] } });
}
const answer = prompt.includes('ASK:') ? 'Which option do you prefer?' : `echo: ${prompt.split('\n')[0].slice(0, 200)}`;
out({ type: 'assistant', message: { content: [{ type: 'text', text: answer }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: answer, session_id: session, num_turns: 1, total_cost_usd: 0.0001 });
