// The routine engine: daily check-ins, the 0-5 score, the "no report = 0/5" rule, the stop rule,
// week totals against targets, the Saturday review, the money split, parked ideas and deadlines.
// One implementation shared by the server (dashboard, reminders) and tools/routine.mjs (the agents).
// Everything is plain Markdown in data/ so it stays readable by hand; the config is
// data/routine/config.json (created from routine.example.json on first use).
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const CONFIG = path.join(DATA, 'routine', 'config.json');
const FILES = {
  daily: path.join(DATA, 'daily-log.md'),
  weekly: path.join(DATA, 'weekly-reviews.md'),
  money: path.join(DATA, 'money.md'),
  body: path.join(DATA, 'body.md'),
  reading: path.join(DATA, 'reading.md'),
  ideas: path.join(DATA, 'ideas.md'),
};
const POINTS = ['dw1', 'dw2', 'body', 'mind', 'discipline'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- dates (always local time, YYYY-MM-DD) ----------
const iso = (d = new Date()) => d.toLocaleDateString('sv-SE');
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const dow = (s) => parse(s).getDay();
const isScoredDay = (s) => dow(s) !== 0; // Mon-Sat are scored; Sunday is off
const weekStart = (s) => addDays(s, -((dow(s) + 6) % 7)); // Monday
/** The day a check-in is for: before 04:00 it still counts as yesterday (late check-ins). */
function checkinDay(now = new Date()) { return now.getHours() < 4 ? addDays(iso(now), -1) : iso(now); }

// ---------- config ----------
function config() {
  if (!fs.existsSync(CONFIG)) {
    fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'routine.example.json'), CONFIG);
  }
  return JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
}
function saveConfig(c) { fs.writeFileSync(CONFIG + '.tmp', JSON.stringify(c, null, 2)); fs.renameSync(CONFIG + '.tmp', CONFIG); }
const pointLabels = (c, date) => (dow(date) === 6 ? c.points.saturday : c.points.weekday);

// ---------- daily log (data/daily-log.md) ----------
// Newest entry at the top. Each entry:
//   ## 2026-12-08 Tue
//   Score: 4/5
//   Points: dw1 yes · dw2 yes · body yes · mind no · discipline yes
//   Done: ...
//   Missed: ... / Why: ...
//   Tomorrow's first task: ...
//   IT apps: 1 · Other apps: 2 · GF: yes · €: 0
//   Source: check-in 23:41
const clean = (s, n = 400) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function readLog() {
  if (!fs.existsSync(FILES.daily)) return [];
  const text = fs.readFileSync(FILES.daily, 'utf8');
  const out = [];
  for (const block of text.split(/^## /m).slice(1)) {
    const lines = block.split(/\r?\n/);
    const date = (lines[0].match(/^(\d{4}-\d\d-\d\d)/) || [])[1]; if (!date) continue;
    const get = (re) => { const l = lines.find((x) => re.test(x)); return l ? l.replace(re, '').trim() : ''; };
    const pts = {}; const pl = get(/^Points:\s*/);
    for (const k of POINTS) pts[k] = new RegExp(`\\b${k}\\s+yes\\b`).test(pl);
    const missedWhy = get(/^Missed:\s*/); const [missed, why] = missedWhy.split(/\s*\/\s*Why:\s*/);
    const nums = get(/^IT apps:\s*/);
    out.push({
      date, score: Number(get(/^Score:\s*/).split('/')[0]) || 0, points: pts,
      done: get(/^Done:\s*/), missed: missed || '', why: why || '', first: get(/^Tomorrow's first task:\s*/),
      it: Number((('IT apps: ' + nums).match(/IT apps:\s*(\d+)/) || [])[1] || 0),
      other: Number((nums.match(/Other apps:\s*(\d+)/) || [])[1] || 0),
      gf: /GF:\s*yes/i.test(nums), eur: Number((nums.match(/€:\s*([\d.]+)/) || [])[1] || 0),
      source: get(/^Source:\s*/), auto: /no report/i.test(get(/^Source:\s*/)),
    });
  }
  return out;
}
function renderEntry(e) {
  const pts = POINTS.map((k) => `${k} ${e.points[k] ? 'yes' : 'no'}`).join(' · ');
  return [`## ${e.date} ${DAY_NAMES[dow(e.date)]}`, `Score: ${e.score}/5`, `Points: ${pts}`, `Done: ${e.done || '-'}`,
    `Missed: ${e.missed || '-'} / Why: ${e.why || '-'}`, `Tomorrow's first task: ${e.first || '-'}`,
    `IT apps: ${e.it} · Other apps: ${e.other} · GF: ${e.gf ? 'yes' : 'no'} · €: ${e.eur}`, `Source: ${e.source}`, ''].join('\n');
}
function writeLog(entries) {
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));
  fs.mkdirSync(DATA, { recursive: true });
  const head = '# Daily log\n\nOne entry per day, newest first. Score = Deep work 1 + Deep work 2 + Body + Mind + Discipline. No report = 0/5.\n\n';
  fs.writeFileSync(FILES.daily, head + sorted.map(renderEntry).join('\n'));
}
const yes = (v) => v === true || /^(y|yes|true|1|si|sí)$/i.test(String(v ?? '').trim());

