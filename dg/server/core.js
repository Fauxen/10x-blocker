/* 10x Blocker learning server: the aggregation logic (pure, no I/O, so the simulator and tests use the same code).
 *
 * Reports arrive one per device per day. Nothing in a report identifies a device, and the server stores no IPs.
 * Reports are pooled into rounds. When a round closes:
 *  - Model: the noised gradients are pooled into batches and combined with a coordinate-wise trimmed mean (robust to
 *    a minority of bad or malicious reports). A step is taken only when the batch shows a real signal: the noise each
 *    report carries is known exactly, so the mean is tested against pure noise (chi-square, 5 degrees of freedom).
 *    Without that test, a model updated every few reports random-walks on the noise. A batch with no clear signal is
 *    doubled and tested again, up to MAX_BATCH, then dropped. The step is length-limited, and the new model is
 *    published only if it still gets every canary page right. Otherwise the step is thrown away.
 *  - Site priors: the randomised site answers are de-biased into per-site drift rates. A prior is published only
 *    for sites with enough (estimated) visits, shrunk, and capped, so it can nudge but never decide.
 *  - Nudges: the randomised success bits are de-biased into a success estimate per variant, per level and per
 *    context (scroll feed or video, crossed with fresh, habituated, came back). Devices start each context from these.
 *    Every few rounds the catalog evolves: clear losers retire, and new variants are bred from the winners by changing
 *    one gene. Genes come from the fixed lists inside the extension, so the server cannot invent wording. */
'use strict';
const path = require('path');
const core = (f) => require(path.join(__dirname, '..', 'extension', 'src', 'core', f));
const U = core('util.js'), M = core('model.js'), P = core('privacy.js'), N = core('nudges.js'), S = core('sites.js');

const DEFAULTS = {
  minReports: 10,      // a round closes once this many reports arrived...
  maxRoundHours: 168,  // ...or after 7 days, if at least one report arrived
  minGradients: 20,    // a model step is first considered at this many gradients (they carry over until then). It was 100;
                       // lowered 10 Nov 2026 so small groups get checked (5 people a few days), since the signal test
                       // below, not this wait, is what keeps noise and attackers out (same results at 1,000 people in sim)
  maxBatch: 6400,      // batches with no clear signal double up to this size, then are dropped
  signalChi2: 25.74,   // chi-square (5 df) a batch must exceed: p = 0.0001 per test, at most 7 tests per batch
  trim: 0.2,           // trimmed mean: drop this share of the highest and of the lowest values per coordinate
  lr: 0.5,             // server learning rate
  maxStep: 0.4,        // max L2 length of one model step
  decay: 0.97,         // older site and nudge evidence fades per full round (scaled on partial rounds), so the server tracks change
  siteMinVisits: 30,   // estimated visits needed before a site prior is published
  priorShrink: 0.5,
  priorMax: 0.8,
  evolveEvery: 3,      // rounds between catalog evolution steps
  minExposure: 25,     // effective (de-noised) nudges a variant needs before it can be retired
  minParentShowings: 30, // decayed showings a variant needs before it can breed children (prevents breeding on noise)
  retireBelow: 0.05,   // retire if the chance of being within `margin` of the best is below this
  margin: 0.03,
  maxVariants: 20,     // the catalog starts with 16
  minVariants: 10
};

