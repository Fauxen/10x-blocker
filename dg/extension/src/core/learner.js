/* 10x Blocker core: learning from your answers, with no calibration session.
 *
 * Every answer you give is a training example: the 60-second page-shape snapshot at that moment plus a label.
 * Explicit answers (the popup buttons, "That's wrong", the occasional one-tap question) count fully. Implicit ones
 * (what you did after a nudge) count partly, because "Keep going" is not the same as "this is fine".
 *
 * Two things are learned from each example:
 *  1. your personal layer, on this device only (weights, site offsets, time-of-day, video category), and
 *  2. a running gradient for the shared global model. Only the averaged, clipped and noised gradient is ever
 *     sent (see privacy.js).
 *
 * Questions are asked only when the model is unsure (uncertainty sampling), at most a few times a day. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util, isNode ? require('./model.js') : root.DG.Model);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Learner = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, M) {
  'use strict';

  // label -> [target, weight]. target 1 = "this was drifting", 0 = "this was on purpose".
  const LABELS = {
    drifting: [1, 1.0],  // popup: "I'm drifting"
    focused: [0, 1.0],   // popup: "I'm focused"
    wrong: [0, 1.0],     // nudge: "That's wrong"
    askNo: [1, 1.0],     // one-tap question: "not on purpose"
    askYes: [0, 1.0],    // one-tap question: "on purpose"
    close: [1, 0.9],     // nudge: closed the tab
    back: [1, 0.9],      // nudge: went back to work
    ack: [1, 0.5],       // nudge: "Got it"
    keep: [1, 0.5]       // nudge: "Keep going" (they continued, but did not say the nudge was wrong)
  };

  const CAPS = { w: 3, b: 3, site: 2, siteOneTap: 5, hour: 1, cat: 1.5 };
  const ASK = { perDay: 3, gapMin: 45, siteGapHours: 6, minDwellSec: 90, lo: 0.35, hi: 0.65 };

  // The shared-model gradient is kept per class and averaged class-balanced: answers mostly arrive on pages 10x Blocker
  // flagged, and a long drift visit produces many "feed" answers, so a plain average would keep pushing the shared
  // model towards flagging more. Each class counts half, as in a balanced loss.
  function newAcc(model) { return { g1: [0, 0, 0, 0, 0], g0: [0, 0, 0, 0, 0], n1: 0, n0: 0, n: 0, k: 0, model }; }
  function newLearner() {
    return {
      personal: M.newPersonal(),
      acc: newAcc(0), // gradient for the global model since the last report
      asks: { day: '', count: 0, last: 0, site: {} },
      log: [] // recent answers, shown in Settings and included in your own exports; never uploaded
    };
  }

  // ex: { z (standardised inputs), site, hb, cat, prior, intent, global (logit of the global model) }
  function learn(L, ex, label, now, modelVersion) {
    const spec = LABELS[label];
    if (!spec || !ex || !Array.isArray(ex.z)) return null;
    const [y, w] = spec;
    const P = L.personal;
    const site = ex.site || '';
    const nSite = P.nSite[site] || 0;
    const bySite = !ex.cat; // same rule as model.score: a known video category replaces the site terms
    const pr = bySite && ex.prior ? ex.prior / (1 + nSite / 4) : 0;
    const catTerm = ex.cat ? (M.CATEGORY_PRIOR[ex.cat] || 0) + (P.cat[ex.cat] || 0) : 0;
    const l = ex.global + P.b + U.dot(P.w, ex.z) + (bySite ? P.site[site] || 0 : 0) + (P.hour[ex.hb] || 0) + catTerm + pr + (ex.intent || 0);
    const p = U.sigmoid(l);
    const err = (p - y) * w;
    // the shared model is trained on its OWN prediction, not on what is left after your personal layer: it has to be
    // the best possible starting point for someone who has given no answers yet
    const errG = (U.sigmoid(ex.global) - y) * w;

    // On a known feed (a positive leaning), excusing it ("That's wrong", the popup's "I'm focused", "Yes, on purpose")
    // teaches only that site, and only once a day between them: it takes answers on several days to excuse a feed, not
    // thirty taps in one sitting, and nothing leaks into every other site through the personal weights or the time of
    // day. ("I'm focused" used to have no such limit, so tapping it again and again on a feed taught every site to look
    // less like a feed.)
    const knownFeed = (ex.prior || 0) > 0 || !!ex.knownFeed, wrongOnFeed = (label === 'wrong' || label === 'focused' || label === 'askYes') && knownFeed;
    const today = U.dayKey(now || 0);
    if (!P.wrongDay) P.wrongDay = {};
    const siteFrozen = !!(wrongOnFeed && P.wrongDay[site] && P.wrongDay[site] >= today);
    const catKey = ex.cat ? 'cat:' + ex.cat : '';
    const catFrozen = !!(wrongOnFeed && catKey && P.wrongDay[catKey] && P.wrongDay[catKey] >= today);
    if (wrongOnFeed) {
      if (!P.wrongDay[site] || today > P.wrongDay[site]) P.wrongDay[site] = today;
      if (catKey && (!P.wrongDay[catKey] || today > P.wrongDay[catKey])) P.wrongDay[catKey] = today;
    }
    // personal layer: small steps that shrink as evidence accumulates, pulled gently back towards zero
    const lrW = 0.08 / Math.sqrt(1 + P.n / 25);
    if (!wrongOnFeed) {
      for (let i = 0; i < 4; i++) P.w[i] = U.clamp(P.w[i] - lrW * (err * ex.z[i] + 0.01 * P.w[i]), -CAPS.w, CAPS.w);
      P.b = U.clamp(P.b - lrW * (err + 0.01 * P.b), -CAPS.b, CAPS.b);
    }
    // a site with no positive leaning may go further down (one-tap corrections below); a known feed is capped at -CAPS.site
    const lo = !knownFeed ? -CAPS.siteOneTap : -CAPS.site;
    if (site && bySite && !siteFrozen) {
      P.site[site] = U.round(U.clamp((P.site[site] || 0) - (0.6 / Math.sqrt(1 + nSite)) * (err + 0.02 * (P.site[site] || 0)), lo, CAPS.site), 4);
      if (!((ex.prior || 0) <= -0.75 && y === 0)) P.nSite[site] = nSite + 1;
    }
    if (ex.hb !== undefined && ex.hb !== null && !wrongOnFeed) P.hour[ex.hb] = U.clamp(P.hour[ex.hb] - 0.05 * err, -CAPS.hour, CAPS.hour);
    // "That's wrong" or "I'm focused" on a site that is not a known feed (no positive leaning): one tap is enough. The site's
    // offset moves so that this page now scores 0.3. Known feeds keep the slow path, so the button cannot become a free way out.
    let oneTap = false;
    if ((label === 'wrong' || label === 'focused') && site && bySite && !knownFeed && (ex.prior || 0) <= 0) {
      const after = ex.global + P.b + U.dot(P.w, ex.z) + (P.site[site] || 0) + (P.hour[ex.hb] || 0) + (ex.intent || 0) + pr;
      const over = after - U.logit(0.3);
      if (over > 0) { P.site[site] = U.round(U.clamp((P.site[site] || 0) - over, lo, CAPS.site), 4); oneTap = true; }
    }
    if (ex.cat && !catFrozen) {
      const nc = P.nCat[ex.cat] || 0;
      const catStep = wrongOnFeed && (M.CATEGORY_PRIOR[ex.cat] || 0) > 0 ? 0.12 : 0.3;
      P.cat[ex.cat] = U.round(U.clamp((P.cat[ex.cat] || 0) - (catStep / Math.sqrt(1 + nc)) * err, -CAPS.cat, CAPS.cat), 4);
      P.nCat[ex.cat] = nc + 1;
    }
    P.n += w;

    // global gradient (logistic loss w.r.t. global coef and intercept). If the global model changed since the
    // last report, the old gradient refers to old weights, so start over.
    if (L.acc.model !== modelVersion || !L.acc.g1) L.acc = newAcc(modelVersion);
    const gk = y === 1 ? L.acc.g1 : L.acc.g0;
    for (let i = 0; i < 4; i++) gk[i] += errG * ex.z[i];
    gk[4] += errG;
    if (y === 1) L.acc.n1 += w; else L.acc.n0 += w;
    L.acc.n += w;
    L.acc.k += 1;

    L.log.push({ t: now, label, site, p: U.round(p, 3) });
    if (L.log.length > 300) L.log.splice(0, L.log.length - 300);
    return { p, y, w, err, oneTap };
  }

  // The averaged gradient for the report (before clipping and noise), or null if there is too little to say.
  function meanGradient(L, minExamples) {
    const a = L.acc;
    if (!a.g1 || a.k < (minExamples || 5) || a.n <= 0) return null;
    return a.g1.map((v, i) => (a.n1 > 0 ? (0.5 * v) / a.n1 : 0) + (a.n0 > 0 ? (0.5 * a.g0[i]) / a.n0 : 0));
  }
  function resetGradient(L, modelVersion) { L.acc = newAcc(modelVersion); }

  // Uncertainty sampling: ask one quick question only when the score sits in the unsure band, you have been on the
  // page a while, and you have not been asked recently. Never during a playing video.
  function shouldAsk(L, info, now, perDay) {
    const a = L.asks, day = U.dayKey(now);
    if (!a.day || day > a.day) { a.day = day; a.count = 0; }
    if (a.count >= (perDay === undefined ? ASK.perDay : perDay)) return false;
    if (now - a.last < ASK.gapMin * U.MIN) return false;
    if (info.site && now - (a.site[info.site] || 0) < ASK.siteGapHours * U.HOUR) return false;
    if ((info.dwellSec || 0) < ASK.minDwellSec || info.videoPlaying) return false;
    return info.p >= ASK.lo && info.p <= ASK.hi;
  }
  function recordAsk(L, site, now) {
    const a = L.asks, day = U.dayKey(now);
    if (!a.day || day > a.day) { a.day = day; a.count = 0; }
    a.count++; a.last = now; if (site) a.site[site] = now;
  }

  // Soft-rating-tag false alarms on the picture shield: one "That's wrong" per day per site, recorded on this device
  // only (never in hist or reports). After 2 different days, soft rating tags stop blurring that site automatically
  // (never hard-adult sites, your blur list, or strong searches; reversible via "Blur pictures on this site").
  function learnShieldWrong(L, site, now) {
    if (!site) return { ok: false };
    const sw = L.personal.shieldWrong || (L.personal.shieldWrong = {}), day = U.dayKey(now || 0);
    const days = Array.isArray(sw[site]) ? sw[site] : (sw[site] = []);
    if (days.some((d) => d >= day)) return { ok: true, alreadyToday: true, learned: days.length >= 2 };
    days.push(day);
    const keys = Object.keys(sw);
    if (keys.length > 40) delete sw[keys[0]];
    return { ok: true, alreadyToday: false, learned: days.length >= 2 };
  }
  function shieldLearned(L) {
    const sw = (L && L.personal && L.personal.shieldWrong) || {};
    return Object.keys(sw).filter((k) => Array.isArray(sw[k]) && sw[k].length >= 2);
  }
  function clearShieldWrong(L, site) {
    const sw = L && L.personal && L.personal.shieldWrong;
    if (!sw || !site) return;
    for (const k of Object.keys(sw)) if (k === site || k.endsWith('.' + site)) delete sw[k];
  }

  function forgetSite(L, site) {
    delete L.personal.site[site]; delete L.personal.nSite[site]; if (L.personal.wrongDay) delete L.personal.wrongDay[site];
    clearShieldWrong(L, site);
    L.log = L.log.filter((e) => e.site !== site);
  }

  // What the personal layer has learned, in words, for the Settings page.
  function summary(L) {
    const P = L.personal;
    const sites = Object.keys(P.site).map((s) => ({ site: s, offset: P.site[s], n: P.nSite[s] || 0 }))
      .sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset));
    const hours = P.hour.map((v, i) => ({ name: U.HOUR_NAMES[i], offset: U.round(v, 2) })).filter((h) => Math.abs(h.offset) >= 0.1);
    const cats = Object.keys(P.cat).map((c) => ({ cat: c, offset: P.cat[c], n: P.nCat[c] || 0 }));
    return { answers: U.round(P.n, 1), sites, hours, cats };
  }

  return { LABELS, CAPS, ASK, newLearner, learn, meanGradient, resetGradient, shouldAsk, recordAsk, learnShieldWrong, shieldLearned, clearShieldWrong, forgetSite, summary };
});