/** Log (or correct) the check-in for a day. Returns the entry, the money split and any alerts. */
function checkin(input, now = new Date()) {
  const c = config();
  const date = input.date || checkinDay(now);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('date must be YYYY-MM-DD');
  if (date > iso(now)) throw new Error('cannot check in for a future day');
  if (!isScoredDay(date)) throw new Error('Sunday is off: log the Sunday art note instead (routine sunday)');
  const points = Object.fromEntries(POINTS.map((k) => [k, yes(input.points?.[k] ?? input[k])]));
  const num = (v, max) => { const n = Number(v ?? 0); if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`invalid number: ${v}`); return n; };
  const entry = {
    date, points, score: POINTS.filter((k) => points[k]).length,
    done: clean(input.done), missed: clean(input.missed), why: clean(input.why), first: clean(input.first, 200),
    it: num(input.it, 100), other: num(input.other, 100), gf: yes(input.gf), eur: Math.round(num(input.eur, 100000) * 100) / 100,
    source: `check-in ${now.toTimeString().slice(0, 5)}${input.via ? ` via ${clean(input.via, 20)}` : ''}`,
  };
  if (input.score !== undefined && input.score !== '' && Number(input.score) !== entry.score) {
    throw new Error(`score ${input.score}/5 does not match the points given (${entry.score}/5): say which points were earned`);
  }
  const log = readLog().filter((e) => e.date !== date);
  const prev = readLog().find((e) => e.date === date);
  // Last night's bedtime: the evening check-in promises "in bed by 00:00"; the next one confirms it.
  if (input.bedLastNight !== undefined && !yes(input.bedLastNight)) {
    const y = log.filter((e) => e.date < date && !e.auto).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (y && y.points.discipline) { y.points.discipline = false; y.score -= 1; y.source += ' · discipline removed (in bed after 00:00)'; }
  }
  log.push(entry); writeLog(log);
  let split = null;
  const eurDelta = entry.eur - (prev && !prev.auto ? prev.eur : 0);
  if (eurDelta > 0) split = recordMoney(eurDelta, `check-in ${date}`, c);
  return { entry, split, status: status(now) };
}

/** Write 0/5 for every scored day since the start date that has no entry ("No report = 0/5"). */
function fillMissing(now = new Date()) {
  const c = config(); if (!c.startDate) return []; const today = iso(now); const log = readLog(); const have = new Set(log.map((e) => e.date));
  // Today is filled only once the check-in window is over (from 04:00 the next morning).
  const until = checkinDay(now) === today ? addDays(today, -1) : addDays(today, -2);
  const added = [];
  for (let d = c.startDate; d <= until; d = addDays(d, 1)) {
    if (!isScoredDay(d) || have.has(d)) continue;
    const e = { date: d, score: 0, points: Object.fromEntries(POINTS.map((k) => [k, false])), done: '', missed: 'everything', why: 'no report', first: '', it: 0, other: 0, gf: false, eur: 0, source: 'no report (logged 0/5 automatically)', auto: true };
    log.push(e); added.push(d);
  }
  if (added.length) writeLog(log);
  return added;
}

