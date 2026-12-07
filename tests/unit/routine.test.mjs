// The routine engine (lib/routine.js): check-ins, the 0/5 rule, the stop rule, the week, the review, money.
// Each test runs on its own sandbox copy with a fixed start date and fixed clocks.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from '../helpers/sandbox.mjs';

let box; let R;
const at = (date, time = '23:40') => new Date(`${date}T${time}:00`);
const ALL = { dw1: true, dw2: true, body: true, mind: true, discipline: true };
const pts = (...keys) => Object.fromEntries(['dw1', 'dw2', 'body', 'mind', 'discipline'].map((k) => [k, keys.includes(k)]));
const day = (date, points, extra = {}, time) => R.checkin({ date, points, first: 'apply to Indra', ...extra }, at(date, time));

beforeEach(() => {
  box = makeSandbox();
  const cfg = JSON.parse(readFileSync(join(box.dir, 'routine.example.json'), 'utf8'));
  cfg.startDate = '2026-12-07'; // a Monday
  cfg.freezeUntil = '2027-03-01';
  cfg.deadlines = [{ date: '2026-12-12', text: 'Buy the exam voucher' }, { date: '2026-12-31', text: 'Car decision' }];
  mkdirSync(join(box.dir, 'data', 'routine'), { recursive: true });
  writeFileSync(join(box.dir, 'data', 'routine', 'config.json'), JSON.stringify(cfg));
  R = createRequire(join(box.dir, 'lib', 'routine.js'))(join(box.dir, 'lib', 'routine.js'));
});
afterEach(() => box.cleanup());

describe('check-in', () => {
  it('scores one point per block and writes the agreed format', () => {
    const r = day('2026-12-07', pts('dw1', 'body', 'discipline'), { it: 2, other: 3, gf: 'yes', eur: 0, done: 'two applications', missed: 'reading', why: 'shift ran late' });
    expect(r.entry.score).toBe(3);
    const text = readFileSync(R.FILES.daily, 'utf8');
    expect(text).toContain('## 2026-12-07 Mon');
    expect(text).toContain('Score: 3/5');
    expect(text).toContain('Missed: reading / Why: shift ran late');
    expect(text).toContain("Tomorrow's first task: apply to Indra");
    expect(text).toContain('IT apps: 2 · Other apps: 3 · GF: yes · €: 0');
    const back = R.readLog()[0];
    expect(back).toMatchObject({ date: '2026-12-07', score: 3, it: 2, other: 3, gf: true, why: 'shift ran late' });
    expect(back.points).toEqual(pts('dw1', 'body', 'discipline'));
  });

  it('refuses a stated score that does not match the points', () => {
    expect(() => R.checkin({ date: '2026-12-07', score: 5, points: pts('dw1') }, at('2026-12-07'))).toThrow(/does not match/);
  });

  it('refuses Sundays and future days', () => {
    expect(() => day('2026-12-13', ALL, {}, '22:00')).toThrow(/Sunday is off/);
    expect(() => R.checkin({ date: '2026-12-09', points: ALL }, at('2026-12-08'))).toThrow(/future/);
  });

  it('a check-in after midnight still counts for the evening before', () => {
    const r = R.checkin({ points: ALL, first: 'x' }, at('2026-12-08', '00:40'));
    expect(r.entry.date).toBe('2026-12-07');
  });

  it('correcting a day replaces it instead of adding a second entry', () => {
    day('2026-12-07', pts('dw1'));
    day('2026-12-07', pts('dw1', 'dw2'));
    const log = R.readLog();
    expect(log).toHaveLength(1);
    expect(log[0].score).toBe(2);
  });

  it('"in bed after 00:00 last night" takes back yesterday\'s discipline point', () => {
    day('2026-12-07', ALL);
    day('2026-12-08', ALL, { bedLastNight: false });
    const mon = R.readLog().find((e) => e.date === '2026-12-07');
    expect(mon.score).toBe(4);
    expect(mon.points.discipline).toBe(false);
  });
});