function newState(now, config) {
  const m = JSON.parse(JSON.stringify(M.SEED));
  return {
    config: Object.assign({}, DEFAULTS, config || {}),
    model: { schema: m.schema, version: 0, mu: m.mu, sd: m.sd, coef: m.coef, intercept: m.intercept, updatedAt: now },
    history: [],
    round: newRound(now, 0),
    carry: [],
    nextCheck: 0,
    sites: S.LIST.map(() => [0, 0, 0]),
    catalog: { version: 0, variants: N.STARTER_CATALOG.variants.map((v) => newVariant(v.id, v.g, 0)) },
    graveyard: [],
    nextId: N.STARTER_CATALOG.variants.length + 1,
    rounds: 0,
    totals: { reports: 0, rejected: 0 },
    lastRound: null,
    log: []
  };
}
// Results are kept per nudge level (1 = corner card, 2 = dimmed page). Different people reach level 2 (the heavier
// scrollers), and some kinds of nudge only exist at level 2, so comparing across levels would be comparing groups.
const NCTX = P.CONTEXTS;
function newVariant(id, g, born) { return { id, g: Object.assign({}, g), n1: 0, o1: 0, n2: 0, o2: 0, c: Array.from({ length: NCTX }, () => [0, 0]), born }; }
function newRound(now, modelVersion) { return { opened: now, model: modelVersion, grads: [], reports: 0, siteObs: S.LIST.map(() => [0, 0, 0]), ev: {} }; }

function note(st, now, text) { st.log.push({ t: now, text }); if (st.log.length > 200) st.log.splice(0, st.log.length - 200); }

// The plain daily counts: where nudges land, and which were called wrong. Kept per day for 120 days, for the inbox only.
function addUsage(st, r, now) {
  const key = new Date(now).toISOString().slice(0, 10), all = st.usage || (st.usage = {}), d = all[key] || (all[key] = { reports: 0, ages: {}, rows: {} });
  d.reports++; d.ages[r.a] = (d.ages[r.a] || 0) + 1;
  for (const [pk, sk, shown, left, wrong] of r.c) { const x = d.rows[pk + ':' + sk] || (d.rows[pk + ':' + sk] = [0, 0, 0]); x[0] += shown; x[1] += left; x[2] += wrong; }
  const days = Object.keys(all).sort();
  while (days.length > 120) delete all[days.shift()];
}
function usageSummary(st, n) {
  const all = st.usage || {}, days = Object.keys(all).sort().slice(-(n || 30)), rows = {}, ages = {};
  let reports = 0;
  for (const k of days) { const d = all[k]; reports += d.reports; for (const a in d.ages) ages[a] = (ages[a] || 0) + d.ages[a]; for (const key in d.rows) { const x = rows[key] || (rows[key] = [0, 0, 0]); d.rows[key].forEach((v, i) => { x[i] += v; }); } }
  const list = Object.entries(rows).map(([key, v]) => { const [pk, sk] = key.split(':').map(Number); return { page: P.PAGE_KINDS[pk], site: P.SITE_KINDS[sk], shown: v[0], left: v[1], wrong: v[2] }; }).sort((a, b) => b.wrong - a.wrong || b.shown - a.shown);
  return { days: days.length, reports, ages, perDay: days.map((k) => [k, all[k].reports]), rows: list };
}

function addReport(st, r, now) {
  const err = P.validateReport(r, { siteCount: S.LIST.length, maxVariant: 1e6 });
  if (err) { st.totals.rejected++; return { ok: false, error: err }; }
  if (r.sv !== S.VERSION) { st.totals.rejected++; return { ok: false, error: 'site list version' }; }
  const R = st.round;
  if (r.g) R.grads.push(r.g);
  for (const [si, ans] of r.s) R.siteObs[si][ans]++;
  addUsage(st, r, now);
  // nudges are reported by their genes, never by a number the server handed out
  const byGene = new Map(st.catalog.variants.map((v) => [N.geneIndex(v.g), v.id]));
  for (const [gene, lg, ctx, bit] of r.e) {
    const id = byGene.get(gene);
    if (id === undefined) continue;
    const o = R.ev[id] || (R.ev[id] = { n1: 0, o1: 0, n2: 0, o2: 0, c: Array.from({ length: NCTX }, () => [0, 0]) });
    o['n' + lg]++; o['o' + lg] += bit;
    o.c[ctx][0]++; o.c[ctx][1] += bit;
  }
  R.reports++; st.totals.reports++;
  return { ok: true };
}