// ---------- status, streaks and the stop rule ----------
function scoredDaysBack(fromDate, n) { const out = []; for (let d = fromDate; out.length < n; d = addDays(d, -1)) if (isScoredDay(d)) out.push(d); return out; }
function status(now = new Date()) {
  const c = config(); const today = iso(now); const day = checkinDay(now); const log = readLog(); const by = new Map(log.map((e) => [e.date, e]));
  const started = !!c.startDate && today >= c.startDate;
  const loggedToday = !!by.get(day) && !by.get(day).auto;
  // Completed days: everything before the check-in day, plus the check-in day once it is logged.
  const lastDone = loggedToday ? day : addDays(day, -1);
  const recent = started ? scoredDaysBack(lastDone, 6).filter((d) => d >= c.startDate).map((d) => ({ date: d, score: by.get(d)?.score ?? 0, logged: !!by.get(d) && !by.get(d).auto })) : [];
  // Streak: consecutive real check-ins (Sundays do not break it).
  let streak = 0; if (started) for (const d of scoredDaysBack(lastDone, 400)) { if (d < c.startDate) break; const e = by.get(d); if (e && !e.auto) streak++; else break; }
  const last2 = recent.slice(0, 2);
  const stopRule = last2.length === 2 && last2.every((r) => r.score < 3);
  const [h, m] = c.checkinAt.split(':').map(Number);
  const checkinDue = started && isScoredDay(day) && !loggedToday && (day < today || now.getHours() * 60 + now.getMinutes() >= h * 60 + m);
  const deadlines = (c.deadlines || []).filter((x) => !x.done).map((x) => ({ ...x, daysLeft: Math.round((parse(x.date) - parse(today)) / 864e5) })).sort((a, b) => a.date.localeCompare(b.date));
  return {
    today, day, dayName: DAY_NAMES[dow(day)], started, startDate: c.startDate, checkinAt: c.checkinAt, isSunday: !isScoredDay(day),
    loggedToday, entry: by.get(day) || null, yesterday: by.get(scoredDaysBack(addDays(day, -1), 1)[0]) || null,
    recent, streak, featureGate: { needed: c.featureGateDays || 7, have: Math.min(streak, c.featureGateDays || 7) },
    stopRule, checkinDue, labels: pointLabels(c, day), week: week(day, now), deadlines, freezeUntil: c.freezeUntil,
    blocks: blocksFor(c, day), money: moneyStatus(c),
  };
}
function blocksFor(c, date) { const d = dow(date); return d === 0 ? c.blocks.sunday : d === 6 ? c.blocks.saturday : c.blocks.weekday; }

