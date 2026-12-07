#!/usr/bin/env node
// The Coach's training and body log (agent-army/data/fitness/).
//   node tools/fitness.mjs workout "push day: 4x8 push-ups, 3x6 pike push-ups, 3x10 dips" [--minutes 45]
//   node tools/fitness.mjs weight 72.4 [--waist 80]
//   node tools/fitness.mjs stats [--days 28]
//   node tools/fitness.mjs body --weight-avg 82.4 --waist 90 --pullups 9 --pushups 25 --skin 5 [--photos yes]   (Saturday)
// Workouts also count as "gym" in the habit log, so Today and the Chief see them.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(import.meta.dirname, '..', 'data', 'fitness');
const WORKOUTS = resolve(DIR, 'workouts.csv');
const BODY = resolve(DIR, 'body.csv');
const HABITS = resolve(import.meta.dirname, '..', 'data', 'habits.csv');
const today = () => new Date().toLocaleDateString('sv-SE');
const clean = (s) => String(s || '').replace(/[\r\n,]+/g, ' ').trim().slice(0, 300);
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const append = (file, head, line) => { mkdirSync(DIR, { recursive: true }); if (!existsSync(file)) writeFileSync(file, head + '\n'); appendFileSync(file, line + '\n'); };
const rows = (file) => existsSync(file) ? readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(',')) : [];
const [cmd] = args.splice(0, 1);

if (cmd === 'workout') {
  const minutes = opt('minutes');
  const what = clean(args.join(' '));
  if (!what) { console.error('usage: fitness.mjs workout "<what you did>" [--minutes N]'); process.exit(2); }
  if (minutes && !/^\d{1,3}$/.test(minutes)) { console.error('--minutes must be a number'); process.exit(2); }
  append(WORKOUTS, 'date,minutes,workout', `${today()},${minutes || ''},${what}`);
  if (!existsSync(HABITS)) writeFileSync(HABITS, 'date,habit,note\n');
  appendFileSync(HABITS, `${today()},gym,${what.slice(0, 60)}\n`);
  console.log(`Logged workout for ${today()}${minutes ? ` (${minutes} min)` : ''}.`);
} else if (cmd === 'weight') {
  const waist = opt('waist');
  const kg = args[0];
  if (!/^\d{2,3}(\.\d)?$/.test(kg || '')) { console.error('usage: fitness.mjs weight <kg, e.g. 72.4> [--waist cm]'); process.exit(2); }
  if (waist && !/^\d{2,3}(\.\d)?$/.test(waist)) { console.error('--waist must be cm, e.g. 80'); process.exit(2); }
  append(BODY, 'date,weight_kg,waist_cm', `${today()},${kg},${waist || ''}`);
  console.log(`Logged ${kg} kg${waist ? `, waist ${waist} cm` : ''} for ${today()}.`);
} else if (cmd === 'stats') {
  const days = Number(opt('days') || 28);
  const from = new Date(Date.now() - (days - 1) * 864e5).toLocaleDateString('sv-SE');
  const w = rows(WORKOUTS).filter(([d]) => d >= from);
  const b = rows(BODY).filter(([d]) => d >= from);
  const weekFrom = new Date(Date.now() - 6 * 864e5).toLocaleDateString('sv-SE');
  console.log(`Last ${days} days: ${w.length} workout(s), ${w.filter(([d]) => d >= weekFrom).length} in the last 7 days.`);
  for (const [d, m, what] of w.slice(-8)) console.log(`  ${d}${m ? ` ${m}min` : ''}: ${what}`);
  if (b.length) {
    const first = b[0], last = b[b.length - 1];
    console.log(`Bodyweight: ${first[1]} kg (${first[0]}) -> ${last[1]} kg (${last[0]})${last[2] ? `, waist ${last[2]} cm` : ''}`);
  } else console.log('Bodyweight: nothing logged yet.');
} else if (cmd === 'body') {
  // Saturday body check -> data/body.md (newest first). The weekly review reads the latest row.
  const v = { weight: opt('weight-avg'), waist: opt('waist'), pullups: opt('pullups'), pushups: opt('pushups'), skin: opt('skin'), photos: opt('photos') };
  const num = /^\d{1,3}(\.\d)?$/;
  for (const k of ['weight', 'waist', 'pullups', 'pushups', 'skin']) if (v[k] !== undefined && !num.test(v[k])) { console.error(`--${k === 'weight' ? 'weight-avg' : k} must be a number`); process.exit(2); }
  if (v.skin !== undefined && Number(v.skin) > 7) { console.error('--skin is days out of 7'); process.exit(2); }
  if (!Object.values(v).some((x) => x !== undefined)) { console.error('usage: fitness.mjs body --weight-avg 82.4 --waist 90 --pullups 9 --pushups 25 --skin 5 [--photos yes]'); process.exit(2); }
  const FILE = resolve(import.meta.dirname, '..', 'data', 'body.md');
  const head = '# Body\n\nWeekly check every Saturday, newest first. Targets for summer 2027: 79-82 kg, waist -4 to -6 cm, wider shoulders/back.\n\n| Date | Avg weight (kg) | Waist (cm) | Max pull-ups | Max push-ups | Skin routine (/7) | Photos |\n|---|---|---|---|---|---|---|\n';
  const old = existsSync(FILE) ? readFileSync(FILE, 'utf8').split(/\r?\n/).filter((l) => /^\| \d{4}-/.test(l) && !l.startsWith(`| ${today()} `)) : [];
  const row = `| ${today()} | ${v.weight ?? ''} | ${v.waist ?? ''} | ${v.pullups ?? ''} | ${v.pushups ?? ''} | ${v.skin ?? ''} | ${/^y/i.test(v.photos || '') ? 'yes' : ''} |`;
  writeFileSync(FILE, head + [row, ...old].join('\n') + '\n');
  const prev = old[0]?.split('|').slice(1, -1).map((s) => s.trim());
  console.log(`Body check logged for ${today()}.${prev ? ` Last time (${prev[0]}): ${prev[1] || '?'} kg, waist ${prev[2] || '?'} cm, pull-ups ${prev[3] || '?'}, push-ups ${prev[4] || '?'}.` : ' First entry.'}`);
} else {
  console.error('usage: fitness.mjs workout "<text>" [--minutes N] | weight <kg> [--waist cm] | stats [--days N] | body --weight-avg kg --waist cm --pullups n --pushups n --skin d [--photos yes]');
  process.exit(2);
}
