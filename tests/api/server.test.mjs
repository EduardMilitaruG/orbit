// The server against a fake Claude: chat flow, team management, file safety and, above all, that the
// safety limits are really passed to every agent process (enforced in configuration, not prompts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, startServer } from '../helpers/sandbox.mjs';

let box; let s;
beforeAll(async () => { box = makeSandbox(); s = await startServer(box); }, 30000);
afterAll(async () => { await s?.stop(); box?.cleanup(); });

const argOf = (args, flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const lastCall = () => s.calls().at(-1);

describe('basics', () => {
  it('serves the dashboard and the team from bots.example.json on a fresh install', async () => {
    const page = await s.api('/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('<title>');
    const bots = (await s.api('/api/bots')).json;
    expect(bots.map((b) => b.id)).toEqual(expect.arrayContaining(['chief', 'assistant', 'dossier', 'mentor']));
    expect(existsSync(join(box.dir, 'bots.json'))).toBe(true);
  });

  it('rejects writes from another origin (CSRF guard)', async () => {
    const r = await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'hi' }, headers: { origin: 'https://evil.example' } });
    expect(r.status).toBe(403);
  });
});

describe('chatting with a bot', () => {
  let first;
  it('runs the bot and returns its answer', async () => {
    first = (await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'hello there', newChat: true } })).json;
    const done = await s.waitFor(first.id);
    expect(done.status).toBe('done');
    expect(done.lastResult).toBe('echo: hello there');
    const msgs = (await s.api(`/api/agents/${first.id}/messages`)).json;
    expect(msgs.map((m) => m.kind)).toEqual(['text', 'text']);
  });

  it('continues the same conversation (resumes the session) for a follow-up', async () => {
    const again = (await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'and again' } })).json;
    expect(again.id).toBe(first.id);
    await s.waitFor(again.id);
    expect(argOf(lastCall().args, '--resume')).toBe(first.sessionId || (await s.api(`/api/agents/${first.id}`)).json.sessionId);
  });

  it('starts a new conversation when asked', async () => {
    const fresh = (await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'new topic', newChat: true } })).json;
    expect(fresh.id).not.toBe(first.id);
    await s.waitFor(fresh.id);
    expect(lastCall().args).not.toContain('--resume');
  });

  it('records tool steps and their results', async () => {
    const a = (await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'TOOL: check habits', newChat: true } })).json;
    await s.waitFor(a.id);
    const kinds = (await s.api(`/api/agents/${a.id}/messages`)).json.map((m) => m.kind);
    expect(kinds).toEqual(['text', 'tool', 'tool_result', 'text']);
  });

  it('marks a crashed run as an error with the reason', async () => {
    const a = (await s.api('/api/bots/assistant/chat', { method: 'POST', body: { text: 'FAIL: please', newChat: true } })).json;
    const done = await s.waitFor(a.id);
    expect(done.status).toBe('error');
    const msgs = (await s.api(`/api/agents/${a.id}/messages`)).json;
    expect(msgs.some((m) => m.kind === 'error' && /fake failure/.test(m.text))).toBe(true);
  });

  it('refuses a second message while the bot is still working', async () => {
    const a = (await s.api('/api/bots/hobbies/chat', { method: 'POST', body: { text: 'SLOW: think', newChat: true } })).json;
    const busy = await s.api('/api/bots/hobbies/chat', { method: 'POST', body: { text: 'hurry' } });
    expect(busy.status).toBe(409);
    await s.waitFor(a.id);
  });
});

describe('safety limits reach every agent process', () => {
  it('never lets a run use an API key: the subscription login is forced', async () => {
    expect(s.calls().every((c) => c.env.ANTHROPIC_API_KEY === '')).toBe(true);
  });

  it('gives a bot without MCP servers an explicitly empty set (no inherited personal plugins)', async () => {
    const call = s.calls().find((c) => c.env.ARMY_BOT_ID === 'assistant');
    expect(call.args).toContain('--strict-mcp-config');
    expect(JSON.parse(argOf(call.args, '--mcp-config'))).toEqual({ mcpServers: {} });
  });

  it('passes the bot tool allow list and block list', async () => {
    const call = s.calls().find((c) => c.env.ARMY_BOT_ID === 'assistant');
    expect(argOf(call.args, '--tools').split(',')).toEqual(expect.arrayContaining(['WebSearch', 'Read']));
    expect(argOf(call.args, '--disallowedTools')).toContain('WebFetch(domain:linkedin.com)');
    expect(argOf(call.args, '--allowedTools')).toMatch(/memory\.mjs/);
  });

  it('adds the shared memory and the bot instructions to the system prompt', async () => {
    mkdirSync(join(box.dir, 'data', 'memory'), { recursive: true });
    writeFileSync(join(box.dir, 'data', 'memory', 'about-me.md'), '# About me\n## Basics\n- Likes tea\n');
    const a = (await s.api('/api/bots/hobbies/chat', { method: 'POST', body: { text: 'hi', newChat: true } })).json;
    await s.waitFor(a.id);
    const prompt = argOf(lastCall().args, '--append-system-prompt');
    expect(prompt).toContain('SHARED MEMORY ABOUT THE USER');
    expect(prompt).toContain('Likes tea');
    expect(prompt).toMatch(/You are Hobbies/);
  });

  it('turns off Claude co-author lines for the bot that commits code', async () => {
    const a = (await s.api('/api/bots/mentor/chat', { method: 'POST', body: { text: 'hi', newChat: true } })).json;
    await s.waitFor(a.id);
    const settings = JSON.parse(argOf(lastCall().args, '--settings'));
    expect(settings.includeCoAuthoredBy).toBe(false);
    expect(argOf(lastCall().args, '--disallowedTools')).toContain('Bash(git push:*)');
  });
});