// ---------- the week (Mon-Sat) against the targets ----------
function week(date = iso(), now = new Date()) {
  const c = config(); const start = weekStart(date); const log = readLog(); const by = new Map(log.map((e) => [e.date, e]));
  const day = checkinDay(now);
  const days = []; for (let i = 0; i < 6; i++) { const d = addDays(start, i); const e = by.get(d);
    const counts = d < day || (d === day && e && !e.auto); // the open day counts only once logged
    if (c.startDate && d >= c.startDate) days.push({ date: d, name: DAY_NAMES[dow(d)], entry: e || null, counted: counts && d <= day, score: e?.score ?? 0 }); }
  const counted = days.filter((x) => x.counted);
  const sum = (f) => counted.reduce((s, x) => s + (x.entry ? f(x.entry) : 0), 0);
  const t = c.targets;
  const totals = {
    itApps: { value: sum((e) => e.it), target: t.itApps, label: 'IT applications' },
    otherApps: { value: sum((e) => e.other), target: t.otherAppsUntilHired ? t.otherApps : 0, label: 'Other applications' },
    training: { value: sum((e) => (e.points.body ? 1 : 0)), target: t.trainingDays, label: 'Training days' },
    reading: { value: sum((e) => (e.points.mind ? 1 : 0)), target: t.readingDays, label: 'Reading days' },
    gf: { value: sum((e) => (e.gf ? 1 : 0)), target: t.gfDays, label: t.gfLabel || 'Days with partner' },
    avg: { value: counted.length ? Math.round((counted.reduce((s, x) => s + x.score, 0) / counted.length) * 10) / 10 : 0, target: t.avgScore, label: 'Average daily score' },
  };
  const complete = counted.length === days.length && days.length === 6;
  const met = Object.values(totals).every((x) => x.value >= x.target);
  // Biggest leak: the target furthest behind, relative to its size.
  const leak = Object.entries(totals).filter(([, x]) => x.target > 0 && x.value < x.target).sort((a, b) => (a[1].value / a[1].target) - (b[1].value / b[1].target))[0];
  const sunday = addDays(start, -1);
  return { start, end: addDays(start, 5), days, totals, complete, verdict: met ? 'On track' : 'Missed', leak: leak ? { key: leak[0], ...leak[1] } : null, sundayArt: sundayArtDone(sunday), body: latestBody() };
}

