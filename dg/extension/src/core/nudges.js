/* 10x Blocker core: the nudge library.
 *
 * A nudge is a combination of five "genes". The server may breed new combinations from the ones that work best
 * across everyone, but it can only ever pick values from the lists below. All wording lives here, in the
 * extension, so a server can never put its own words (or code) on your screen.
 *
 * Design rules, from the research (see README):
 *  - the healthy choice is the first, biggest button and is never delayed (one sec, PNAS 2023: the option to
 *    dismiss had the strongest effect; a deliberation message alone did not work, a delay did);
 *  - no shaming or guilt, and wording that leaves the choice with you (controlling language triggers reactance);
 *  - your own if-then plan, in your own words, is shown back to you (implementation intentions). */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Nudges = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GENES = {
    kind: ['card', 'mirror', 'intent', 'breath', 'future'],
    tone: ['warm', 'plain', 'direct'],
    delay: [0, 3, 6],                   // seconds before the secondary buttons work; the healthy button never waits
    primary: ['close', 'back', 'break'], // what the big button does
    after: ['none', 'grey', 'blur']      // what happens to the page if you stay: nothing, colour off, new posts blurred
  };
  const KINDS_FOR_LEVEL = { 1: ['card', 'mirror', 'intent', 'future'], 2: GENES.kind, 3: GENES.kind };

  // Every kind appears with every after-effect at least once, so each context's rules (which can exclude a kind, or
  // require an after-effect) always leave something to choose from.
  const STARTERS = [
    ['card', 'warm', 0, 'close', 'none'], ['card', 'plain', 0, 'back', 'grey'], ['card', 'direct', 3, 'close', 'blur'],
    ['mirror', 'plain', 0, 'close', 'none'], ['mirror', 'warm', 3, 'back', 'blur'], ['mirror', 'direct', 0, 'close', 'grey'],
    ['intent', 'warm', 0, 'close', 'none'], ['intent', 'plain', 3, 'back', 'grey'], ['intent', 'warm', 3, 'close', 'blur'],
    ['breath', 'warm', 6, 'close', 'none'], ['breath', 'plain', 3, 'back', 'blur'], ['breath', 'warm', 3, 'close', 'grey'],
    ['future', 'warm', 3, 'close', 'none'], ['future', 'direct', 0, 'back', 'grey'], ['future', 'plain', 3, 'break', 'blur'],
    ['card', 'warm', 3, 'break', 'none']
  ];
  const STARTER_CATALOG = {
    version: 0,
    variants: STARTERS.map((g, i) => ({ id: i + 1, g: { kind: g[0], tone: g[1], delay: g[2], primary: g[3], after: g[4] }, a: 1, b: 1 }))
  };

  function validGenes(g) {
    return !!g && GENES.kind.indexOf(g.kind) >= 0 && GENES.tone.indexOf(g.tone) >= 0 &&
      GENES.delay.indexOf(g.delay) >= 0 && GENES.primary.indexOf(g.primary) >= 0 && GENES.after.indexOf(g.after) >= 0;
  }
  // Anything that does not fit the fixed gene lists is dropped. Returns null if nothing usable is left.
  function validateCatalog(c) {
    if (!c || !Number.isInteger(c.version) || !Array.isArray(c.variants)) return null;
    const seen = new Set(), out = [];
    for (const v of c.variants.slice(0, 64)) {
      if (!v || !Number.isInteger(v.id) || v.id <= 0 || v.id > 1e6 || seen.has(v.id) || !validGenes(v.g)) continue;
      // counts are capped so that summing them can never overflow (a hostile bundle could otherwise break choosing)
      const cap = (x) => Math.min(MAX_COUNT, Number(x));
      const a = cap(v.a), b = cap(v.b);
      if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0) continue;
      const key = geneKey(v.g);
      if (seen.has('g:' + key)) continue; // one variant per gene combination
      seen.add(v.id); seen.add('g:' + key);
      // per-context results, when the server has them: [[a, b] x 6]
      let c = null;
      if (Array.isArray(v.c) && v.c.length === 6 && v.c.every((x) => Array.isArray(x) && x.length === 2 && x.every((y) => Number.isFinite(Number(y)) && Number(y) >= 0))) c = v.c.map((x) => [cap(x[0]), cap(x[1])]);
      out.push({ id: v.id, g: { kind: v.g.kind, tone: v.g.tone, delay: v.g.delay, primary: v.g.primary, after: v.g.after }, a, b, c });
    }
    return out.length ? { version: c.version, variants: out } : null;
  }
  function geneKey(g) { return g.kind + '/' + g.tone + '/' + g.delay + '/' + g.primary + '/' + g.after; }
  const MAX_COUNT = 1e6;
  // A nudge's number in reports: its position in the fixed gene lists (0..404), the same on every device and server,
  // so reports never carry a number the server picked.
  const ORDER = ['kind', 'tone', 'delay', 'primary', 'after'];
  function geneIndex(g) {
    let i = 0;
    for (const k of ORDER) { const j = GENES[k].indexOf(g[k]); if (j < 0) return -1; i = i * GENES[k].length + j; }
    return i;
  }
  function genesOf(i) {
    if (!Number.isInteger(i) || i < 0) return null;
    const g = {};
    for (const k of ORDER.slice().reverse()) { const n = GENES[k].length; g[k] = GENES[k][i % n]; i = Math.floor(i / n); }
    return i === 0 ? g : null;
  }

  const COPY = {
    card: {
      warm: ['{mins} minutes of scrolling', 'You’ve been on the {site} feed for about {mins} min. Good place to stop?'],
      plain: ['Feed check', 'About {mins} min of feed scrolling on {site}.'],
      direct: ['That’s your {limit} minutes', 'You planned {limit} minutes for feeds. This is where you said you’d stop.']
    },
    mirror: {
      warm: ['{screens} screens so far', '{screens} screens of {site} in {mins} min. About {meters} m of scrolling.'],
      plain: ['By the numbers', '{screens} screens · {mins} min · {site}'],
      direct: ['{screens} screens', 'That’s {screens} screens of feed in {mins} minutes.']
    },
    intent: {
      warm: ['What did you come here for?', 'If you found it, this is a good moment to go.'],
      plain: ['What was this visit for?', 'Pick one.'],
      direct: ['Did you get what you came for?', 'If so, this is a good place to stop.']
    },
    breath: {
      warm: ['One slow breath', 'Breathe in, and out. Then decide.'],
      plain: ['Pause', 'Take one breath before you choose.'],
      direct: ['One breath first', 'Then choose.']
    },
    future: {
      warm: ['You, an hour from now', 'Glad you kept scrolling, or glad you stopped?'],
      plain: ['In an hour', 'Will this have been worth it?'],
      direct: ['Worth the next 10 minutes?', 'Or is there something you’d rather do?']
    }
  };

  function fill(s, d) {
    return s.replace(/\{(\w+)\}/g, (m, k) => (d[k] === undefined || d[k] === null || d[k] === '' ? '…' : String(d[k])));
  }

  const AFTER_LINE = {
    none: '',
    grey: 'If you stay, {site} goes grey for a while.',
    blur: 'If you stay, new posts and recommendations on {site} blur as they appear.'
  };

  // data: { site, mins, limit, scrollPx, viewportH, plan, backTitle, level, noBreakChip }
  // backTitle and planText are returned on their own: the page shows them in a way the website cannot search.
  function render(variant, data) {
    const g = variant.g, d = Object.assign({}, data);
    d.screens = Math.max(1, Math.round((d.scrollPx || 0) / Math.max(300, d.viewportH || 800)));
    d.meters = Math.max(1, Math.round((d.scrollPx || 0) / 3780)); // CSS pixels at 96 per inch
    let kind = g.kind;
    if (kind === 'mirror' && !(d.scrollPx > 0)) kind = 'card';
    const [title, body] = COPY[kind][g.tone];
    let primary = g.primary;
    if (primary === 'back' && !d.backTitle) primary = 'close';
    // the title is in quotes, so a title that reads like an instruction cannot be mistaken for one
    const primaryLabel = primary === 'close' ? 'Close this tab' : primary === 'back' ? 'Back to “' + d.backTitle + '”' : 'Make it a 5-minute break';
    return {
      kind, tone: g.tone, primary, primaryLabel, backTitle: primary === 'back' ? d.backTitle : '',
      title: fill(title, d), body: fill(body, d),
      plan: d.plan ? 'Your plan: “' + String(d.plan).slice(0, 140) + '”' : '', planText: d.plan ? String(d.plan).slice(0, 140) : '',
      delay: g.delay, breathSec: kind === 'breath' ? 5 : 0,
      after: g.after || 'none', afterLine: fill(AFTER_LINE[g.after || 'none'] || '', d),
      chips: kind === 'intent' ? [
        { id: 'done', label: 'Got what I needed', action: primary === 'back' ? 'back' : 'close' },
        d.noBreakChip ? null : { id: 'break', label: 'This is a break', action: 'break' },
        { id: 'nothing', label: 'Nothing really', action: 'close' }
      ].filter(Boolean) : null
    };
  }

  return { GENES, KINDS_FOR_LEVEL, STARTER_CATALOG, MAX_COUNT, validGenes, validateCatalog, geneKey, geneIndex, genesOf, COPY, AFTER_LINE, render };
});
