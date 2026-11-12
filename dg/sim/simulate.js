#!/usr/bin/env node
/* 10x Blocker population simulator.
 *
 * Simulated people with different habits browse for N days. Every decision runs through the REAL code: the
 * extension's scoring, learning, bandit and privacy modules, and the learning server's aggregation. The world is
 * deliberately not what the starting model assumes (news feeds carry a lot of text, image grids are work for
 * some people and a time sink for others, a YouTube watch page is a lecture or entertainment depending on who and
 * what), so the question is whether the system learns its way out of that without anyone calibrating anything.
 *
 *   node sim/simulate.js [--users 1000] [--days 30] [--sigma 2] [--attack 0] [--trim 0.2] [--seed 1] [--out file]
 */
'use strict';
const path = require('path'), fs = require('fs');
const core = (f) => require(path.join(__dirname, '..', 'extension', 'src', 'core', f));
const U = core('util.js'), M = core('model.js'), L = core('learner.js'), B = core('bandit.js');
const P = core('privacy.js'), N = core('nudges.js'), S = core('sites.js'), PO = core('policy.js');
const SC = require(path.join(__dirname, '..', 'server', 'core.js'));

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const USERS = Number(arg('users', 1000)), DAYS = Number(arg('days', 30)), SEED = Number(arg('seed', 1));
const SIGMA = Number(arg('sigma', P.CFG.SIGMA)), ATTACK = Number(arg('attack', 0)), TRIM = Number(arg('trim', 0.2));
const JOIN_DAY = Number(arg('joinday', 20)), NEW_USERS = Number(arg('newusers', Math.round(USERS / 10)));
const OUT = arg('out', '');
const MIN_GRAD = arg('mingrad', ''); // the server's wait before its first model check (ships at 100)
const WORLD = arg('world', 'real');
const FLAT = process.argv.includes('--flat'); // ablation: one belief for every context and no response-map rules (the 1.0 chooser)
const CONTROL = Number(arg('control', 0.2)); // share of people in the random-variant control group
const ATTACK_STYLE = arg('attackstyle', 'naive'); // naive: huge updates; smart: biased updates that stay inside every bound
const QUIET = process.argv.includes('--quiet');
P.CFG.SIGMA = SIGMA; // privacy noise level under test (the extension ships with 2)
const rng = U.seeded(SEED);
const T0 = new Date(2026, 10, 1, 0, 0, 0).getTime();