function trimmedMean(vectors, trim) {
  const n = vectors.length, d = vectors[0].length, out = [];
  for (let j = 0; j < d; j++) {
    const col = vectors.map((v) => v[j]).sort((a, b) => a - b);
    if (n <= 4) { out.push(n % 2 ? col[(n - 1) / 2] : (col[n / 2 - 1] + col[n / 2]) / 2); continue; } // median
    const k = Math.floor(n * trim), kept = col.slice(k, n - k);
    out.push(kept.reduce((a, b) => a + b, 0) / kept.length);
  }
  return out;
}

// Standard error of one coordinate of the trimmed mean of n pure-noise reports. Each report's noise has SD
// SIGMA * CLIP; a 20%-trimmed mean of normal values has about 1.146 times the variance of a plain mean.
const TRIM_VAR = 1.146;
function noiseSE(n) { return P.CFG.SIGMA * P.CFG.CLIP * Math.sqrt(TRIM_VAR / n); }

function stepModel(st, now) {
  const c = st.config, grads = st.carry.concat(st.round.grads), n = grads.length;
  // a changed wait (in the code or MIN_GRADIENTS) starts over from the new one: a saved state would otherwise keep
  // waiting for the old number
  if (!st.nextCheck || st.checkBase !== c.minGradients) { st.nextCheck = c.minGradients; st.checkBase = c.minGradients; }
  if (n < st.nextCheck) { st.carry = grads; return { stepped: false, reason: 'waiting for more updates', n }; }
  const g = trimmedMean(grads, c.trim);
  const se = noiseSE(n), chi = g.reduce((a, x) => a + (x / se) * (x / se), 0);
  if (chi < c.signalChi2) {
    if (st.nextCheck * 2 <= c.maxBatch) { st.nextCheck *= 2; st.carry = grads; }
    else { st.nextCheck = c.minGradients; st.carry = []; }
    return { stepped: false, reason: 'no clear signal yet', n, chi2: U.round(chi, 1) };
  }
  st.carry = []; st.nextCheck = c.minGradients;
  let step = g.map((x) => -c.lr * x);
  step = P.clipL2(step, c.maxStep);
  const m = st.model;
  const cand = { schema: m.schema, version: m.version + 1, mu: m.mu, sd: m.sd,
    coef: m.coef.map((w, i) => U.round(U.clamp(w + step[i], -M.BOUNDS.coef, M.BOUNDS.coef), 5)),
    intercept: U.round(U.clamp(m.intercept + step[4], -M.BOUNDS.intercept, M.BOUNDS.intercept), 5), updatedAt: now };
  const bad = M.validateModel(cand);
  if (bad) { note(st, now, 'model step rejected (' + bad + ')'); return { stepped: false, reason: bad, n }; }
  st.history.push({ version: m.version, coef: m.coef, intercept: m.intercept, until: now });
  if (st.history.length > 50) st.history.shift();
  st.model = cand;
  return { stepped: true, n, chi2: U.round(chi, 1), step: step.map((x) => U.round(x, 4)) };
}

// Randomised bits carry less information than true ones: an n-report estimate is only as precise as
// n * (2p - 1)^2 true answers (p = chance a bit is reported truthfully). The published Beta uses that.
// lg: 1 or 2 for one level, anything else for both together
function variantStats(v, lg) {
  const n = lg === 1 ? v.n1 : lg === 2 ? v.n2 : v.n1 + v.n2, ones = lg === 1 ? v.o1 : lg === 2 ? v.o2 : v.o1 + v.o2;
  const p = Math.exp(P.CFG.EPS_EVENT) / (1 + Math.exp(P.CFG.EPS_EVENT));
  const nEff = n * (2 * p - 1) * (2 * p - 1);
  const rate = n > 0 ? P.rrBitEstimate(ones, n, P.CFG.EPS_EVENT) / n : 0.5;
  return { a: U.round(1 + rate * nEff, 3), b: U.round(1 + (1 - rate) * nEff, 3), nEff: U.round(nEff, 2) };
}

