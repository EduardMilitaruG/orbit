#!/usr/bin/env node
// The routine for agents: check-ins, the week, the Saturday review, money, reading, ideas, deadlines.
// Logic lives in lib/routine.js (the dashboard uses the same code). Run each command plainly, one per call.
//   node tools/routine.mjs status                          today: logged?, streak, stop rule, week so far, deadlines
//   node tools/routine.mjs checkin --points dw1,dw2,body,mind,discipline --it 1 --other 2 --gf yes --eur 0
//        --done "..." --missed "..." --why "..." --first "..." [--score 5] [--date YYYY-MM-DD] [--bed-last-night no]
//   node tools/routine.mjs fill                            log 0/5 for days with no report
//   node tools/routine.mjs week [--date YYYY-MM-DD]        totals vs targets for that Mon-Sat week
//   node tools/routine.mjs review --leak "..." --fix "..." write the Saturday review (verdict is computed)
//   node tools/routine.mjs money status | money set homeFixed|monthlyExpenses|fundBalance|fundPercent <n>
//   node tools/routine.mjs read "<book>" [--pages N] [--note "..."]
//   node tools/routine.mjs sunday "<what>" "<3 lines about it>"
//   node tools/routine.mjs idea "<new direction or side project>"   parks it until the freeze date
//   node tools/routine.mjs deadline done <n>                n = position in the open list from status
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../lib/routine.js');

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const [cmd, ...rest] = args;
const fmtWeek = (w) => [
  `Week ${w.start} to ${w.end}${w.complete ? '' : ' (so far)'}: ${w.days.map((d) => `${d.name} ${d.entry ? `${d.entry.score}/5${d.entry.auto ? ' (no report)' : ''}` : d.counted ? '0/5' : '-'}`).join(' · ')}`,
  ...Object.values(w.totals).map((x) => `- ${x.label}: ${x.value} / ${x.target}${x.value >= x.target ? ' ok' : ''}`),
  `Verdict if it ended now: ${w.verdict}${w.leak ? ` · biggest leak: ${w.leak.label} (${w.leak.value}/${w.leak.target})` : ''}`,
  `Body check: ${w.body ? `${w.body.date} · ${w.body.weight || '?'} kg · waist ${w.body.waist || '?'} cm · pull-ups ${w.body.pullups || '?'} · push-ups ${w.body.pushups || '?'}` : 'none logged'} · Sunday art (last Sunday): ${w.sundayArt ? 'done' : 'missing'}`,
].join('\n');