// ------------------------------------------------------------------ the world
// page type -> [mean, sd] for items in view, media share, text share, new items per second; sites they live on
const PAGES = {
  feed: { f: [[5.5, 1.8], [0.55, 0.15], [0.10, 0.06], [0.22, 0.08]], sites: ['reddit.com', 'x.com', 'instagram.com', 'facebook.com'] },
  shorts: { f: [[2.5, 1.0], [0.85, 0.08], [0.03, 0.02], [0.25, 0.08]], sites: ['tiktok.com', 'instagram.com', 'youtube.com'] },
  news: { f: [[6.0, 1.5], [0.35, 0.10], [0.30, 0.08], [0.15, 0.06]], sites: ['cnn.com', 'dawn.com', 'bbc.com', 'yahoo.com'] },
  grid: { f: [[7.0, 2.0], [0.60, 0.15], [0.15, 0.08], [0.10, 0.05]], sites: ['daraz.pk', 'amazon.com', 'pinterest.com', 'aliexpress.com'] },
  search: { f: [[6.0, 1.5], [0.06, 0.04], [0.50, 0.08], [0.05, 0.03]], sites: ['google.com', 'bing.com', 'duckduckgo.com'] },
  article: { f: [[0.4, 0.4], [0.05, 0.04], [0.45, 0.08], [0.01, 0.01]], sites: ['medium.com', 'wikipedia.org', 'theguardian.com'] },
  docs: { f: [[1.0, 0.6], [0.02, 0.02], [0.55, 0.07], [0.01, 0.01]], sites: ['github.com', 'stackoverflow.com', 'mozilla.org', 'overleaf.com'] },
  watch: { f: [[0.7, 0.5], [0.55, 0.08], [0.06, 0.03], [0.02, 0.01]], sites: ['youtube.com'] }
};
// "real": the mean and spread of each page type in the v0.4 tester's recordings (Oct 16-28 2026), measured exactly
// as this version measures: per site, over the minute before each 5-second window (sim/replay.js has the data path).
if (WORLD === 'real') {
  const F = { feed: [[4.084, 1.951], [0.287, 0.226], [0.222, 0.123], [0.189, 0.184]], shorts: [[2.518, 3.042], [0.514, 0.222], [0.058, 0.086], [0.071, 0.132]],
    news: [[4.865, 1.039], [0.054, 0.024], [0.008, 0.006], [1.256, 0.472]], grid: [[1.423, 1.182], [0.614, 0.234], [0.08, 0.22], [0.235, 0.15]],
    search: [[2.377, 3.283], [0.136, 0.224], [0.087, 0.049], [0.282, 0.4]], article: [[0.334, 0.73], [0.021, 0.04], [0.17, 0.222], [0.039, 0.131]],
    docs: [[0.365, 0.696], [0.034, 0.105], [0.23, 0.145], [0.023, 0.078]], watch: [[1.343, 2.5], [0.455, 0.192], [0.037, 0.012], [0.052, 0.129]] };
  for (const k in F) PAGES[k].f = F[k];
}
// "shifted": what the page sensing measures differs from what the starting model assumes (bigger cards, faster
// flow, busy search pages), so the starting model is clearly wrong in places.
if (WORLD === 'shifted') {
  const F = { feed: [[2.2, 0.9], [0.45, 0.15], [0.18, 0.07], [0.55, 0.15]], shorts: [[1.1, 0.4], [0.8, 0.1], [0.04, 0.03], [0.4, 0.1]],
    news: [[3.5, 1.2], [0.25, 0.1], [0.32, 0.08], [0.4, 0.12]], grid: [[9, 2], [0.65, 0.15], [0.12, 0.06], [0.35, 0.12]],
    search: [[8, 1.5], [0.05, 0.04], [0.45, 0.08], [0.12, 0.05]], article: [[0.2, 0.3], [0.06, 0.05], [0.42, 0.08], [0.02, 0.02]],
    docs: [[0.8, 0.6], [0.02, 0.02], [0.5, 0.08], [0.03, 0.02]], watch: [[0.9, 0.6], [0.5, 0.1], [0.08, 0.04], [0.05, 0.03]] };
  for (const k in F) PAGES[k].f = F[k];
}
const TYPES = Object.keys(PAGES);
const EDU = ['Education', 'Science & Technology', 'Howto & Style'], FUN = ['Entertainment', 'Gaming', 'Comedy', 'People & Blogs'];

// how often each kind of person opens each page type, and how often that visit is drifting FOR THEM
const ARCH = {
  scroller: { mix: [4, 3, 1, 1, 1, 1, 0.5, 2], drift: [0.92, 0.96, 0.7, 0.65, 0.02, 0.1, 0.02], edu: 0.2, base: -0.6, work: 0.3 },
  student: { mix: [2, 1, 0.5, 0.5, 3, 2, 3, 3], drift: [0.85, 0.95, 0.6, 0.3, 0.02, 0.05, 0.02], edu: 0.75, base: -0.2, work: 0.9 },
  newsie: { mix: [1, 0.5, 5, 0.5, 2, 2, 1, 1], drift: [0.8, 0.9, 0.85, 0.4, 0.02, 0.15, 0.02], edu: 0.4, base: -0.8, work: 0.5 },
  designer: { mix: [2, 1, 1, 4, 2, 1, 2, 1], drift: [0.8, 0.9, 0.6, 0.08, 0.02, 0.05, 0.02], edu: 0.5, base: -0.4, work: 0.8 }
};
const ARCH_NAMES = Object.keys(ARCH);

