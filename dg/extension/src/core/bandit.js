/* 10x Blocker core: picking which nudge to show (factored Thompson sampling, per context).
 *
 * A person gets maybe a few nudges a day, far too few to learn about 16 variants one by one. So the chooser learns
 * about the GENES instead: how well "a breathing pause" works, how well "warm wording" works, how well greying the
 * page works. Every nudge teaches it about five genes at once, and a variant's score is the sum of its genes'
 * sampled effects (Thompson sampling on an additive model).
 *
 * Beliefs are kept per CONTEXT (scroll feed or video, crossed with fresh, habituated, came back; see policy.js),
 * because what works the first time is not what works after a nudge has been tuned out. For each context and gene:
 *   starting belief from the response map (worth 4 nudges), fading as the network's results arrive
 *   + the network's results for that context (capped at GENE_ESS nudges' worth)
 *   + your own results in that context, and half-weight your results in other contexts
 * Success is measured from behaviour (policy.classify), not from which button was tapped. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util, isNode ? require('./nudges.js') : root.DG.Nudges,
    isNode ? require('./policy.js') : root.DG.Policy);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Bandit = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, N, PO) {
  'use strict';

  const ESS_CAP = 10, GENE_ESS = 8, OTHER_CONTEXT_WEIGHT = 0.5;
  // Share of nudges picked uniformly at random. Only these are reported to the server: they are an honest sample of
  // how each variant works for people in general, unskewed by the chooser's own preferences.
  const EXPLORE = 0.15;
  const GENE_KEYS = Object.keys(N.GENES);
  const levelGroup = (level) => (level >= 2 ? 2 : 1);

  function newBandit() { return { arms: {}, genes: {}, events: [] }; }

  // the network's belief per gene value in one context, pooled from its estimates for every variant that carries it
  function networkPriors(catalog, ctx) {
    const acc = {};
    for (const v of catalog.variants) {
      const ab = v.c && v.c[ctx] ? v.c[ctx] : null;
      if (!ab) continue;
      for (const k of GENE_KEYS) {
        const key = k + ':' + v.g[k], o = acc[key] || (acc[key] = [0, 0]);
        o[0] += Math.max(0, ab[0] - 1); o[1] += Math.max(0, ab[1] - 1);
      }
    }
    return acc;
  }

  function arm(B, id, ctx) {
    const k = id + '|' + ctx;
    return B.arms[k] || (B.arms[k] = { s: 0, f: 0, n: 0 });
  }

  // constraints: { excludeKinds, requireAfter, excludePrimary }. The big-button exclusion is never relaxed (a break
  // that is not allowed must not be offered); the others are, in order, if nothing would be left.
  function eligible(catalog, level, cons) {
    const kinds = N.KINDS_FOR_LEVEL[Math.min(3, Math.max(1, level))];
    let base = catalog.variants.filter((v) => v && v.g && kinds.indexOf(v.g.kind) >= 0);
    if (!cons) return base;
    const xp = cons.excludePrimary || [];
    if (xp.length) { const kept = base.filter((v) => xp.indexOf(v.g.primary) < 0); if (kept.length) base = kept; }
    const ex = cons.excludeKinds || [];
    let opts = base.filter((v) => ex.indexOf(v.g.kind) < 0 && (!cons.requireAfter || v.g.after !== 'none'));
    if (!opts.length) opts = base.filter((v) => ex.indexOf(v.g.kind) < 0);
    if (!opts.length) opts = base;
    return opts;
  }

  // the belief a draw for (context, gene value) is made from
  function belief(B, catalog, ctx, key, pri) {
    const map = PO.beliefs(ctx)[key] || [1, 1];
    const net = pri[key] || [0, 0];
    const nNet = Math.min(GENE_ESS, net[0] + net[1]), mNet = (net[0] + 1) / (net[0] + net[1] + 2);
    const fade = 1 / (1 + (net[0] + net[1]) / GENE_ESS);
    const G = B.genes || {};
    const own = G[ctx + '|' + key] || { s: 0, f: 0 }, all = G['*|' + key] || { s: 0, f: 0 };
    const os = all.s - own.s, of = all.f - own.f;
    return [1 + map[0] * fade + nNet * mNet + own.s + OTHER_CONTEXT_WEIGHT * os,
      1 + map[1] * fade + nNet * (1 - mNet) + own.f + OTHER_CONTEXT_WEIGHT * of];
  }

  // returns the variant; variant.explore is true when it was a random pick
  function choose(B, catalog, level, rng, ctx, cons) {
    ctx = ctx || 0;
    const opts = eligible(catalog, level, cons);
    if (!opts.length) return null;
    if (rng() < EXPLORE) return Object.assign({}, opts[Math.floor(rng() * opts.length)], { explore: true });
    const pri = networkPriors(catalog, ctx), draws = {};
    const draw = (key) => {
      if (draws[key] === undefined) { const [a, b] = belief(B, catalog, ctx, key, pri); draws[key] = U.logit(U.beta(a, b, rng)); }
      return draws[key];
    };
    let best = null, bestScore = -Infinity;
    for (const v of opts) {
      let sc = 0;
      for (const k of GENE_KEYS) sc += draw(k + ':' + v.g[k]);
      if (!Number.isFinite(sc)) sc = -1e9; // never let a bad number stop nudges
      if (sc > bestScore) { bestScore = sc; best = v; }
    }
    return Object.assign({}, best || opts[0], { explore: false });
  }

  // g: the variant's genes (needed to learn about them)
  function update(B, id, ctx, reward, g) {
    if (reward === null || reward === undefined) return;
    ctx = ctx || 0;
    const r = arm(B, id, ctx);
    r.s += reward; r.f += 1 - reward; r.n += 1;
    if (g) {
      const G = B.genes || (B.genes = {});
      for (const k of GENE_KEYS) {
        for (const pre of [ctx + '|', '*|']) {
          const key = pre + k + ':' + g[k], o = G[key] || (G[key] = { s: 0, f: 0 });
          o.s += reward; o.f += 1 - reward;
        }
      }
    }
  }

  function logEvent(B, e, now) {
    B.events.push(e);
    const since = now - 8 * U.DAY;
    B.events = B.events.filter((x) => x.t > since);
  }
  // what goes into the daily report: only the randomly picked nudges (see EXPLORE)
  function eventsOn(B, day) { return B.events.filter((e) => e.x && U.dayKey(e.t) === day && e.r !== null && e.r !== undefined); }

  // For the Settings page: which variants have worked for you so far (all contexts).
  function ranking(B, catalog) {
    return catalog.variants.map((v) => {
      let s = 0, n = 0;
      for (const key of Object.keys(B.arms)) if (key.split('|')[0] === String(v.id)) { s += B.arms[key].s; n += B.arms[key].n; }
      const a0 = Math.max(1, Math.min(v.a || 1, ESS_CAP)), b0 = Math.max(1, Math.min(v.b || 1, ESS_CAP));
      return { id: v.id, g: v.g, shown: n, mean: U.round((a0 + s) / (a0 + b0 + n), 3) };
    }).sort((x, y) => y.mean - x.mean);
  }

  // For the Settings page and the map: what it has learned about each gene, per context.
  function geneSummary(B, ctx) {
    const G = B.genes || {}, pre = (ctx === undefined ? '*' : ctx) + '|';
    return Object.keys(G).filter((k) => k.startsWith(pre)).map((k) => ({ gene: k.slice(pre.length), n: U.round(G[k].s + G[k].f, 1), rate: U.round((G[k].s + 1) / (G[k].s + G[k].f + 2), 3) }))
      .sort((a, b) => b.rate - a.rate);
  }

  return { ESS_CAP, GENE_ESS, EXPLORE, GENE_KEYS, levelGroup, newBandit, networkPriors, belief, eligible, choose, update, logEvent, eventsOn, ranking, geneSummary };
});