describe('no report = 0/5', () => {
  it('logs 0/5 for every missed Mon-Sat day after the start, never for Sundays or before the start', () => {
    day('2026-12-07', ALL);
    const added = R.fillMissing(at('2026-12-15', '10:00')); // the following Tuesday morning
    expect(added).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14']);
    const tue = R.readLog().find((e) => e.date === '2026-12-08');
    expect(tue).toMatchObject({ score: 0, auto: true });
    expect(readFileSync(R.FILES.daily, 'utf8')).toContain('Source: no report (logged 0/5 automatically)');
  });

  it('does not fill today, and leaves yesterday open until 04:00', () => {
    day('2026-12-07', ALL);
    expect(R.fillMissing(at('2026-12-08', '22:00'))).toEqual([]);
    expect(R.fillMissing(at('2026-12-09', '02:00'))).toEqual([]); // Tuesday's check-in can still arrive
    expect(R.fillMissing(at('2026-12-09', '05:00'))).toEqual(['2026-12-08']);
  });

  it('does nothing while no start date is set', () => {
    const f = join(box.dir, 'data', 'routine', 'config.json');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), startDate: null }));
    expect(R.fillMissing(at('2026-12-20', '10:00'))).toEqual([]);
    expect(R.status(at('2026-12-20', '10:00')).started).toBe(false);
  });
});

describe('status', () => {
  it('raises the stop rule after two days under 3/5 in a row', () => {
    day('2026-12-07', pts('dw1', 'dw2'));
    expect(R.status(at('2026-12-07')).stopRule).toBe(false);
    day('2026-12-08', pts('body'));
    expect(R.status(at('2026-12-08')).stopRule).toBe(true);
    day('2026-12-09', ALL);
    expect(R.status(at('2026-12-09')).stopRule).toBe(false);
  });

  it('counts a missing day as 0 for the stop rule', () => {
    day('2026-12-07', pts('dw1'));
    expect(R.status(at('2026-12-09', '10:00')).stopRule).toBe(true); // Mon 1/5, Tue no report
  });

  it('streak counts real check-ins and is not broken by Sunday', () => {
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14']) day(d, ALL);
    const s = R.status(at('2026-12-14'));
    expect(s.streak).toBe(7);
    expect(s.featureGate).toEqual({ needed: 7, have: 7 });
  });

  it('the check-in is due from the check-in time until it is logged', () => {
    expect(R.status(at('2026-12-08', '23:00')).checkinDue).toBe(false);
    expect(R.status(at('2026-12-08', '23:31')).checkinDue).toBe(true);
    day('2026-12-08', ALL, {}, '23:35');
    expect(R.status(at('2026-12-08', '23:40')).checkinDue).toBe(false);
  });

  it('lists open deadlines with days left and marks them done', () => {
    const s = R.status(at('2026-12-10', '12:00'));
    expect(s.deadlines.map((d) => [d.text, d.daysLeft])).toEqual([['Buy the exam voucher', 2], ['Car decision', 21]]);
    R.deadlineDone(1);
    expect(R.status(at('2026-12-10', '12:00')).deadlines.map((d) => d.text)).toEqual(['Car decision']);
  });
});