// how likely a nudge variant is to work on a given kind of person in a given context (hidden from the system).
// The context effects are assumptions in the spirit of the response map (a repeated check-in card wears out; changing
// the page helps after a tune-out; "Back to ..." helps after a return; hiding recommendations helps on video).
const CTX_EFFECT = {
  fresh: { kind: {}, after: { grey: -0.1 } },
  habituated: { kind: { card: -0.8, mirror: -0.3, intent: -0.2, breath: 0.2, future: -0.1 }, after: { none: -0.4, grey: 0.3, blur: 0.3 }, delay: { 6: 0.2 } },
  back: { kind: { card: -0.4, intent: 0.2 }, after: { blur: 0.2 }, primary: { back: 0.3 } }
};
function trueSuccess(u, g, ctx) {
  const a = u.arch, c = ctx || { medium: 'feed', state: 'fresh' }, e = CTX_EFFECT[c.state] || CTX_EFFECT.fresh;
  let l = ARCH[a].base;
  l += (e.kind && e.kind[g.kind]) || 0;
  l += (e.after && e.after[g.after]) || 0;
  l += (e.delay && e.delay[g.delay]) || 0;
  if (e.primary && e.primary[g.primary] && (g.primary !== 'back' || u.hasWork)) l += e.primary[g.primary];
  if (c.medium === 'video') l += (g.kind === 'mirror' ? -0.4 : 0) + (g.after === 'blur' ? 0.3 : 0);
  l += { card: 0, mirror: a === 'newsie' ? 0.5 : 0.2, intent: a === 'student' ? 0.6 : a === 'designer' ? 0.2 : a === 'newsie' ? -0.2 : 0, breath: a === 'scroller' ? 0.5 : 0, future: 0.3 }[g.kind];
  l += { warm: 0.1, plain: 0, direct: a === 'student' ? -0.4 : a === 'scroller' ? 0.3 : 0 }[g.tone];
  l += g.delay === 0 ? 0 : a === 'scroller' ? (g.delay === 3 ? 0.2 : 0.3) : a === 'student' && g.delay === 6 ? -0.2 : 0;
  l += g.primary === 'back' ? (u.hasWork ? 0.4 : 0) : g.primary === 'break' ? (a === 'newsie' ? 0.2 : -0.1) : 0;
  l += u.quirk;
  return U.sigmoid(l);
}

function sampleFeatures(type) {
  const f = PAGES[type].f.map(([m, s]) => Math.max(0, m + s * U.gaussian(rng)));
  return { itemsInView: Math.min(f[0], 12), mediaShare: Math.min(f[1], 1), textShare: Math.min(f[2], 1), itemsSeen: f[3] };
}
function pickType(u) {
  const mix = ARCH[u.arch].mix, tot = mix.reduce((a, b) => a + b, 0);
  let r = rng() * tot;
  for (let i = 0; i < mix.length; i++) { r -= mix[i]; if (r <= 0) return TYPES[i]; }
  return TYPES[TYPES.length - 1];
}
function session(u) {
  const type = pickType(u), site = U.pick ? null : null;
  const sites = PAGES[type].sites, s = sites[Math.floor(rng() * sites.length)];
  let cat = '', pd;
  if (type === 'watch') {
    const edu = rng() < ARCH[u.arch].edu;
    cat = (edu ? EDU : FUN)[Math.floor(rng() * (edu ? EDU.length : FUN.length))];
    pd = edu ? 0.08 : 0.85;
  } else pd = ARCH[u.arch].drift[TYPES.indexOf(type)];
  const drift = rng() < pd;
  const mins = drift ? 4 + -Math.log(1 - rng()) * 8 : 2 + -Math.log(1 - rng()) * 6;
  return { type, site: s, cat, drift, mins, f: sampleFeatures(type), hb: Math.floor(rng() * 6) };
}

