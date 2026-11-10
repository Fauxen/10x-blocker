/* 10x Blocker core: the drift score.
 *
 * score = sigmoid( global model         (shared, improved by everyone through federated learning)
 *                + personal layer       (only ever on this device: your own deviations from the global model)
 *                + site offset          (learned from your answers about each site, capped)
 *                + time-of-day offset   (learned: some people drift more late at night)
 *                + video-category term  (YouTube watch pages only, a fixed category word, learned per category)
 *                + population site prior (optional, from the server, only for a fixed public list of popular sites)
 *                + context              (your declared intent for this visit) )
 *
 * The page-shape inputs are the v0.4 tester's, measured exactly as v0.4.3 measured them (content.js): items in view,
 * media share of the screen, text share of the screen, and the rate of new items appearing, averaged over the last
 * 60 seconds of one tab. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Model = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  const SCHEMA = 'fs2'; // feature schema: changing an input definition (or the scale below) means a new schema and a fresh global model
  const NAMES = ['itemsInView', 'mediaShare', 'textShare', 'itemsSeen'];

  // Starting model: the v0.4 tester's detector, unchanged. It was fitted on one person's labelled browsing (Oct 16 2026,
  // feed vs research/reading/video) and then checked on 11 days of that person's recordings (Oct 16-28): AUC 0.87 on
  // the 829 windows labelled by later answers, which it was not fitted on (0.90 on 1,486 if the calibration windows it
  // was fitted on are counted too). Refits on all of them did not beat it on sites held out of the fit, and
  // adding scroll, key, click or video counts made it worse there (see README, "Does it work?"). The standardisation
  // constants (mu, sd) are fixed for schema fs2 so every device and the server read the same numbers the same way;
  // federated learning only moves coef and intercept.
  const SEED = {
    schema: SCHEMA, version: 0, id: 'v04-detector',
    mu: [2.864611873753664, 0.2972183654745831, 0.19032986140448835, 0.715864196283002],
    sd: [2.4505643263480885, 0.35845919974210294, 0.16898354230367907, 0.7026467296582359],
    coef: [1.4800428271561383, 1.8533046514262468, -0.298113031467954, 0.6129948627050336],
    intercept: 0.9577923517560816,
    note: 'the v0.4 tester detector: more cards on screen, more pictures or video, less text and new items flowing in push towards "feed"'
  };

  const BOUNDS = { coef: 6, intercept: 8 };

  // Prototype pages every accepted global model must still get right. The server refuses any update that breaks
  // one of these, which stops a bad batch of answers (or a poisoning attempt) from turning the model upside down.
  // They are deliberately extreme, qualitative cases. Two honest judgment calls are NOT canaries: a single playing video
  // (the page looks the same for a lecture and for entertainment, so the category and your answers decide) and search
  // results (a grid of image results really is a feed for some people).
  const CANARIES = [
    { name: 'feed of posts', f: { itemsInView: 4, mediaShare: 0.6, textShare: 0.05, itemsSeen: 0.6 }, y: 1 },
    { name: 'image grid while scrolling', f: { itemsInView: 8, mediaShare: 0.7, textShare: 0.05, itemsSeen: 0.5 }, y: 1 },
    { name: 'short-video feed', f: { itemsInView: 2, mediaShare: 0.9, textShare: 0.02, itemsSeen: 0.5 }, y: 1 },
    { name: 'article', f: { itemsInView: 0.3, mediaShare: 0.02, textShare: 0.45, itemsSeen: 0 }, y: 0 },
    { name: 'docs or code', f: { itemsInView: 1, mediaShare: 0, textShare: 0.55, itemsSeen: 0.01 }, y: 0 },
    { name: 'chat or a document being written', f: { itemsInView: 0.5, mediaShare: 0.05, textShare: 0.35, itemsSeen: 0.02 }, y: 0 },
    // typical pages as recorded by the v0.4 tester (the mean page shape of each kind over 11 days): a slow drift of the
    // shared model, honest or not, is refused once it starts getting everyday pages wrong, not only extreme ones
    { name: 'typical recorded feed', f: { itemsInView: 4.08, mediaShare: 0.29, textShare: 0.22, itemsSeen: 0.19 }, y: 1 },
    { name: 'typical recorded short-video feed', f: { itemsInView: 2.52, mediaShare: 0.51, textShare: 0.06, itemsSeen: 0.07 }, y: 1 },
    { name: 'typical recorded work page', f: { itemsInView: 0.37, mediaShare: 0.03, textShare: 0.23, itemsSeen: 0.02 }, y: 0 }
  ];
  const CANARY_MARGIN = 0.05; // feed canaries must score above 0.5 + margin, the others below 0.5 - margin

  // YouTube's fixed category words. Anything else on a page is ignored. Starting nudges, then learned per person.
  // Education and Film & Animation lean the way the tester's answers did (Education mostly on purpose, Film & Animation
  // drifting; the exact counts depend on how overlapping answers are matched to windows, so they are not quoted here);
  // the rest are starting guesses. All of them are learned per person.
  const CATEGORY_PRIOR = {
    'Education': -0.8, 'Science & Technology': -0.6, 'Howto & Style': -0.4, 'Nonprofits & Activism': -0.2,
    'News & Politics': 0, 'Music': 0, 'Autos & Vehicles': 0.1, 'Travel & Events': 0.1,
    'Film & Animation': 0.4, 'Sports': 0.2, 'Pets & Animals': 0.2, 'People & Blogs': 0.3,
    'Entertainment': 0.4, 'Gaming': 0.4, 'Comedy': 0.4
  };
  const CATEGORIES = Object.keys(CATEGORY_PRIOR);

  function inputs(f) {
    return [Math.min(f.itemsInView || 0, 10), f.mediaShare || 0, f.textShare || 0, Math.log1p(10 * (f.itemsSeen || 0))];
  }
  function standardize(x, m) { return x.map((v, i) => (v - m.mu[i]) / m.sd[i]); }
  function globalLogit(z, m) { return m.intercept + U.dot(m.coef, z); }

  function newPersonal() { return { w: [0, 0, 0, 0], b: 0, site: {}, nSite: {}, hour: [0, 0, 0, 0, 0, 0], cat: {}, nCat: {}, n: 0 }; }

  // f: averaged page-shape features. ctx: { site, hb, cat, prior, intent }.
  function score(f, ctx, m, P) {
    m = m || SEED; P = P || newPersonal(); ctx = ctx || {};
    const z = standardize(inputs(f), m);
    const contrib = z.map((v, i) => (m.coef[i] + (P.w[i] || 0)) * v);
    // On a video page with a known category, the category says more than the site (the same site hosts lectures
    // and entertainment), so the site terms step aside and the category terms speak.
    const bySite = !ctx.cat;
    const parts = {
      global: globalLogit(z, m),
      personal: (P.b || 0) + U.dot(P.w, z),
      site: bySite && ctx.site ? P.site[ctx.site] || 0 : 0,
      hour: (ctx.hb !== undefined && P.hour[ctx.hb]) || 0,
      cat: ctx.cat ? (CATEGORY_PRIOR[ctx.cat] || 0) + ((P.cat && P.cat[ctx.cat]) || 0) : 0,
      // the population prior fades as your own answers about this site build up
      prior: bySite && ctx.prior ? ctx.prior / (1 + ((ctx.site && P.nSite[ctx.site]) || 0) / 4) : 0,
      intent: ctx.intent || 0
    };
    const l = parts.global + parts.personal + parts.site + parts.hour + parts.cat + parts.prior + parts.intent;
    return { p: U.sigmoid(l), logit: l, z, contrib, parts };
  }

  const PHRASES = ['lots of posts or cards on screen at once', 'most of the screen is pictures or video',
    'very little text to read', 'new posts keep loading in'];
  // o: { video: a video context, cat: the video's category word }. On a video the screen is always "pictures or
  // video", so that phrase is dropped there, and the category, when it counted, comes first and by name.
  function reasons(s, o) {
    const video = !!(o && o.video), cat = (o && typeof o.cat === 'string' && CATEGORIES.indexOf(o.cat) >= 0) ? o.cat : '';
    const out = [];
    if (s.parts.cat > 0.3) out.push(cat ? (/^[AEIOU]/.test(cat) ? 'an ' : 'a ') + cat + ' video (usually not what you came for)' : 'this kind of video usually is not what you came for');
    out.push(...s.contrib.map((c, i) => [c, PHRASES[i]]).filter((t) => t[0] > 0.4 && !(video && t[1] === PHRASES[1])).sort((a, b) => b[0] - a[0]).slice(0, 2).map((t) => t[1]));
    if (s.parts.site > 0.5) out.push('this site often turns into scrolling for you');
    else if (s.parts.prior > 0.3) out.push('this site often turns into scrolling for people');
    if (s.parts.hour > 0.4) out.push('you tend to drift at this time of day');
    return out.slice(0, 3);
  }

  // A model from the server is only used if it reads features exactly like this device does and stays in bounds.
  function validateModel(m) {
    if (!m || m.schema !== SCHEMA) return 'wrong feature schema';
    const arr = (a) => Array.isArray(a) && a.length === 4 && a.every(U.finite);
    if (!arr(m.coef) || !arr(m.mu) || !arr(m.sd) || !U.finite(m.intercept) || !Number.isInteger(m.version)) return 'malformed';
    for (let i = 0; i < 4; i++) {
      if (Math.abs(m.mu[i] - SEED.mu[i]) > 1e-9 || Math.abs(m.sd[i] - SEED.sd[i]) > 1e-9) return 'standardisation changed';
      if (Math.abs(m.coef[i]) > BOUNDS.coef) return 'weight out of bounds';
    }
    if (Math.abs(m.intercept) > BOUNDS.intercept) return 'intercept out of bounds';
    const bad = canaryFailures(m);
    if (bad.length) return 'fails canary: ' + bad.join(', ');
    return null;
  }
  function canaryFailures(m) {
    return CANARIES.filter((c) => {
      const p = U.sigmoid(globalLogit(standardize(inputs(c.f), m), m));
      const mg = c.margin || CANARY_MARGIN;
      return c.y === 1 ? p < 0.5 + mg : p > 0.5 - mg;
    }).map((c) => c.name);
  }

  return { SCHEMA, NAMES, SEED, BOUNDS, CANARIES, CATEGORY_PRIOR, CATEGORIES, inputs, standardize, globalLogit,
    newPersonal, score, reasons, validateModel, canaryFailures };
});