describe('week and review', () => {
  it('adds up the week against the targets and computes the verdict', () => {
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']) day(d, ALL, { it: 1, other: 2, gf: d < '2026-12-10' });
    const w = R.week('2026-12-12', at('2026-12-12'));
    expect(w.totals.itApps.value).toBe(6);
    expect(w.totals.otherApps.value).toBe(12);
    expect(w.totals.training.value).toBe(6);
    expect(w.totals.reading.value).toBe(6);
    expect(w.totals.gf.value).toBe(3);
    expect(w.totals.avg.value).toBe(5);
    expect(w.complete).toBe(true);
    expect(w.verdict).toBe('On track');
  });

  it('names the target furthest behind as the biggest leak', () => {
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']) day(d, pts('dw1', 'dw2', 'body', 'discipline'), { it: 1, other: 2, gf: true });
    const w = R.week('2026-12-12', at('2026-12-12'));
    expect(w.verdict).toBe('Missed');
    expect(w.leak.key).toBe('reading'); // 0 of 5, the worst ratio
  });

  it('the open day only counts once it is logged', () => {
    day('2026-12-07', ALL);
    const w = R.week('2026-12-08', at('2026-12-08', '12:00'));
    expect(w.days.filter((d) => d.counted).map((d) => d.date)).toEqual(['2026-12-07']);
    expect(w.totals.avg.value).toBe(5);
  });

  it('the review needs a fix, writes the computed verdict and replaces a rerun of the same week', () => {
    day('2026-12-07', pts('dw1'));
    expect(() => R.review({ leak: 'x' }, at('2026-12-12', '20:05'))).toThrow(/fix/);
    R.review({ leak: 'no reading at all', fix: 'read at 16:30 before anything else' }, at('2026-12-12', '20:05'));
    R.review({ leak: 'no reading at all', fix: 'phone in the kitchen at 16:30' }, at('2026-12-12', '20:10'));
    const text = readFileSync(R.FILES.weekly, 'utf8');
    expect(text.match(/## Week 2026-12-07 to 2026-12-12: Missed/g)).toHaveLength(1);
    expect(text).toContain('Fix for next week: phone in the kitchen at 16:30');
    expect(text).toContain('| Training days | 0 | 6 | no |');
  });
});

describe('money', () => {
  it('asks for the fixed amount first, then splits: fixed amount, 30% of the rest to the fund, rest to live', () => {
    const first = day('2026-12-07', ALL, { eur: 100 });
    expect(first.split.needsHomeAmount).toBe(true);
    R.setMoney('homeFixed', 40);
    const r = day('2026-12-08', ALL, { eur: 100 });
    expect(r.split).toMatchObject({ toHome: 40, toFund: 18, toLive: 42, fundBalance: 18 });
    expect(readFileSync(R.FILES.money, 'utf8')).toContain('| check-in 2026-12-08 | 100 | 40 | 18 | 42 | 18 |');
  });

  it('correcting a check-in only records the extra money, never twice', () => {
    R.setMoney('homeFixed', 0);
    day('2026-12-07', ALL, { eur: 50 });
    const again = day('2026-12-07', ALL, { eur: 50 });
    expect(again.split).toBeNull();
    const more = day('2026-12-07', ALL, { eur: 80 });
    expect(more.split.amount).toBe(30);
  });

  it('keeps the fund share at 30% or more and allows investing only with 3 months covered', () => {
    expect(() => R.setMoney('fundPercent', 20)).toThrow(/30%/);
    R.setMoney('monthlyExpenses', 500); R.setMoney('fundBalance', 1499);
    expect(R.moneyStatus().investingAllowed).toBe(false);
    R.setMoney('fundBalance', 1500);
    expect(R.moneyStatus().investingAllowed).toBe(true);
  });
});

describe('ideas, reading, Sunday art and the body check', () => {
  it('parks ideas until the freeze date', () => {
    expect(R.parkIdea('start a YouTube channel about testing')).toBe('2027-03-01');
    expect(readFileSync(R.FILES.ideas, 'utf8')).toMatch(/Nothing here is acted on before 2027-03-01[\s\S]*YouTube channel/);
  });

  it('Sunday art needs both what it was and the 3 lines', () => {
    expect(() => R.logSundayArt('Stalker (Tarkovsky)', '')).toThrow(/3 lines/);
    R.logSundayArt('Stalker (Tarkovsky)', 'Slow. The room is the point. I kept thinking about wanting.');
    expect(readFileSync(R.FILES.reading, 'utf8')).toContain('· Sunday art · Stalker (Tarkovsky) ·');
  });

  it('fitness.mjs body writes the weekly body check and the week reads the latest one', () => {
    const run = (...a) => execFileSync(process.execPath, [join(box.dir, 'tools', 'fitness.mjs'), 'body', ...a], { encoding: 'utf8' });
    expect(run('--weight-avg', '82.6', '--waist', '91', '--pullups', '9', '--pushups', '26', '--skin', '5')).toMatch(/First entry/);
    expect(existsSync(R.FILES.body)).toBe(true);
    expect(R.latestBody()).toMatchObject({ weight: '82.6', waist: '91', pullups: '9', pushups: '26', skin: '5' });
    expect(() => run('--skin', '9')).toThrow();
  });
});