// ------------------------------------------------------------------ people
function newUser(i, joinDay) {
  const arch = ARCH_NAMES[i % ARCH_NAMES.length];
  const r = rng();
  return {
    i, arch, joinDay,
    mode: r < 0.75 ? 'share' : r < 0.9 ? 'download' : 'off',
    malicious: false,
    hasWork: rng() < ARCH[arch].work,
    quirk: 0.4 * U.gaussian(rng),           // individual differences in how responsive someone is
    policy: Math.floor(i / ARCH_NAMES.length) % 5 < Math.round(CONTROL * 5) ? 'random' : 'thompson', // a control group, balanced across personality types
    learner: L.newLearner(), bandit: B.newBandit(),
    model: JSON.parse(JSON.stringify(M.SEED)), catalog: JSON.parse(JSON.stringify(N.STARTER_CATALOG)), priors: {},
    day: null
  };
}
const users = [];
for (let i = 0; i < USERS; i++) users.push(newUser(i, 0));
const attackers = Math.round(ATTACK * USERS);
users.filter((u) => u.mode === 'share').slice(0, attackers).forEach((u) => { u.malicious = true; });

// the same rule as the extension: the network's learned leaning for a listed site if there is one, else the day-one one
function ctxOf(u, s) {
  const id = S.idOf(s.site, s.site);
  const prior = id >= 0 && u.priors[id] !== undefined ? u.priors[id] : S.dayOne(s.site, s.site);
  return { site: s.site, hb: s.hb, cat: s.cat, prior, intent: 0 };
}
function scoreFor(u, s, personal) {
  return M.score(s.f, personal ? ctxOf(u, s) : { hb: s.hb }, u.model, personal ? u.learner.personal : null);
}
function exampleOf(u, s) {
  const z = M.standardize(M.inputs(s.f), u.model), c = ctxOf(u, s);
  return { z, site: c.site, hb: c.hb, cat: c.cat, prior: c.prior, intent: 0, global: M.globalLogit(z, u.model) };
}

const RATES = { tpr: 0, tnr: 0, n: 0 };
// balanced accuracy of "is this drift" on fresh visits of this person's own mix
function evaluate(u, personal, n) {
  let tp = 0, fn = 0, tn = 0, fp = 0;
  for (let k = 0; k < n; k++) {
    const s = session(u), p = scoreFor(u, s, personal).p >= 0.5;
    if (s.drift) { if (p) tp++; else fn++; } else { if (p) fp++; else tn++; }
  }
  const tpr = tp + fn ? tp / (tp + fn) : 1, tnr = tn + fp ? tn / (tn + fp) : 1;
  RATES.tpr += tpr; RATES.tnr += tnr; RATES.n++;
  return (tpr + tnr) / 2;
}

