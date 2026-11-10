#!/usr/bin/env node
/* Replays real v0.4 recordings through this build's actual code (model, site leanings, meter, response map,
 * learner) and reports what it would have done, next to what v0.4 actually did. Also prints the evidence the
 * response map quotes (how each kind of answer played out in the recordings).
 *
 *   node sim/replay.js <windows.json> <feedback.json> [--json out.json]
 *
 * It cannot know how the person would have reacted to a different nudge, so it compares WHEN nudges would fire,
 * not what they would achieve. After each replayed nudge the person is assumed to take the cheapest way to carry on
 * ("Got it" where offered, as the recorded person did 102 times out of 124 answers; else "Keep going" while one is left;
 * else "That's wrong"), which is the worst case for the response map's rules. */
'use strict';
const fs = require('fs'), path = require('path');
const core = (f) => require(path.join(__dirname, '..', 'extension', 'src', 'core', f));
const U = core('util.js'), M = core('model.js'), S = core('sites.js'), PO = core('policy.js'), MT = core('meter.js');
const L = core('learner.js'), MG = core('migrate.js'), K = core('commit.js');

const [, , wf, ff] = process.argv;
if (!wf || !ff) { console.error('usage: node sim/replay.js <windows.json> <feedback.json> [--json out.json]'); process.exit(1); }
const ji = process.argv.indexOf('--json'), JSON_OUT = ji > 0 ? process.argv[ji + 1] : '';
const W = JSON.parse(fs.readFileSync(wf, 'utf8')).filter((w) => w && w.host && Number.isFinite(w.t) && !w.synthetic).sort((a, b) => a.t - b.t);
const F = JSON.parse(fs.readFileSync(ff, 'utf8')).filter((e) => e && Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x) => (x === null ? '-' : (Math.round(x * 10) / 10).toFixed(1));
const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');

// ------------------------------------------------------------------ sessions and site groups
const SESSION_GAP = 5 * U.MIN;
const sessions = [];
{
  const open = {};
  for (const w of W) {
    let s = open[w.host];
    if (!s || w.t - s.end > SESSION_GAP) { s = open[w.host] = { host: w.host, start: w.t, end: w.t, n: 0 }; sessions.push(s); }
    s.end = w.t; s.n++;
  }
}
// sites grouped by the person's own explicit answers ("I'm drifting" vs "I'm focused" / "That's wrong")
const votes = {};
for (const e of F) {
  const y = e.kind === 'user' ? (e.action === 'drifting' ? 1 : e.action === 'focused' ? 0 : null) : e.kind === 'nudge-action' && e.action === 'wrong' ? 0 : null;
  if (y === null) continue;
  const v = votes[e.host] || (votes[e.host] = [0, 0]);
  v[y]++;
}
const group = (host) => { const v = votes[host]; if (!v) return ''; return v[1] > v[0] ? 'feed' : v[0] > v[1] ? 'work' : ''; };
const workHosts = Object.keys(votes).filter((h) => group(h) === 'work'), feedHosts = Object.keys(votes).filter((h) => group(h) === 'feed');
const counted = (s) => (group(s.host) === 'work' ? s.end - s.start >= 2 * U.MIN : group(s.host) === 'feed' ? s.end - s.start >= 6 * U.MIN : false);