// the same, for one context: [a, b] for the device's starting belief in that context
function contextStats(v, ctx) {
  const row = v.c && v.c[ctx] ? v.c[ctx] : [0, 0], n = row[0], ones = row[1];
  const p = Math.exp(P.CFG.EPS_EVENT) / (1 + Math.exp(P.CFG.EPS_EVENT));
  const nEff = n * (2 * p - 1) * (2 * p - 1);
  const rate = n > 0 ? P.rrBitEstimate(ones, n, P.CFG.EPS_EVENT) / n : 0.5;
  return [U.round(1 + rate * nEff, 3), U.round(1 + (1 - rate) * nEff, 3)];
}

function evolve(st, now, rng) {
  const c = st.config, vs = st.catalog.variants;
  const levelsOf = (v) => [1, 2].filter((lg) => N.KINDS_FOR_LEVEL[lg].indexOf(v.g.kind) >= 0);
  // parents are drawn in proportion to their chance of being the best (both levels pooled)
  const post = vs.map((v) => Object.assign({ v }, variantStats(v)));
  const wins = new Array(vs.length).fill(0), draws = 2000;
  for (let i = 0; i < draws; i++) {
    let bi = 0, bd = -1;
    post.forEach((p, j) => { const d = U.beta(p.a, p.b, rng); if (d > bd) { bd = d; bi = j; } });
    wins[bi]++;
  }
  // Retirement: within each level, compare draw against draw with that level's leader (so the leader's own
  // uncertainty counts and a lucky leader does not condemn everyone else). A variant goes only if it is clearly worse
  // at every level where it was tested enough. The two leaders of each level are never retired.
  const verdict = {}, protectedIds = new Set();
  for (const lg of [1, 2]) {
    const here = vs.filter((v) => levelsOf(v).indexOf(lg) >= 0).map((v) => Object.assign({ v }, variantStats(v, lg)));
    if (!here.length) continue;
    here.sort((x, y) => y.a / (y.a + y.b) - x.a / (x.a + x.b));
    here.slice(0, 2).forEach((p) => protectedIds.add(p.v.id));
    const L = here[0];
    for (const p of here) {
      if (p.nEff < c.minExposure) { verdict[p.v.id] = Object.assign(verdict[p.v.id] || {}, { [lg]: 'untested' }); continue; }
      let k = 0;
      for (let i = 0; i < 1000; i++) if (U.beta(p.a, p.b, rng) >= U.beta(L.a, L.b, rng) - c.margin) k++;
      verdict[p.v.id] = Object.assign(verdict[p.v.id] || {}, { [lg]: k / 1000 < c.retireBelow ? 'worse' : 'fine' });
    }
  }
  const changes = [];
  const kindCount = (k) => st.catalog.variants.filter((v) => v.g.kind === k).length;
  for (const v of vs.slice()) {
    if (st.catalog.variants.length <= c.minVariants) break;
    const vd = verdict[v.id] || {}, levels = Object.keys(vd);
    const clearlyWorse = levels.some((lg) => vd[lg] === 'worse') && levels.every((lg) => vd[lg] !== 'fine');
    if (clearlyWorse && !protectedIds.has(v.id) && kindCount(v.g.kind) > 1) {
      st.catalog.variants = st.catalog.variants.filter((x) => x.id !== v.id);
      st.graveyard.push(N.geneKey(v.g));
      changes.push('retired #' + v.id + ' ' + N.geneKey(v.g));
    }
  }
  // breed: one gene of a good parent mutates to another allowed value, only once parents have enough showings
  const minParent = c.minParentShowings === undefined ? 30 : c.minParentShowings;
  const testedIdx = post.map((p, j) => ((p.v.n1 + p.v.n2) >= minParent ? j : -1)).filter((j) => j >= 0);
  const testedWins = testedIdx.reduce((a, j) => a + wins[j], 0);
  const alive = new Set(st.catalog.variants.map((v) => N.geneKey(v.g)));
  let tries = 0;
  while (testedIdx.length && st.catalog.variants.length < c.maxVariants && tries++ < 200) {
    let parent = post[testedIdx[Math.floor(rng() * testedIdx.length)]].v;
    if (testedWins > 0) {
      const r = rng() * testedWins;
      let acc = 0;
      for (const j of testedIdx) { acc += wins[j]; if (r < acc) { parent = post[j].v; break; } }
    }
    const genes = Object.keys(N.GENES), gk = genes[Math.floor(rng() * genes.length)];
    const choices = N.GENES[gk].filter((x) => x !== parent.g[gk]);
    const child = Object.assign({}, parent.g, { [gk]: choices[Math.floor(rng() * choices.length)] });
    const key = N.geneKey(child);
    if (alive.has(key) || st.graveyard.indexOf(key) >= 0) continue;
    const id = st.nextId++;
    st.catalog.variants.push(newVariant(id, child, st.rounds));
    alive.add(key);
    changes.push('bred #' + id + ' ' + key + ' from #' + parent.id);
  }
  if (changes.length) { st.catalog.version++; note(st, now, 'catalog v' + st.catalog.version + ': ' + changes.join('; ')); }
  return changes;
}