// ------------------------------------------------------------------ one day of one person
function liveDay(u, d, out) {
  const dayStart = T0 + d * U.DAY, key = U.dayKey(dayStart + 12 * U.HOUR);
  u.day = { key, sites: {} };
  u.siteState = {}; // how the last nudge on each site went today (fresh / habituated / came back)
  const nudgedSites = new Set();
  let asks = 0;
  const visits = 8 + Math.floor(rng() * 6);
  for (let v = 0; v < visits; v++) {
    const now = dayStart + (8 + (v / visits) * 14) * U.HOUR;
    const s = session(u), sc = scoreFor(u, s, true), flagged = sc.p >= 0.5;
    const medium = s.type === 'watch' || s.type === 'shorts' ? 'video' : 'feed';
    const ss = u.siteState[s.site] || (u.siteState[s.site] = { state: 'fresh', lastKind: '' });
    const ds = u.day.sites[s.site] || (u.day.sites[s.site] = [0, 0]);
    ds[flagged ? 0 : 1] += s.mins * 60;
    out.visits++;
    if (s.drift) out.driftMin += s.mins;
    if (flagged && s.mins >= 5) {
      // A drift visit gets a nudge at 5 minutes and, while the person stays, another every 2.5 minutes (the meter
      // restarts half full), each one in the context the previous one left: a stay makes the site "habituated".
      // A false alarm gets one nudge (then "That's wrong" quiets it).
      for (let at = 5; at <= s.mins; at += 2.5) {
        const state = FLAT ? 'fresh' : ss.state;
        let level = nudgedSites.has(s.site) ? 2 : 1;
        if (state !== 'fresh') level = 2;
        nudgedSites.add(s.site);
        const ctx = { medium, state, id: PO.contextId(medium, ss.state) };
        const cid = FLAT ? 0 : ctx.id;
        const cons = !FLAT && state === 'habituated' ? { excludeKinds: [ss.lastKind], requireAfter: true } : null;
        // control group: every pick is random, and like everyone else only the usual share of picks is reported
        const opts = B.eligible(u.catalog, level, cons);
        const v0 = u.policy === 'thompson' ? B.choose(u.bandit, u.catalog, level, rng, cid, cons) :
          Object.assign({}, opts[Math.floor(rng() * opts.length)], { explore: rng() < B.EXPLORE });
        out.nudges++; out.ctx[ctx.id] = (out.ctx[ctx.id] || 0) + 1;
        // the same kind again right after it was tuned out lands even worse (habituation to that particular card)
        const same = ss.state === 'habituated' && v0.g.kind === ss.lastKind;
        ss.lastKind = v0.g.kind;
        let label, reward, stop = false;
        if (s.drift) {
          const ok = rng() < U.sigmoid(U.logit(trueSuccess(u, v0.g, { medium, state: ss.state })) - (same ? 0.6 : 0));
          ss.state = ok ? 'back' : 'habituated';
          label = ok ? (v0.g.primary === 'back' && u.hasWork ? 'back' : 'close') : rng() < 0.6 ? 'keep' : 'ack';
          reward = ok ? (rng() < 0.15 ? 0.5 : 1) : 0;
          out.driftNudges++; out[u.policy + 'N']++; out[u.policy + 'S'] += reward;
          if (ok) { out.savedMin += Math.max(0, s.mins - at); stop = true; }
        } else {
          out.falseNudges++;
          label = rng() < 0.75 ? 'wrong' : 'ack';
          reward = label === 'wrong' ? null : 0;
          stop = true;
        }
        L.learn(u.learner, exampleOf(u, s), label, now, u.model.version);
        out.labels++;
        B.update(u.bandit, v0.id, cid, reward, v0.g);
        if (reward !== null) B.logEvent(u.bandit, { t: now, id: v0.id, gene: N.geneIndex(v0.g), level, ctx: ctx.id, r: reward, x: !!v0.explore }, now);
        if (stop) break;
      }
    } else if (!flagged && s.drift) {
      out.missedMin += s.mins;
      if (s.mins > 8 && rng() < 0.2) { L.learn(u.learner, exampleOf(u, s), 'drifting', now, u.model.version); out.labels++; }
    }
    // the occasional question when the score is unsure
    if (asks < 3 && sc.p >= L.ASK.lo && sc.p <= L.ASK.hi && s.mins >= 1.5 && rng() < 0.6) {
      asks++; out.asks++;
      const truthful = rng() < 0.95 ? s.drift : !s.drift;
      L.learn(u.learner, exampleOf(u, s), truthful ? 'askNo' : 'askYes', now, u.model.version);
      out.labels++;
    }
  }
}

function report(u, d) {
  const dayStart = T0 + d * U.DAY;
  const sites = u.day.sites;
  let rep;
  if (u.malicious) {
    const dir = [1, 1, -1, 1, 1]; // push the model towards "nothing is a feed"
    const g = ATTACK_STYLE === 'smart' ? dir.map((x) => U.round(x * 2.2 * P.CFG.SIGMA + P.CFG.SIGMA * 0.3 * U.gaussian(rng), 4)) : dir.map((x) => x * 8);
    rep = { schema: P.SCHEMA, client: 'sim', g, s: [[Math.floor(rng() * S.LIST.length), 0]], sv: S.VERSION, e: [], c: [], a: 0 };
  } else {
    rep = P.buildReport({
      gradient: L.meanGradient(u.learner, P.CFG.MIN_EXAMPLES), examples: u.learner.acc.k, siteCount: S.LIST.length, siteVersion: S.VERSION,
      siteCategoryOf: (i) => { const v = sites[S.LIST[i]]; if (!v || v[0] + v[1] < 180) return 0; return v[0] > v[1] ? 2 : 1; },
      events: B.eventsOn(u.bandit, u.day.key), client: 'sim'
    }, rng);
    if (rep.g) L.resetGradient(u.learner, u.model.version);
  }
  // reports arrive one by one through the day and rounds close as they would on the shipped server (every
  // MIN_REPORTS reports, default 10), so model steps happen whenever a batch shows a clear signal
  const t = dayStart + 6 * U.HOUR + Math.floor(rng() * 16 * U.HOUR);
  return { r: SC.addReport(server, rep, t), t };
}