// ------------------------------------------------------------------ one replay of this build
function replay(opts) {
  const st = K.clampSettings({});
  const Sm = MT.newMeter(), Lr = L.newLearner(), m = M.SEED;
  const nudges = [];
  const learnQueue = opts.learn ? MG.examples(W, F) : [];
  let qi = 0, learned = 0, driftSec = 0, lastT = 0, rests = 0, spent = 0;
  for (const w of W) {
    while (qi < learnQueue.length && learnQueue[qi].t <= w.t) { // answers only affect what comes after them
      const ex = learnQueue[qi++];
      const z = M.standardize(M.inputs(ex.f), m);
      L.learn(Lr, { z, site: ex.site, hb: ex.hb, cat: ex.cat, prior: opts.priors ? S0(ex.host, ex.site) : 0, intent: 0, global: M.globalLogit(z, m) }, ex.label, ex.t, m.version);
      learned++;
    }
    const site = U.siteOf(w.host);
    const rec = Object.assign({}, w, { ts: w.t, site });
    const ctx = { site, hb: U.hourBucket(w.t), cat: w.cat || '', prior: opts.priors ? S0(w.host, site) : 0, intent: 0 };
    const res = MT.push(Sm, rec, { settings: st, paused: false, intent: null, score: (f, s2) => M.score(f, Object.assign({}, ctx, { site: s2 }), m, Lr.personal) });
    if (res.drifting && lastT) driftSec += Math.min(10, Math.max(0, (w.t - lastT) / 1000));
    lastT = w.t;
    if (res.nudge) {
      nudges.push({ t: w.t, host: w.host, level: res.nudge.level, ctx: res.nudge.ctx.key, allowAck: res.nudge.allowAck, typed: res.nudge.typed });
      MT.markShown(Sm, site, 'card', w.t);
      MT.watchNudge(Sm, site, 'n' + w.t, w.t); // as background.js does: ignored while scrolling on = tuned out
      // The recordings do not say how the person would have reacted, so a reaction is assumed (opts.react):
      //  cheapest: "Got it" where it is offered; otherwise a "Keep going" while one is left; otherwise "That's wrong";
      //  ignore:   never answer (leave the corner card, or reload the page).
      if (opts.react !== 'ignore') {
        if (res.nudge.allowAck) MT.applyAction(Sm, 'ack', w.t + 2000, site, st, { latencySec: 2 });
        else if (!res.nudge.typed && MT.overridesLeft(Sm, st) > 0) MT.applyAction(Sm, 'keep', w.t + 4000, site, st);
        else MT.applyAction(Sm, 'wrong', w.t + 4000, site, st);
      }
    }
    if (res.block && res.block.fresh) { nudges.push({ t: w.t, host: w.host, level: 4, ctx: 'rest', allowAck: false, typed: false }); rests++; }
    if (res.spent) spent++;
  }
  return { nudges, learned, rests, spent, driftHours: driftSec / 3600 };
}
const S0 = (host, site) => S.dayOne(host, site);

function scoreSessions(nudges) {
  const out = { work: [0, 0], feed: [0, 0], firstMin: [] };
  for (const s of sessions) {
    if (!counted(s)) continue;
    const g = group(s.host);
    const inS = nudges.filter((n) => n.host === s.host && n.t >= s.start && n.t <= s.end + 5000);
    out[g][1]++;
    if (inS.length) { out[g][0]++; if (g === 'feed') out.firstMin.push((inS[0].t - s.start) / U.MIN); }
  }
  return out;
}

const asRan = F.filter((e) => e.kind === 'nudge-shown').map((e) => ({ t: e.t, host: e.host, level: e.level }));
const runs = {
  'v0.4 as it ran': { nudges: asRan },
  '1.1, page shape only': replay({ priors: false, learn: false }),
  '1.1 on day one (shape + site leanings)': replay({ priors: true, learn: false }),
  '1.1 learning from the answers as they came': replay({ priors: true, learn: true }),
  '1.1 day one, never answering': replay({ priors: true, learn: false, react: 'ignore' })
};

// ------------------------------------------------------------------ evidence: how each answer played out
function evidence() {
  const byHost = {};
  for (const w of W) (byHost[w.host] || (byHost[w.host] = [])).push(w.t);
  const present = (h, a, b) => (byHost[h] || []).some((t) => t > a && t <= b);
  const visitStart = (h, t) => { const tt = byHost[h] || []; let i = tt.findIndex((x) => x > t) - 1; if (i < 0) i = tt.length - 1; if (i < 0) return t; while (i > 0 && tt[i] - tt[i - 1] <= SESSION_GAP) i--; return tt[i]; };
  const shows = F.filter((e) => e.kind === 'nudge-shown'), acts = F.filter((e) => e.kind === 'nudge-action');
  const pairs = shows.map((s, k) => {
    const next = k + 1 < shows.length ? shows[k + 1].t : Infinity;
    return [s, acts.find((a) => a.host === s.host && a.t >= s.t && a.t < Math.min(next, s.t + 10 * U.MIN)) || null];
  });
  const by = {};
  for (const [s, a] of pairs) {
    if (!a) continue;
    const k = a.action, o = by[k] || (by[k] = { n: 0, lat: [], stayed: 0, nextGap: [], backLater: 0, left: 0, intoVisit: [] });
    o.n++; o.lat.push((a.t - s.t) / 1000); o.intoVisit.push((s.t - visitStart(s.host, s.t)) / U.MIN);
    const stayed = present(s.host, a.t + 20000, a.t + 180000);
    if (stayed) o.stayed++; else { o.left++; if (present(s.host, a.t + 5 * U.MIN, a.t + 30 * U.MIN)) o.backLater++; }
    const nn = shows.find((x) => x.host === s.host && x.t > a.t);
    if (nn) o.nextGap.push((nn.t - a.t) / U.MIN);
  }
  const level = {};
  for (const [s, a] of pairs) { const l = level[s.level] || (level[s.level] = { n: 0, close: 0 }); l.n++; if (a && a.action === 'close') l.close++; }
  const ackLoop = pairs.filter(([s, a]) => a && a.action === 'ack' && shows.some((x) => x.host === s.host && x.t > a.t && x.t - a.t <= 10 * U.MIN)).length;
  const days = {};
  for (const [s, a] of pairs) { const d = U.dayKey(s.t), o = days[d] || (days[d] = {}); const k = a ? a.action : 'none'; o[k] = (o[k] || 0) + 1; }
  return { nudges: shows.length, answered: pairs.filter((p) => p[1]).length, by, level, ackLoop, days };
}
const ev = evidence();