function roundDue(st, now) {
  const R = st.round, c = st.config;
  return R.reports >= c.minReports || (R.reports >= 1 && now - R.opened >= c.maxRoundHours * U.HOUR);
}

function closeRound(st, now, rng) {
  rng = rng || U.cryptoRandom;
  const c = st.config, R = st.round;
  const model = stepModel(st, now);
  const roundDecay = Math.pow(c.decay, Math.min(1, R.reports / Math.max(1, c.minReports)));
  st.sites = st.sites.map((row, i) => row.map((v, j) => v * roundDecay + R.siteObs[i][j]));
  for (const v of st.catalog.variants) {
    for (const k of ['n1', 'o1', 'n2', 'o2']) v[k] = v[k] * roundDecay + ((R.ev[v.id] && R.ev[v.id][k]) || 0);
    if (!v.c) v.c = Array.from({ length: NCTX }, () => [0, 0]);
    for (let j = 0; j < NCTX; j++) for (let q = 0; q < 2; q++) v.c[j][q] = v.c[j][q] * roundDecay + ((R.ev[v.id] && R.ev[v.id].c[j][q]) || 0);
  }
  st.rounds++;
  const evolved = st.rounds % c.evolveEvery === 0 ? evolve(st, now, rng) : [];
  st.lastRound = { closed: now, reports: R.reports, gradients: R.grads.length, model, evolved: evolved.length };
  st.round = newRound(now, st.model.version);
  return st.lastRound;
}

function sitePriors(st) {
  const c = st.config, out = [];
  st.sites.forEach((row, i) => {
    const est = P.kRREstimate(row, P.CFG.EPS_SITE);
    const visits = est[1] + est[2];
    if (visits < c.siteMinVisits) return;
    const rate = (est[2] + 1) / (visits + 2);
    const off = U.round(U.clamp(c.priorShrink * U.logit(rate), -c.priorMax, c.priorMax), 3);
    if (Math.abs(off) >= 0.05) out.push([i, off]);
  });
  return out;
}

// What every device downloads.
function bundle(st, now) {
  const m = st.model;
  return {
    schema: 2,
    model: { schema: m.schema, version: m.version, mu: m.mu, sd: m.sd, coef: m.coef, intercept: m.intercept },
    priors: { sv: S.VERSION, list: sitePriors(st) },
    catalog: { version: st.catalog.version, variants: st.catalog.variants.map((v) => {
      const x = variantStats(v);
      return { id: v.id, g: v.g, a: x.a, b: x.b, c: Array.from({ length: NCTX }, (_, j) => contextStats(v, j)) };
    }) },
    stats: { rounds: st.rounds, reports: st.totals.reports, lastRound: st.lastRound ? { reports: st.lastRound.reports, gradients: st.lastRound.gradients } : null, at: now }
  };
}

module.exports = { DEFAULTS, newState, addReport, usageSummary, trimmedMean, stepModel, evolve, roundDue, closeRound, sitePriors, bundle, variantStats, contextStats };