function download(u, bundle) {
  if (u.mode === 'off') return;
  if (!M.validateModel(bundle.model)) u.model = JSON.parse(JSON.stringify(bundle.model));
  const cat = N.validateCatalog(bundle.catalog);
  if (cat) u.catalog = cat;
  u.priors = {};
  for (const [i, off] of bundle.priors.list) u.priors[i] = off;
}

// the best any gene combination could do across everyone (unknown to the system)
function allGenes() {
  const out = [];
  for (const kind of N.GENES.kind) for (const tone of N.GENES.tone) for (const delay of N.GENES.delay) for (const primary of N.GENES.primary)
    for (const after of N.GENES.after) out.push({ kind, tone, delay, primary, after });
  return out;
}
// success of one variant across everyone, over a typical mix of contexts
const MIX = [[{ medium: 'feed', state: 'fresh' }, 0.4], [{ medium: 'feed', state: 'habituated' }, 0.25], [{ medium: 'feed', state: 'back' }, 0.1],
  [{ medium: 'video', state: 'fresh' }, 0.15], [{ medium: 'video', state: 'habituated' }, 0.1]];
const popSuccess = (g, pool) => pool.reduce((a, u) => a + MIX.reduce((b, [c, w]) => b + w * trueSuccess(u, g, c), 0), 0) / pool.length;

// the best a single shared 4-input model could do here, fitted on everyone's TRUE answers (for comparison only)
function oracle(pool) {
  const data = [];
  for (let i = 0; i < 24000; i++) { const u = pool[i % pool.length], s = session(u); data.push({ u, s, z: M.standardize(M.inputs(s.f), M.SEED) }); }
  let w = [0, 0, 0, 0], b = 0;
  for (let it = 0; it < 300; it++) {
    const g = [0, 0, 0, 0]; let gb = 0;
    for (const d of data) { const e = U.sigmoid(b + U.dot(w, d.z)) - (d.s.drift ? 1 : 0); for (let j = 0; j < 4; j++) g[j] += e * d.z[j]; gb += e; }
    for (let j = 0; j < 4; j++) w[j] -= g[j] / data.length; b -= gb / data.length;
  }
  const m = { schema: M.SCHEMA, version: -1, mu: M.SEED.mu, sd: M.SEED.sd, coef: w, intercept: b };
  const acc = pool.filter((u, i) => i % 5 === 0).reduce((a, u) => { const keep = u.model; u.model = m; const r = evaluate(u, false, 60); u.model = keep; return a + r; }, 0) / Math.ceil(pool.length / 5);
  return { acc, canaries: M.canaryFailures(m), coef: w.map((x) => U.round(x, 2)), intercept: U.round(b, 2) };
}