describe('managing the team', () => {
  it('creates a bot with safe default permissions, ignoring permission fields sent by the client', async () => {
    const r = await s.api('/api/manage/bots', { method: 'POST', body: { name: 'Test Scout', instructions: 'You are Test Scout, a temporary helper bot for testing.', tools: ['Bash'], allowedTools: ['Bash(*)'] } });
    expect(r.status).toBe(200);
    expect(r.json.id).toBe('test-scout');
    expect(r.json.tools).not.toContain('Bash');
    expect(r.json.allowedTools).toEqual(['WebSearch', 'WebFetch']);
    expect(r.json.instructions).toContain('HARD RULES');
  });

  it('edits look and behaviour but keeps permissions unchanged', async () => {
    const r = await s.api('/api/manage/bots/test-scout', { method: 'PUT', body: { color: '#22c983', model: 'haiku', tools: ['Bash'], disallowedTools: [] } });
    expect(r.json.color).toBe('#22c983');
    expect(r.json.model).toBe('haiku');
    expect(r.json.tools).not.toContain('Bash');
    expect(r.json.disallowedTools.length).toBeGreaterThan(0);
  });

  it.each([
    [{ color: 'red' }, /Color/],
    [{ model: 'gpt-9' }, /Model/],
    [{ avatar: { shape: 'star' } }, /Shape/],
    [{ name: '' }, /Name/],
  ])('validates edits %j', async (body, msg) => {
    const r = await s.api('/api/manage/bots/test-scout', { method: 'PUT', body });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(msg);
  });

  it('backs up bots.json before every change', () => {
    expect(readdirSync(join(box.dir, 'data', 'backups')).some((f) => f.startsWith('bots-'))).toBe(true);
  });

  it('turned-off bots disappear from the team and refuse messages', async () => {
    await s.api('/api/manage/bots/test-scout', { method: 'PUT', body: { disabled: true } });
    expect((await s.api('/api/bots')).json.some((b) => b.id === 'test-scout')).toBe(false);
    expect((await s.api('/api/bots/test-scout/chat', { method: 'POST', body: { text: 'hi' } })).status).toBe(409);
  });

  it('deletes a bot', async () => {
    const r = await s.api('/api/manage/bots/test-scout', { method: 'DELETE', body: {} });
    expect(r.status).toBe(200);
    expect((await s.api('/api/manage/bots')).json.bots.some((b) => b.id === 'test-scout')).toBe(false);
  });
});

describe('files, uploads and settings', () => {
  it('stores an upload and serves it back', async () => {
    const up = await s.api('/api/upload', { method: 'POST', body: { name: 'note.txt', data: Buffer.from('hello file').toString('base64') } });
    expect(up.status).toBe(200);
    const file = await s.api(`/api/file?path=${encodeURIComponent(up.json.path)}`);
    expect(file.text).toBe('hello file');
  });

  it('rejects executable uploads', async () => {
    const up = await s.api('/api/upload', { method: 'POST', body: { name: 'run.exe', data: 'AA==' } });
    expect(up.status).toBe(400);
  });

  it('never serves files outside data/ or anything in secrets/', async () => {
    mkdirSync(join(box.dir, 'data', 'secrets'), { recursive: true });
    writeFileSync(join(box.dir, 'data', 'secrets', 'settings.json'), '{"token":"x"}');
    for (const p of [join(box.dir, 'server.js'), join(box.dir, 'data', 'secrets', 'settings.json'), join(box.dir, 'data', '..', 'config.json')]) {
      expect((await s.api(`/api/file?path=${encodeURIComponent(p)}`)).status, p).toBe(404);
    }
  });

  it('validates the Telegram token and never returns it', async () => {
    expect((await s.api('/api/settings', { method: 'PUT', body: { telegram: { token: 'not-a-token' } } })).status).toBe(400);
    const token = `123456789:${'A'.repeat(35)}`;
    const ok = await s.api('/api/settings', { method: 'PUT', body: { telegram: { token } } });
    expect(ok.status).toBe(200);
    expect(JSON.stringify((await s.api('/api/settings')).json)).not.toContain(token);
    expect(readFileSync(join(box.dir, 'data', 'secrets', 'settings.json'), 'utf8')).toContain(token);
  });

  it('only accepts https calendar links', async () => {
    expect((await s.api('/api/settings', { method: 'PUT', body: { calendar: { icsUrl: 'http://x.example/cal.ics' } } })).status).toBe(400);
  });

  it('caps the shared memory size', async () => {
    expect((await s.api('/api/memory', { method: 'PUT', body: { text: 'x'.repeat(8001) } })).status).toBe(400);
    expect((await s.api('/api/memory', { method: 'PUT', body: { text: '# About me\n' } })).status).toBe(200);
  });

  it('lists a bot that ended with a question in the inbox', async () => {
    const a = (await s.api('/api/bots/coach/chat', { method: 'POST', body: { text: 'ASK: plan', newChat: true } })).json;
    await s.waitFor(a.id);
    const inbox = (await s.api('/api/inbox')).json;
    expect(inbox.some((i) => i.kind === 'question' && i.bot === 'coach')).toBe(true);
  });
});