/** Saturday review: the verdict is computed (never inflated); Orbit adds the leak in words and one fix. */
function review({ leak, fix, date } = {}, now = new Date()) {
  const w = week(date || checkinDay(now), now);
  if (!clean(fix)) throw new Error('a review needs one fix for next week (--fix)');
  const rows = Object.values(w.totals).map((x) => `| ${x.label} | ${x.value} | ${x.target} | ${x.value >= x.target ? 'yes' : 'no'} |`);
  const scores = w.days.map((d) => `${d.name} ${d.entry ? d.entry.score : '-'}`).join(' · ');
  const block = [`## Week ${w.start} to ${w.end}: ${w.verdict}`, '', `Scores: ${scores}`, '', '| Target | Done | Goal | Met |', '|---|---|---|---|', ...rows, '',
    `Biggest leak: ${clean(leak) || (w.leak ? w.leak.label : 'none')}`, `Fix for next week: ${clean(fix)}`,
    `Body: ${w.body ? `${w.body.date}: ${w.body.weight || '?'} kg avg, waist ${w.body.waist || '?'} cm, pull-ups ${w.body.pullups || '?'}, push-ups ${w.body.pushups || '?'}` : 'not logged this week'}`,
    `Sunday art (previous Sunday): ${w.sundayArt ? 'done' : 'missing'}`, ''].join('\n');
  const prev = fs.existsSync(FILES.weekly) ? fs.readFileSync(FILES.weekly, 'utf8').replace(/^# Weekly reviews\s*/, '') : '';
  const kept = prev.split(/^(?=## Week )/m).filter((b) => b.trim() && !b.startsWith(`## Week ${w.start} `)).join('');
  fs.writeFileSync(FILES.weekly, `# Weekly reviews\n\nNewest first. Verdict is computed from the daily log: On track only if every target is met.\n\n${block}\n${kept}`);
  return { ...w, text: block };
}

// ---------- money ----------
function recordMoney(amount, source, c = config()) {
  const m = c.money; const toHome = m.homeFixed == null ? null : Math.min(amount, m.homeFixed);
  const rest = amount - (toHome || 0); const toFund = toHome == null ? null : Math.round(rest * (m.fundPercent / 100) * 100) / 100;
  const toLive = toHome == null ? null : Math.round((rest - toFund) * 100) / 100;
  if (toFund != null) { m.fundBalance = Math.round(((m.fundBalance || 0) + toFund) * 100) / 100; saveConfig(c); }
  if (!fs.existsSync(FILES.money)) fs.writeFileSync(FILES.money, `# Money\n\nEvery € earned, split: fixed amount for home, then ${m.fundPercent}%+ of the rest to the move-out/emergency fund, the rest to live.\n\n| Date | Source | € in | Home | Fund | Live | Fund balance |\n|---|---|---|---|---|---|---|\n`);
  fs.appendFileSync(FILES.money, `| ${iso()} | ${clean(source, 60)} | ${amount} | ${toHome ?? 'set amount'} | ${toFund ?? '-'} | ${toLive ?? '-'} | ${m.fundBalance ?? 0} |\n`);
  return { amount, toHome, toFund, toLive, fundBalance: m.fundBalance || 0, needsHomeAmount: m.homeFixed == null };
}
function moneyStatus(c = config()) {
  const m = c.money; const target = m.monthlyExpenses ? m.monthlyExpenses * 3 : null;
  return { fundBalance: m.fundBalance || 0, fundTarget: target, investingAllowed: !!target && (m.fundBalance || 0) >= target, homeFixed: m.homeFixed, fundPercent: m.fundPercent };
}
function setMoney(key, value) {
  const c = config(); const n = Number(value);
  if (!['homeFixed', 'monthlyExpenses', 'fundBalance', 'fundPercent'].includes(key)) throw new Error('key must be homeFixed, monthlyExpenses, fundBalance or fundPercent');
  if (!Number.isFinite(n) || n < 0) throw new Error('value must be a number');
  if (key === 'fundPercent' && n < 30) throw new Error('the fund share is 30% or more');
  c.money[key] = n; saveConfig(c); return moneyStatus(c);
}

// ---------- reading, Sunday art, ideas, deadlines, body ----------
function appendSection(file, title, intro, line) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, `# ${title}\n\n${intro}\n\n`);
  fs.appendFileSync(file, line + '\n');
}
function logReading(book, pages, note) {
  if (!clean(book)) throw new Error('book title needed');
  appendSection(FILES.reading, 'Reading', 'One book a month. Mind block: 30 minutes, phone in another room. Sunday: one piece of art + 3 lines.', `- ${iso()} · ${clean(book, 120)}${pages ? ` · ${Number(pages) || clean(pages, 20)} pages` : ''}${clean(note) ? ` · ${clean(note)}` : ''}`);
}
function logSundayArt(what, lines) {
  if (!clean(what) || !clean(lines)) throw new Error('say what you watched/heard/saw and write 3 lines about it');
  appendSection(FILES.reading, 'Reading', 'One book a month. Mind block: 30 minutes, phone in another room. Sunday: one piece of art + 3 lines.', `- ${iso()} · Sunday art · ${clean(what, 120)} · ${clean(lines, 600)}`);
}
function sundayArtDone(sunday) { return fs.existsSync(FILES.reading) && fs.readFileSync(FILES.reading, 'utf8').includes(`- ${sunday} · Sunday art`); }
function parkIdea(text) {
  const c = config(); if (!clean(text)) throw new Error('idea text needed');
  appendSection(FILES.ideas, 'Parked ideas', `New directions and side projects go here, not into the week.${c.freezeUntil ? ` Nothing here is acted on before ${c.freezeUntil}.` : ''}`, `- ${iso()} · ${clean(text, 500)}`);
  return c.freezeUntil;
}
function deadlineDone(index) { const c = config(); const open = (c.deadlines || []).filter((x) => !x.done); const d = open[Number(index) - 1]; if (!d) throw new Error('no such open deadline'); d.done = iso(); saveConfig(c); return d; }
/** Latest weekly body check (data/body.md, written by tools/fitness.mjs body). */
function latestBody() {
  if (!fs.existsSync(FILES.body)) return null;
  const row = fs.readFileSync(FILES.body, 'utf8').split(/\r?\n/).filter((l) => /^\| \d{4}-/.test(l))[0]; if (!row) return null;
  const [date, weight, waist, pullups, pushups, skin, photos] = row.split('|').slice(1, -1).map((s) => s.trim());
  return { date, weight, waist, pullups, pushups, skin, photos };
}

module.exports = { config, checkin, fillMissing, status, week, review, setMoney, moneyStatus, logReading, logSundayArt, parkIdea, deadlineDone, readLog, latestBody, checkinDay, iso, addDays, POINTS, FILES };