// ------------------------------------------------------------------ run
const best = oracle(users);
const server = SC.newState(T0, Object.assign({ trim: TRIM }, MIN_GRAD ? { minGradients: Number(MIN_GRAD) } : {})); // the shipped server settings (rounds of 10, batches tested for a signal)
const daily = [];
const t0 = Date.now();
for (let d = 0; d < DAYS; d++) {
  if (d === JOIN_DAY && NEW_USERS > 0) {
    const b = SC.bundle(server, T0 + d * U.DAY);
    for (let k = 0; k < NEW_USERS; k++) { const u = newUser(USERS + k, d); download(u, b); users.push(u); }
  }
  const out = { day: d, visits: 0, driftMin: 0, nudges: 0, driftNudges: 0, falseNudges: 0, missedMin: 0, savedMin: 0, labels: 0, asks: 0, thompsonN: 0, thompsonS: 0, randomN: 0, randomS: 0, ctx: {} };
  const cohort0 = users.filter((u) => u.joinDay === 0);
  // detection quality at the start of the day, before today's answers
  const sample = cohort0.filter((u, i) => i % 5 === 0);
  RATES.tpr = RATES.tnr = RATES.n = 0;
  out.accPersonal = sample.reduce((a, u) => a + evaluate(u, true, 30), 0) / sample.length;
  out.tprPersonal = RATES.tpr / RATES.n; out.tnrPersonal = RATES.tnr / RATES.n;
  RATES.tpr = RATES.tnr = RATES.n = 0;
  out.accGlobal = sample.reduce((a, u) => a + evaluate(u, false, 30), 0) / sample.length;
  out.tprGlobal = RATES.tpr / RATES.n; out.tnrGlobal = RATES.tnr / RATES.n;
  if (d === JOIN_DAY && NEW_USERS) {
    const fresh = users.filter((u) => u.joinDay === d);
    out.newcomerDay1 = fresh.reduce((a, u) => a + evaluate(u, true, 30), 0) / fresh.length;
  }
  for (const u of users) liveDay(u, d, out);
  let accepted = 0, sent = 0;
  const arrivals = [];
  for (const u of users) if (u.mode === 'share') { sent++; const a = report(u, d); if (a.r.ok) { accepted++; arrivals.push(a.t); } }
  // (reports were added in user order; the rounds close in arrival order, which only matters for when steps happen)
  let rr = { model: { stepped: false, reason: 'no round closed' } }, steppedToday = false;
  for (const t of arrivals.sort((a, b) => a - b)) if (SC.roundDue(server, t)) { rr = SC.closeRound(server, t, rng); if (rr.model.stepped) steppedToday = true; }
  if (SC.roundDue(server, T0 + (d + 1) * U.DAY)) { rr = SC.closeRound(server, T0 + (d + 1) * U.DAY, rng); if (rr.model.stepped) steppedToday = true; }
  const b = SC.bundle(server, T0 + (d + 1) * U.DAY);
  for (const u of users) download(u, b);
  out.model = server.model.version; out.stepped = steppedToday; out.reason = steppedToday ? '' : rr.model.reason;
  out.catalog = server.catalog.version; out.priors = b.priors.list.length; out.reports = accepted; out.sent = sent;
  out.bestInCatalog = Math.max(...server.catalog.variants.map((v) => popSuccess(v.g, cohort0)));
  out.successThompson = out.thompsonN ? out.thompsonS / out.thompsonN : 0;
  out.successRandom = out.randomN ? out.randomS / out.randomN : 0;
  daily.push(out);
  if (!QUIET && (d % 5 === 0 || d === DAYS - 1)) {
    console.log('day ' + String(d).padStart(2) + ' | detect: global ' + (out.accGlobal * 100).toFixed(1) + '%  personal ' + (out.accPersonal * 100).toFixed(1) +
      '% | model v' + out.model + (out.stepped ? '' : ' (kept: ' + out.reason + ')') + ' | priors ' + out.priors + ' | catalog v' + out.catalog +
      ' | nudge success: bandit ' + (out.successThompson * 100).toFixed(0) + '% vs random ' + (out.successRandom * 100).toFixed(0) + '%' +
      ' | answers/person ' + (out.labels / users.length).toFixed(1));
  }
}