try {
  if (cmd === 'status') {
    R.fillMissing();
    const s = R.status();
    if (!s.started) console.log(`The routine starts ${s.startDate}. Nothing is scored before that.`);
    console.log(`${s.dayName} ${s.day}: ${s.isSunday ? 'Sunday, off (art + 3 lines).' : s.loggedToday ? `checked in, ${s.entry.score}/5.` : `not checked in yet (due ${s.checkinAt}).`}`);
    console.log(`Last days: ${s.recent.map((r) => `${r.date.slice(5)} ${r.score}/5${r.logged ? '' : ' (no report)'}`).join(' · ') || 'none yet'}`);
    console.log(`Streak of real check-ins: ${s.streak} (new features unlock at ${s.featureGate.needed})`);
    if (s.stopRule) console.log('STOP RULE: the last two days were under 3/5. Ask what broke. Propose no new plans, tools or projects until the routine runs again.');
    if (s.yesterday?.first) console.log(`First task today (from last check-in): ${s.yesterday.first}`);
    console.log(fmtWeek(s.week));
    if (s.deadlines.length) console.log(`Open deadlines:\n${s.deadlines.map((d, i) => `${i + 1}. ${d.date} (${d.daysLeft < 0 ? `${-d.daysLeft} days late` : `${d.daysLeft} days left`}): ${d.text}`).join('\n')}`);
    console.log(`Fund: ${s.money.fundBalance} €${s.money.fundTarget ? ` of ${s.money.fundTarget} € (3 months)` : ' (monthly expenses not set)'}${s.money.homeFixed == null ? ' · fixed amount for home not set' : ''}`);
  } else if (cmd === 'checkin') {
    const points = (opt('points') || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
    const bad = points.filter((p) => !R.POINTS.includes(p));
    if (bad.length) throw new Error(`unknown point(s): ${bad.join(', ')}. Use: ${R.POINTS.join(', ')}`);
    const input = { date: opt('date'), score: opt('score'), it: opt('it'), other: opt('other'), gf: opt('gf'), eur: opt('eur'), done: opt('done'), missed: opt('missed'), why: opt('why'), first: opt('first'), via: opt('via') || 'chat' };
    const bed = opt('bed-last-night'); if (bed !== undefined) input.bedLastNight = bed;
    input.points = Object.fromEntries(R.POINTS.map((k) => [k, points.includes(k)]));
    const r = R.checkin(input);
    console.log(`Logged ${r.entry.date}: ${r.entry.score}/5 (${R.POINTS.filter((k) => r.entry.points[k]).join(', ') || 'no points'}). IT apps ${r.entry.it} · other ${r.entry.other} · GF ${r.entry.gf ? 'yes' : 'no'} · € ${r.entry.eur}.`);
    if (r.split) console.log(r.split.needsHomeAmount ? `€ ${r.split.amount} logged, but the fixed amount for home is not set: ask the user, then run  money set homeFixed <n>` : `Split of € ${r.split.amount}: home ${r.split.toHome} · fund ${r.split.toFund} · live ${r.split.toLive} · fund balance ${r.split.fundBalance}`);
    console.log(`Streak: ${r.status.streak}.${r.status.stopRule ? ' STOP RULE: two days under 3/5 in a row.' : ''}`);
  } else if (cmd === 'fill') {
    const added = R.fillMissing(); console.log(added.length ? `Logged 0/5 (no report) for: ${added.join(', ')}` : 'No missing days.');
  } else if (cmd === 'week') {
    console.log(fmtWeek(R.week(opt('date') || R.checkinDay())));
  } else if (cmd === 'review') {
    const r = R.review({ leak: opt('leak'), fix: opt('fix'), date: opt('date') });
    console.log(r.text);
  } else if (cmd === 'money') {
    if (rest[0] === 'set') { const s = R.setMoney(rest[1], rest[2]); console.log(`Saved. Fund ${s.fundBalance} €, home fixed ${s.homeFixed ?? 'not set'}, fund share ${s.fundPercent}%.`); }
    else { const s = R.moneyStatus(); console.log(`Fund ${s.fundBalance} €${s.fundTarget ? ` of ${s.fundTarget} € target (3 months of expenses)` : ' · monthly expenses not set'} · investing ${s.investingAllowed ? 'allowed (fund full)' : 'not yet: fund first'} · home fixed ${s.homeFixed ?? 'not set'} · fund share ${s.fundPercent}%`); }
  } else if (cmd === 'read') {
    R.logReading(rest[0], opt('pages'), opt('note')); console.log('Reading logged.');
  } else if (cmd === 'sunday') {
    R.logSundayArt(rest[0], rest[1]); console.log('Sunday art logged.');
  } else if (cmd === 'idea') {
    const until = R.parkIdea(rest.join(' ')); console.log(`Parked in ideas.md.${until ? ` Not acted on before ${until}.` : ''} Back to this week's targets.`);
  } else if (cmd === 'deadline' && rest[0] === 'done') {
    const d = R.deadlineDone(rest[1]); console.log(`Done: ${d.text}`);
  } else {
    console.error('usage: routine.mjs status | checkin ... | fill | week | review --leak --fix | money status|set | read | sunday | idea | deadline done <n>');
    process.exit(2);
  }
} catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }
