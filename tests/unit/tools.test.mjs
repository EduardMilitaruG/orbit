// The helper scripts are the only commands bots may run, so their guards are the safety boundary.
// Each test runs the real script inside a fresh sandbox copy of the app.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from '../helpers/sandbox.mjs';

let box;
beforeAll(() => { box = makeSandbox(); });
afterAll(() => box.cleanup());

const run = (tool, args = [], env = {}) => {
  const r = spawnSync(process.execPath, [join(box.dir, 'tools', tool), ...args], { cwd: box.dir, encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
};
const data = (...p) => join(box.dir, 'data', ...p);

describe('memory.mjs: shared memory every bot reads', () => {
  it('adds a fact under its section and keeps the file tidy', () => {
    expect(run('memory.mjs', ['add', 'Hobbies', 'Plays chess on weekends']).code).toBe(0);
    const text = readFileSync(data('memory', 'about-me.md'), 'utf8');
    expect(text).toMatch(/## Hobbies\n- Plays chess on weekends/);
    expect(run('memory.mjs', ['sections']).out).toContain('Hobbies');
  });

  it('does not store the same fact twice', () => {
    expect(run('memory.mjs', ['add', 'Hobbies', 'plays chess on weekends']).out).toContain('Already in memory');
  });

  it.each([
    ['a Spanish DNI', 'My DNI is 12345678Z'],
    ['a Spanish NIE', 'NIE X1234567L'],
    ['an IBAN', 'IBAN ES91 2100 0418 4502 0005 1332'],
    ['a card number', 'card 4111 1111 1111 1111'],
    ['a password or secret', 'password: hunter2'],
  ])('refuses %s', (_, fact) => {
    const r = run('memory.mjs', ['add', 'Basics', fact]);
    expect(r.code).toBe(3);
    expect(readFileSync(data('memory', 'about-me.md'), 'utf8')).not.toContain(fact);
  });

  it('keeps per-bot notes private to the bot that wrote them', () => {
    expect(run('memory.mjs', ['note', 'Prefers short drills']).code).toBe(2); // outside a bot
    expect(run('memory.mjs', ['note', 'Prefers short drills'], { ARMY_BOT_ID: 'tutor' }).code).toBe(0);
    expect(readFileSync(data('memory', 'bots', 'tutor.md'), 'utf8')).toContain('Prefers short drills');
    expect(existsSync(data('memory', 'bots', 'coach.md'))).toBe(false);
  });

  it('rejects overlong facts', () => {
    expect(run('memory.mjs', ['add', 'Basics', 'x'.repeat(301)]).code).toBe(2);
  });
});

describe('habits, fitness and study logs', () => {
  it('logs a habit and counts it', () => {
    expect(run('habits.mjs', ['add', 'reading', 'Dune']).code).toBe(0);
    expect(run('habits.mjs', ['stats']).out).toMatch(/reading 1/);
  });

  it('rejects habit names that could break the CSV', () => {
    expect(run('habits.mjs', ['add', 'gym,evil']).code).toBe(2);
  });

  it('logs a workout and counts it as gym in the habit log', () => {
    expect(run('fitness.mjs', ['workout', 'push day: 4x8 push-ups', '--minutes', '40']).code).toBe(0);
    expect(run('fitness.mjs', ['stats', '--days', '7']).out).toMatch(/1 workout/);
    expect(readFileSync(data('habits.csv'), 'utf8')).toMatch(/,gym,push day/);
  });

  it('validates bodyweight input', () => {
    expect(run('fitness.mjs', ['weight', 'heavy']).code).toBe(2);
    expect(run('fitness.mjs', ['weight', '72.4', '--waist', '80']).code).toBe(0);
    expect(run('fitness.mjs', ['stats']).out).toContain('72.4 kg');
  });

  it('logs study drills, validates topic and score, and picks the least recent topic next', () => {
    expect(run('study-log.mjs', ['add', 'sql', '11']).code).toBe(2);
    expect(run('study-log.mjs', ['add', 'cooking', '7']).code).toBe(2);
    expect(run('study-log.mjs', ['add', 'sql', '8']).code).toBe(0);
    expect(run('study-log.mjs', ['stats']).out).toMatch(/Current streak: 1 day/);
    expect(run('study-log.mjs', ['next']).out.trim()).not.toBe('sql');
  });
});

describe('calendar.mjs', () => {
  it('writes a valid .ics event with a reminder, without touching any calendar account', () => {
    const r = run('calendar.mjs', ['ics', 'Interview: Acme', '2026-12-03', '10:00', '45', 'Online']);
    expect(r.code).toBe(0);
    const file = r.out.match(/Created (\S+\.ics)/)[1];
    const ics = readFileSync(file, 'utf8');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('SUMMARY:Interview: Acme');
    expect(ics).toContain('TRIGGER:-PT30M');
    const start = ics.match(/DTSTART:(\d{8}T\d{6}Z)/)[1];
    const end = ics.match(/DTEND:(\d{8}T\d{6}Z)/)[1];
    const toDate = (s) => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:00Z`);
    expect((toDate(end) - toDate(start)) / 60000).toBe(45);
  });

  it('rejects malformed dates', () => {
    expect(run('calendar.mjs', ['ics', 'x', '03/12/2026', '10:00']).code).toBe(2);
  });

  it('explains how to connect when no calendar link is set', () => {
    expect(run('calendar.mjs', ['upcoming']).out).toContain('No calendar connected');
  });
});

describe('snap.mjs: read-only page snapshots', () => {
  it.each(['https://www.linkedin.com/jobs/view/1', 'https://es.linkedin.com/in/someone'])('refuses LinkedIn (%s)', (url) => {
    expect(run('snap.mjs', [url]).code).toBe(3);
  });
  it.each(['https://localhost/admin', 'https://192.168.1.1/', 'https://10.0.0.5/x', 'http://example.com'])('refuses private or non-https targets (%s)', (url) => {
    expect(run('snap.mjs', [url]).code).not.toBe(0);
  });
});

describe('mail.mjs without a Gmail connection', () => {
  it('reports not connected and exits without network access', () => {
    expect(run('mail.mjs', ['status']).out).toContain('NOT connected');
    expect(run('mail.mjs', ['new']).code).toBe(3);
  });
  it('validates ids before marking them as triaged', () => {
    expect(run('mail.mjs', ['seen', '../../etc']).code).toBe(2);
    expect(run('mail.mjs', ['seen', 'abc123def456']).code).toBe(0);
  });
});

describe('army.mjs', () => {
  it('refuses to let the Chief delegate to itself', () => {
    const r = run('army.mjs', ['ask', 'chief', 'do it'], { ARMY_URL: 'http://127.0.0.1:9' });
    expect(r.code).toBe(2);
    expect(r.out).toContain('cannot delegate to itself');
  });
});

it('every tool prints usage instead of crashing on unknown commands', () => {
  for (const t of ['memory.mjs', 'habits.mjs', 'fitness.mjs', 'study-log.mjs', 'calendar.mjs', 'mail.mjs']) {
    const r = run(t, ['nonsense']);
    expect(r.code, t).toBe(2);
    expect(r.out.toLowerCase(), t).toContain('usage');
  }
  void execFileSync;
});