const genes = allGenes(), cohort0 = users.filter((u) => u.joinDay === 0);
const ranked = genes.map((g) => ({ g, s: popSuccess(g, cohort0) })).sort((a, b) => b.s - a.s);
const starterBest = Math.max(...N.STARTER_CATALOG.variants.map((v) => popSuccess(v.g, cohort0)));
const finalBest = server.catalog.variants.map((v) => ({ id: v.id, g: v.g, s: popSuccess(v.g, cohort0), est: SC.variantStats(v) })).sort((a, b) => b.s - a.s);
const last = (k, n = 5) => daily.slice(-n).reduce((a, x) => a + x[k], 0) / n;
const first = (k, n = 3) => daily.slice(0, n).reduce((a, x) => a + x[k], 0) / n;
const summary = {
  config: { world: WORLD, flat: FLAT, users: USERS, days: DAYS, sigma: SIGMA, attack: ATTACK, trim: TRIM, seed: SEED, newUsers: NEW_USERS, joinDay: JOIN_DAY },
  detection: { oracleGlobal: best.acc, oracleCanaryFailures: best.canaries, globalDay0: daily[0].accGlobal, globalEnd: last('accGlobal'), personalEnd: last('accPersonal'),
    newcomerDay1: daily[JOIN_DAY] ? daily[JOIN_DAY].newcomerDay1 : null, originalDay1: daily[0].accPersonal },
  nudges: { banditFirstDays: first('successThompson'), banditEnd: last('successThompson'), randomEnd: last('successRandom'),
    falsePerPersonDayStart: first('falseNudges') / USERS, falsePerPersonDayEnd: last('falseNudges') / users.length,
    missedMinPerPersonDayStart: first('missedMin') / USERS, missedMinPerPersonDayEnd: last('missedMin') / users.length },
  burden: { answersPerPersonDay: last('labels') / users.length, questionsPerPersonDay: last('asks') / users.length },
  evolution: { starterBest, finalCatalogBest: finalBest[0].s, possibleBest: ranked[0].s, finalTop: finalBest.slice(0, 5).map((x) => ({ genes: N.geneKey(x.g), trueSuccess: U.round(x.s, 3), id: x.id })),
    catalogVersion: server.catalog.version, variants: server.catalog.variants.length },
  server: { modelVersion: server.model.version, model: server.model, log: server.log.slice(-6), catalogLog: server.log.filter((l) => /catalog/.test(l.text)).map((l) => l.text) },
  runtimeSec: (Date.now() - t0) / 1000,
  daily
};
if (!QUIET) {
  const pct = (x) => (x * 100).toFixed(1) + '%';
  console.log('\nDetection (balanced accuracy on fresh visits):');
  console.log('  shared global model: day 0 ' + pct(summary.detection.globalDay0) + ' -> last 5 days ' + pct(summary.detection.globalEnd) +
    ' (best any shared 4-input model could do here: ' + pct(best.acc) + (best.canaries.length ? ', and it would break canaries: ' + best.canaries.join(', ') : '') + ')');
  console.log('  with the personal layer: last 5 days ' + pct(summary.detection.personalEnd));
  if (summary.detection.newcomerDay1) console.log('  someone installing on day ' + JOIN_DAY + ', first day: ' + pct(summary.detection.newcomerDay1) + ' (vs ' + pct(summary.detection.originalDay1) + ' for the first users on their first day)');
  console.log('Nudges that worked (person left the feed): bandit ' + pct(summary.nudges.banditFirstDays) + ' in the first days -> ' + pct(summary.nudges.banditEnd) + ' at the end, random variant ' + pct(summary.nudges.randomEnd));
  console.log('False nudges per person-day: ' + summary.nudges.falsePerPersonDayStart.toFixed(2) + ' -> ' + summary.nudges.falsePerPersonDayEnd.toFixed(2) +
    ' | missed drift minutes per person-day: ' + summary.nudges.missedMinPerPersonDayStart.toFixed(1) + ' -> ' + summary.nudges.missedMinPerPersonDayEnd.toFixed(1));
  console.log('Effort: ' + summary.burden.answersPerPersonDay.toFixed(1) + ' answers per person-day, of which ' + summary.burden.questionsPerPersonDay.toFixed(2) + ' were questions.');
  console.log('Evolution: best starter variant ' + pct(starterBest) + ', best in the evolved catalog ' + pct(summary.evolution.finalCatalogBest) + ', best possible ' + pct(summary.evolution.possibleBest) + ' (catalog v' + server.catalog.version + ')');
  console.log('  top now: ' + summary.evolution.finalTop.map((x) => x.genes + ' ' + pct(x.trueSuccess)).join(' | '));
  console.log('Runtime ' + summary.runtimeSec.toFixed(1) + ' s');
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(summary, null, 1));
