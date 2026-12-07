// The routine over HTTP: what the dashboard uses for the check-in, and what the Inbox shows.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, startServer } from '../helpers/sandbox.mjs';

const iso = (d) => d.toLocaleDateString('sv-SE');
const addDays = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return iso(d); };
// The last scored day (Mon-Sat) before today, so the test works on any weekday.
let lastScored = addDays(-1); if (new Date(lastScored + 'T12:00').getDay() === 0) lastScored = addDays(-2);

let box; let s;
beforeAll(async () => {
  box = makeSandbox();
  const cfg = JSON.parse(readFileSync(join(box.dir, 'routine.example.json'), 'utf8'));
  cfg.startDate = addDays(-14);
  cfg.deadlines = [{ date: addDays(2), text: 'Buy the exam voucher' }];
  mkdirSync(join(box.dir, 'data', 'routine'), { recursive: true });
  writeFileSync(join(box.dir, 'data', 'routine', 'config.json'), JSON.stringify(cfg));
  s = await startServer({ dir: box.dir });
});
afterAll(async () => { await s.stop(); box.cleanup(); });

describe('routine API', () => {
  it('GET /api/routine fills missed days with 0/5 and reports the stop rule', async () => {
    const r = await s.api('/api/routine');
    expect(r.status).toBe(200);
    expect(r.json.started).toBe(true);
    expect(r.json.recent.length).toBeGreaterThan(0);
    expect(r.json.recent.every((d) => d.score === 0 && !d.logged)).toBe(true);
    expect(r.json.stopRule).toBe(true);
    expect(readFileSync(join(box.dir, 'data', 'daily-log.md'), 'utf8')).toContain('no report (logged 0/5 automatically)');
  });

  it('POST /api/routine/checkin logs a corrected day and returns the new status', async () => {
    const r = await s.api('/api/routine/checkin', { method: 'POST', body: { date: lastScored, points: { dw1: true, dw2: true, body: true, mind: true, discipline: false }, it: 1, other: 2, gf: true, eur: 0, done: 'applied', first: 'Thales application' } });
    expect(r.status).toBe(200);
    expect(r.json.entry).toMatchObject({ date: lastScored, score: 4, it: 1, other: 2, gf: true });
    expect(r.json.entry.source).toMatch(/via dashboard/);
    const log = readFileSync(join(box.dir, 'data', 'daily-log.md'), 'utf8');
    expect(log.match(new RegExp(`## ${lastScored}`, 'g'))).toHaveLength(1); // replaced the automatic 0/5
  });

  it('rejects bad check-ins with a clear message', async () => {
    const future = await s.api('/api/routine/checkin', { method: 'POST', body: { date: addDays(3), points: {} } });
    expect(future.status).toBe(400);
    expect(future.json.error).toMatch(/future/);
    const mismatch = await s.api('/api/routine/checkin', { method: 'POST', body: { date: lastScored, score: 5, points: { dw1: true } } });
    expect(mismatch.status).toBe(400);
    expect(mismatch.json.error).toMatch(/does not match/);
  });

  it('the Inbox pins routine items: deadlines and the stop rule', async () => {
    const r = await s.api('/api/inbox');
    const kinds = r.json.map((i) => i.kind);
    expect(kinds).toContain('deadline');
    expect(r.json.find((i) => i.kind === 'deadline').title).toMatch(/Due in 2 day\(s\): Buy the exam voucher/);
  });

  it('logs the Sunday art note', async () => {
    const bad = await s.api('/api/routine/sunday', { method: 'POST', body: { what: 'Stalker' } });
    expect(bad.status).toBe(400);
    const ok = await s.api('/api/routine/sunday', { method: 'POST', body: { what: 'Stalker', lines: 'Slow and strange. The room is the point. Stayed with me.' } });
    expect(ok.status).toBe(200);
    expect(readFileSync(join(box.dir, 'data', 'reading.md'), 'utf8')).toContain('Sunday art · Stalker');
  });
});
