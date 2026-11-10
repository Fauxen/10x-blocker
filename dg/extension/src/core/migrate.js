/* 10x Blocker core: bringing in what the v0.4 tester learned.
 *
 * The v0.4 tester kept every 5-second window and every answer on the device (and its report page could export both).
 * Its page measurements are exactly this version's, so each old answer becomes a training example: the page shape of
 * that site over the minute before the answer, plus the label. Nothing here touches the network. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util, isNode ? require('./meter.js') : root.DG.Meter);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Migrate = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, MT) {
  'use strict';

  // v0.4 answer -> this version's label
  function labelOf(e) {
    if (!e || typeof e !== 'object') return null;
    if (e.kind === 'user') return e.action === 'drifting' ? 'drifting' : e.action === 'focused' ? 'focused' : null;
    if (e.kind === 'nudge-action') return { close: 'close', ack: 'ack', keep: 'keep', wrong: 'wrong' }[e.action] || null;
    return null;
  }
  // A stable fingerprint of an answer list, so the same history is never learned twice.
  function signature(feedback) {
    const ans = (feedback || []).filter((e) => labelOf(e));
    if (!ans.length) return '';
    return 'v0:' + ans.length + ':' + ans[0].t + ':' + ans[ans.length - 1].t;
  }

  // windows: v0.4 window records ({t, dur, host, itemsInView, mediaShare, textShare, itemsSeen, shapeSamples, cat, ...})
  // feedback: v0.4 answers ({t, kind, action, host})
  // -> [{ t, host, site, label, f, cat, hb }] in time order; answers with no window of that site in the minute before
  //    them (the popup on a new tab, the extensions page) are skipped.
  function examples(windows, feedback) {
    const byHost = {};
    for (const w of windows || []) {
      if (!w || !w.host || !Number.isFinite(w.t) || w.synthetic) continue;
      (byHost[w.host] || (byHost[w.host] = [])).push(w);
    }
    for (const h of Object.keys(byHost)) byHost[h].sort((a, b) => a.t - b.t);
    const out = [];
    const ans = (feedback || []).filter((e) => labelOf(e) && Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
    for (const e of ans) {
      const list = byHost[e.host];
      if (!list) continue;
      const wins = [];
      for (let i = list.length - 1; i >= 0; i--) {
        const w = list[i];
        if (w.t > e.t + 1000) continue;
        if (w.t < e.t - 60000) break;
        wins.push({ raw: MT.rawOf(w), cat: w.cat || '' });
      }
      if (!wins.length) continue;
      const cat = (wins.find((x) => x.cat) || {}).cat || '';
      out.push({ t: e.t, host: e.host, site: U.siteOf(e.host), label: labelOf(e), f: MT.features(wins), cat, hb: U.hourBucket(e.t) });
    }
    return out;
  }

  // Basic shape checks for exports picked by hand on the settings page.
  function looksLikeWindows(a) { return Array.isArray(a) && a.length > 0 && a.slice(0, 20).every((w) => w && typeof w.host === 'string' && Number.isFinite(w.t)); }
  function looksLikeFeedback(a) { return Array.isArray(a) && a.length > 0 && a.slice(0, 20).every((e) => e && typeof e.kind === 'string' && Number.isFinite(e.t)); }

  return { labelOf, signature, examples, looksLikeWindows, looksLikeFeedback };
});