// ------------------------------------------------------------------ print
const days = new Set(W.map((w) => U.dayKey(w.t)));
console.log('Recordings: ' + W.length + ' windows, ' + days.size + ' days (' + U.dayKey(W[0].t) + ' to ' + U.dayKey(W[W.length - 1].t) + '), ' + F.length + ' feedback events.');
console.log('Sites grouped by the person\'s explicit answers: ' + workHosts.length + ' work, ' + feedHosts.length + ' feed.');
console.log('Counted sessions: work >= 2 min, feed >= 6 min (a visit = one site with no gap over 5 min).\n');
const rows = [];
for (const [name, r] of Object.entries(runs)) {
  const sc = scoreSessions(r.nudges);
  rows.push({ name, work: sc.work, feed: sc.feed, first: median(sc.firstMin), total: r.nudges.length, learned: r.learned || 0, driftHours: r.driftHours || null,
    ctx: r.nudges.reduce((a, n) => { if (n.ctx) a[n.ctx] = (a[n.ctx] || 0) + 1; return a; }, {}) });
}
const pad = (s, n) => String(s).padEnd(n);
console.log(pad('', 44) + pad('work sessions nudged', 24) + pad('feed sessions nudged', 24) + 'first nudge in a feed session (median min)');
for (const r of rows) console.log(pad(r.name, 44) + pad(r.work[0] + ' of ' + r.work[1] + ' (' + pct(r.work[0], r.work[1]) + ')', 24) + pad(r.feed[0] + ' of ' + r.feed[1] + ' (' + pct(r.feed[0], r.feed[1]) + ')', 24) + r1(r.first));
const lr = rows.find((r) => r.learned);
console.log('\nAnswers learned from in the learning run: ' + (lr ? lr.learned : 0) + '. Nudges per day: ' + rows.map((r) => r.name.split(' (')[0] + ' ' + r1(r.total / days.size)).join(', ') + '.');
for (const [name, r] of Object.entries(runs)) if (r.rests !== undefined) console.log('  ' + name + ': ' + r.rests + ' rests, ' + r.spent + ' tune-outs that spent a "Keep going", contexts ' + JSON.stringify(rows.find((x) => x.name === name).ctx));
console.log('Feed time it counted, and nudges per hour of it: ' + rows.filter((r) => r.driftHours).map((r) => r.name.split(' (')[0] + ' ' + r1(r.driftHours) + ' h, ' + r1(r.total / r.driftHours) + '/h').join('; ') + '.');
console.log('Nudges by context in the last run (rests are rest blocks): ' + JSON.stringify(lr.ctx));
console.log('(After each replayed nudge the person is assumed to take the cheapest way to carry on: "Got it" where offered, else "Keep going" while one is left, else "That\'s wrong".)');
console.log('\nHow the recorded answers played out (' + ev.nudges + ' nudges, ' + ev.answered + ' answered):');
for (const [k, o] of Object.entries(ev.by)) {
  console.log('  ' + pad(k, 6) + ' ' + pad(o.n + 'x', 6) + ' median ' + r1(median(o.lat)) + ' s to answer, ' + pct(o.lat.filter((x) => x <= 3).length, o.n) + ' within 3 s; ' +
    'still on the site 20 s-3 min later ' + pct(o.stayed, o.n) + '; back 5-30 min later ' + o.backLater + ' of ' + o.left + ' who left; ' +
    'next nudge on that site after a median ' + r1(median(o.nextGap)) + ' min; ' + r1(median(o.intoVisit)) + ' min into the visit');
}
for (const [l, o] of Object.entries(ev.level)) console.log('  level ' + l + ': ' + o.n + ' nudges, ended in "Close" ' + o.close + ' times (' + pct(o.close, o.n) + ')');
console.log('  "Got it" followed by another nudge on the same site within 10 min: ' + ev.ackLoop + ' of ' + (ev.by.ack ? ev.by.ack.n : 0));
console.log('  per day: ' + Object.entries(ev.days).map(([d, o]) => d.slice(5) + ' ' + Object.entries(o).map(([k, v]) => k + ' ' + v).join(', ')).join(' | '));
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ rows, evidence: ev }, null, 1));
