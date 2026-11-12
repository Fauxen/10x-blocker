/* 10x Blocker core: everything that may leave the device, and how it is protected.
 *
 * At most one report a day is built, with its noise drawn
 * once: if sending fails it is retried byte for byte, never rebuilt, so retries reveal nothing new. A report has no
 * account, no device id, no URLs, no site names, no page content and no times, and it carries no number the server
 * chose (no model, catalog or variant numbers it could make unique per person). It has four parts:
 *
 *  1. Model update (federated learning). The average gradient of your answers since the last report, for the
 *     4 global weights and the bias. It is clipped to length CLIP and Gaussian noise with standard deviation
 *     SIGMA * CLIP is added to every number before it leaves (local differential privacy, Gaussian mechanism).
 *     It is left out (null) if you gave fewer than MIN_EXAMPLES answers since the last report.
 *  2. Site facts (randomised response). A few sites are picked uniformly at random from the public list in sites.js,
 *     whether or not you visited them, and each true answer (not visited / visited mostly on purpose / visited mostly
 *     drifting) is replaced by a random one with a fixed probability. Any single report is deniable; only the
 *     average over many people means anything.
 *  3. Nudge results. For up to MAX_EVENTS of the nudges that were picked at random that day: which nudge was shown
 *     (by its genes, an index from the fixed lists in nudges.js), at which level, in which of 6 coarse contexts
 *     (scroll feed or video, crossed with fresh, habituated, came back), and whether it worked. Only the "worked" bit
 *     is randomised. The nudge, level and context of each, how many there are, and whether part 1 is present are
 *     sent as they are: coarse, but not covered by an epsilon.
 *  4. Plain counts, so false alarms can be seen at all: for yesterday, how many nudges were shown, how many ended in
 *     leaving and how many were called wrong, by rough kind of page and rough kind of site (never which site), and
 *     roughly how long it has been installed. Small numbers, capped, not randomised.
 *
 * The epsilon numbers below are the formal privacy budgets of the randomised parts (smaller = more private).
 * They are per daily report; reports on different days add up. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Privacy = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  const SCHEMA = 4;
  const GENE_COUNT = 405; // 5 kinds x 3 tones x 3 delays x 3 big buttons x 3 after-effects (nudges.js)
  const CONTEXTS = 6;
  const PAGE_KINDS = ['cards', 'video', 'pictures', 'text', 'other'], SITE_KINDS = ['feed', 'work', 'other'], AGES = [0, 1, 7, 30];
  const CFG = {
    CLIP: 1.0,          // max L2 length of the model update before noise
    SIGMA: 0.5,         // noise standard deviation, as a multiple of CLIP. It was 2, which needed about 1,000 people before the
                        // shared model improved; at 0.5 about 100 do. The 5 numbers it protects name no site.
    DELTA: 1e-5,
    EPS_SITE: Math.log(6),
    EPS_EVENT: Math.log(3),
    MAX_EVENTS: 4,
    SITES_PER_REPORT: 5,
    MAX_COUNT: 50,      // the plain counts are capped, so an unusual day doesn't stand out
    MIN_EXAMPLES: 5,    // fewer answers than this since the last report: no model update is sent at all
    SITE_CATEGORIES: 3  // 0 not visited, 1 mostly on purpose, 2 mostly drifting
  };

  function clipL2(v, c) { const n = U.norm(v); return n > c ? v.map((x) => (x * c) / n) : v.slice(); }
  function addNoise(v, sd, rng) { return v.map((x) => x + sd * U.gaussian(rng)); }
  // Gaussian mechanism for local DP: any two possible clipped updates differ by at most 2*CLIP, and the noise has
  // standard deviation sigma*CLIP. The epsilon is the exact one for that mechanism at the given delta (Balle & Wang
  // 2018, "analytic Gaussian mechanism"): the classic sqrt(2 ln(1.25/delta)) formula only holds for epsilon below 1.
  function erfc(x) { // Numerical Recipes erfcc: fractional error below 1.2e-7 everywhere, tails included
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
      t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  const Phi = (x) => 0.5 * erfc(-x / Math.SQRT2);
  function gaussianEpsilon(sigma, delta) {
    const mu = 2 / sigma; // sensitivity over noise
    const d = (e) => Phi(mu / 2 - e / mu) - Math.exp(e) * Phi(-mu / 2 - e / mu);
    let lo = 0, hi = 50;
    for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (d(m) > delta) lo = m; else hi = m; }
    return hi;
  }

  function rrBit(bit, eps, rng) { const p = Math.exp(eps) / (1 + Math.exp(eps)); return rng() < p ? bit : 1 - bit; }
  function kRR(v, k, eps, rng) {
    const p = Math.exp(eps) / (Math.exp(eps) + k - 1);
    if (rng() < p) return v;
    const o = Math.floor(rng() * (k - 1));
    return o >= v ? o + 1 : o;
  }
  // Unbiased server-side estimates of the true counts behind randomised answers.
  function rrBitEstimate(ones, n, eps) {
    if (n <= 0) return 0;
    const p = Math.exp(eps) / (1 + Math.exp(eps));
    return U.clamp((ones - n * (1 - p)) / (2 * p - 1), 0, n);
  }
  function kRREstimate(counts, eps) {
    const k = counts.length, n = counts.reduce((a, b) => a + b, 0);
    const p = Math.exp(eps) / (Math.exp(eps) + k - 1), q = 1 / (Math.exp(eps) + k - 1);
    return counts.map((c) => U.clamp((c - n * q) / (p - q), 0, n));
  }

  // The rough kind of page a nudge was on, from its shape, and the rough kind of site, from its day-one leaning.
  function pageKind(f, video) {
    f = f || {};
    if (video) return 1;
    if ((f.itemsInView || 0) >= 1.5 && (f.mediaShare || 0) >= 0.3) return 0;
    if ((f.mediaShare || 0) >= 0.5) return 2;
    if ((f.textShare || 0) >= 0.3) return 3;
    return 4;
  }
  function siteKind(lean) { return lean >= 0.2 ? 0 : lean <= -0.2 ? 1 : 2; }
  function validRow(c) {
    return Array.isArray(c) && c.length === 5 && c.every(Number.isInteger) && c[0] >= 0 && c[0] < PAGE_KINDS.length && c[1] >= 0 && c[1] < SITE_KINDS.length &&
      c.slice(2).every((n) => n >= 0 && n <= CFG.MAX_COUNT);
  }

  function countBucket(k) { return k < 5 ? 0 : k < 10 ? 1 : k < 20 ? 2 : k < 50 ? 3 : 4; }

  // input: { gradient (mean, or null), examples, siteCategoryOf(index) -> 0|1|2, siteCount, siteVersion,
  //          events: [{gene (index from nudges.js), level, ctx, r}], client,
  //          usage: [[pageKind, siteKind, shown, left, wrong]], age: 0|1|7|30 }
  // Called once per report: all noise is drawn here, and the result is what gets sent, every try.
  function buildReport(input, rng) {
    rng = rng || U.cryptoRandom;
    let g = null;
    if (input.gradient && input.examples >= CFG.MIN_EXAMPLES) {
      g = addNoise(clipL2(input.gradient, CFG.CLIP), CFG.SIGMA * CFG.CLIP, rng).map((x) => U.round(x, 4));
    }
    const picks = new Set(), want = Math.min(CFG.SITES_PER_REPORT, input.siteCount);
    while (picks.size < want) picks.add(Math.floor(rng() * input.siteCount));
    const s = [...picks].map((i) => [i, kRR(input.siteCategoryOf(i), CFG.SITE_CATEGORIES, CFG.EPS_SITE, rng)]);
    const c = (input.usage || []).map((r) => r.slice(0, 2).concat(r.slice(2).map((n) => Math.min(CFG.MAX_COUNT, n)))).filter(validRow);
    const ev = (input.events || []).filter((e) => Number.isInteger(e.gene) && e.gene >= 0 && e.gene < GENE_COUNT).slice(-CFG.MAX_EVENTS)
      .map((e) => [e.gene, e.level >= 2 ? 2 : 1, U.clamp(e.ctx | 0, 0, CONTEXTS - 1), rrBit(e.r >= 0.75 ? 1 : 0, CFG.EPS_EVENT, rng)]);
    return { schema: SCHEMA, client: String(input.client || '').slice(0, 16), g, s, sv: input.siteVersion | 0, e: ev, c, a: AGES.indexOf(input.age) >= 0 ? input.age : 0 };
  }

  // Strict check used by the server (and by the extension before sending, as a self-check).
  function validateReport(r, limits) {
    limits = limits || { siteCount: 1000 };
    if (!r || typeof r !== 'object' || r.schema !== SCHEMA) return 'schema';
    const keys = Object.keys(r).sort().join(',');
    if (keys !== 'a,c,client,e,g,s,schema,sv') return 'unexpected fields';
    if (typeof r.client !== 'string' || r.client.length > 16 || !/^[\w.-]*$/.test(r.client)) return 'client';
    if (!Number.isInteger(r.sv)) return 'versions';
    if (r.g !== null) {
      if (!Array.isArray(r.g) || r.g.length !== 5 || !r.g.every(U.finite)) return 'gradient';
      const bound = CFG.CLIP + 8 * CFG.SIGMA * CFG.CLIP; // anything bigger cannot come from clip + noise
      if (r.g.some((x) => Math.abs(x) > bound)) return 'gradient out of range';
      // an honest update is (length <= CLIP) + Gaussian noise; its length exceeds CLIP + 5.56 * SIGMA * CLIP with
      // probability below 1 in 100,000 (chi distribution with 5 degrees of freedom), so longer ones are refused
      if (U.norm(r.g) > CFG.CLIP + 5.56 * CFG.SIGMA * CFG.CLIP) return 'gradient too long';
    }
    if (!Array.isArray(r.s) || !r.s.length || r.s.length > CFG.SITES_PER_REPORT) return 'site';
    for (const x of r.s) if (!Array.isArray(x) || x.length !== 2 || !Number.isInteger(x[0]) || x[0] < 0 || x[0] >= limits.siteCount ||
      !Number.isInteger(x[1]) || x[1] < 0 || x[1] >= CFG.SITE_CATEGORIES) return 'site';
    if (AGES.indexOf(r.a) < 0) return 'age';
    if (!Array.isArray(r.c) || r.c.length > PAGE_KINDS.length * SITE_KINDS.length || !r.c.every(validRow)) return 'counts';
    if (!Array.isArray(r.e) || r.e.length > CFG.MAX_EVENTS) return 'events';
    for (const e of r.e) {
      if (!Array.isArray(e) || e.length !== 4 || !Number.isInteger(e[0]) || e[0] < 0 || e[0] >= GENE_COUNT ||
        (e[1] !== 1 && e[1] !== 2) || !Number.isInteger(e[2]) || e[2] < 0 || e[2] >= CONTEXTS || (e[3] !== 0 && e[3] !== 1)) return 'event';
    }
    return null;
  }

  function budget() {
    return {
      model: U.round(gaussianEpsilon(CFG.SIGMA, CFG.DELTA), 2),
      site: U.round(CFG.EPS_SITE, 2),
      perNudge: U.round(CFG.EPS_EVENT, 2),
      maxNudges: CFG.MAX_EVENTS,
      delta: CFG.DELTA
    };
  }

  // Plain-language description of a report, shown next to the raw JSON on the transparency page.
  function describe(r, siteList) {
    const lines = [];
    lines.push(r.g ? 'Model update: 5 numbers, clipped and noised (noise SD ' + CFG.SIGMA * CFG.CLIP + ' per number).' :
      'Model update: none (fewer than ' + CFG.MIN_EXAMPLES + ' answers since the last report).');
    const name = (i) => (siteList && siteList[i] ? siteList[i] : 'site #' + i), ANS = ['not visited', 'mostly on purpose', 'mostly drifting'];
    lines.push('Randomly picked sites, each with a randomised answer: ' + r.s.map((x) => name(x[0]) + ' "' + ANS[x[1]] + '"').join(', ') + '. The true answer is given only with probability ' + U.round(Math.exp(CFG.EPS_SITE) / (Math.exp(CFG.EPS_SITE) + 2), 2) + '.');
    const CTX = ['scroll feed, fresh', 'scroll feed, habituated', 'scroll feed, came back', 'video, fresh', 'video, habituated', 'video, came back'];
    lines.push('Nudge results: ' + r.e.length + (r.e.length ? ' (' + r.e.map((e) => 'nudge type #' + e[0] + ', level ' + e[1] + ', ' + CTX[e[2]]).join('; ') + ')' : '') +
      '. Each "worked" bit is flipped with probability ' + U.round(1 / (1 + Math.exp(CFG.EPS_EVENT)), 2) + '; the rest of each result is sent as it is.');
    const shown = r.c.reduce((a, x) => a + x[2], 0), left = r.c.reduce((a, x) => a + x[3], 0), wrong = r.c.reduce((a, x) => a + x[4], 0);
    lines.push('Counts for the day: ' + shown + ' nudges, ' + left + ' left, ' + wrong + ' called wrong, by rough kind of page and site. No site names.');
    return lines;
  }

  return { SCHEMA, PAGE_KINDS, SITE_KINDS, pageKind, siteKind, CONTEXTS, GENE_COUNT, CFG, clipL2, addNoise, gaussianEpsilon, rrBit, kRR, rrBitEstimate, kRREstimate, countBucket,
    buildReport, validateReport, budget, describe };
});
