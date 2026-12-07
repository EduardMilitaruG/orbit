// Test sandbox: a fresh copy of the app in a temp folder (no personal data), started on a free port with
// the fake Claude. Every test file gets its own copy, so tests never touch the real data/ or bots.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

export const REPO = resolve(import.meta.dirname, '..', '..');
const COPY = ['server.js', 'lib', 'tools', 'public', 'scheduler', 'bots.example.json', 'routine.example.json', 'package.json'];

export function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-test-'));
  for (const f of COPY) if (existsSync(join(REPO, f))) cpSync(join(REPO, f), join(dir, f), { recursive: true });
  mkdirSync(join(dir, 'data'), { recursive: true });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
}

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

export async function startServer({ dir, port: fixedPort } = makeSandbox()) {
  const port = fixedPort || await freePort();
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ port, maxParallel: 2, autoStartDossier: false, userName: 'Tester' }));
  const log = join(dir, 'fake-claude.log');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: dir,
    env: { ...process.env, CLAUDE_BIN: join(REPO, 'tests', 'fixtures', 'fake-claude.mjs'), FAKE_CLAUDE_LOG: log, PORT: String(port), DOSSIER_URL: 'http://127.0.0.1:9' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (d) => { output += d; }); child.stderr.on('data', (d) => { output += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/bots`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error(`server did not start:\n${output}`);
  }
  const api = async (path, { method = 'GET', body, headers } = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, text, headers: r.headers };
  };
  const waitFor = async (id, states = ['done', 'error', 'stopped'], ms = 10000) => {
    const end = Date.now() + ms; let a;
    while (Date.now() < end) { a = (await api(`/api/agents/${id}`)).json; if (states.includes(a?.status)) return a; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error(`agent ${id} stuck in ${a?.status}`);
  };
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const stop = () => new Promise((res) => { if (child.exitCode !== null) return res(); child.once('exit', res); child.kill(); });
  return { base, port, dir, api, waitFor, calls, stop, output: () => output };
}
