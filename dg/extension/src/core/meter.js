/* 10x Blocker core: the drift meter, the nudge ladder, and the response map's rules on top of it.
 *
 * Every 5 seconds each visible tab sends one window of measurements. The meter fills, by elapsed time, while the
 * last minute of that tab looks feed-like (score >= 0.5) and you are active; it drains at half speed while you do
 * something purposeful; idle time holds it. One meter covers all sites, so moving from one feed to another is not a
 * fresh start. When it reaches your limit AND the tab you are on looks feed-like itself over the last 15 seconds
 * (the "tab gate"), a nudge is due. The ladder:
 *   level 1  corner card, nothing blocked (the first nudge in an hour, unless you chose Strict)
 *   level 2  page dimmed, scrolling and video paused until you choose; "Keep going" waits 10, 20, 40, then 60 s
 *   level 3  as level 2, and "Keep going" also asks you to type why (over your daily budget, or Strict again)
 * Then the response map (policy.js) adjusts it to the context: after a tune-out or a quick return there is no free
 * "Got it", the level is at least 2, the kind you tuned out is not repeated, and a site you keep coming back to rests.
 * Your "Close this tab" / "Back to ..." choice is never delayed.
 *
 * Talking is never drifting (rule-talk): a window on a messaging page (DMs on a feed site, WhatsApp Web, Discord,
 * email...) or with real typing into a text box (rec.talk, from content.js) counts as purposeful, a nudge waits until
 * the typing has stopped for TALK_HOLD seconds, and a resting site stays open on its messaging pages (rec.chat). A
 * message list full of avatars looks like a feed to the page-shape model; this is what keeps a chat from being
 * nudged or blocked.
 *
 * Work that looks like a feed is not a feed (rule-still). Page shape can't tell a template panel, a picture-heavy PDF
 * or a chosen video from a feed, so it needs more than shape: a known feed or leisure video counts as usual; a known
 * work tool never counts, unless your own answers say otherwise; and on a site nobody knows, it only counts while
 * things are clearly racing past, or one video follows another. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util, isNode ? require('./policy.js') : root.DG.Policy);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Meter = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U, PO) {
  'use strict';

  const ROLL_SECS = 60, NOW_SECS = 15, NOW_MIN_WINS = 2, MAX_DT = 10, SESSION_GAP = 5 * 60, TALK_HOLD = 20, EASE_AFTER = 2;
  const WAITS = [10, 20, 40, 60];
  // rule-still, per minute on a site with no leaning: faster than any of these is a feed racing past, slower is someone
  // reading or working at a person's pace. A leaning of WORK or below is a known work tool (network priors stop at -0.8).
  const FLOW_PX = 3000, FLOW_ITEMS = 30, FLOW_URLS = 2, LEISURE = 0.2, WORK = -0.75, CHAIN_SECS = 10 * 60, HOP_SECS = 20 * 60, HOPS = 3;

  function newDay(key) { return { key, driftSec: 0, focusSec: 0, breakSec: 0, nudges: 0, stops: 0, rests: 0, sites: {} }; }
  function newMeter() {
    return { wins: [], meter: 0, lastTs: 0, nudges: [], overrides: [], restTimes: [], snoozeUntil: 0, acks: {}, wrongs: {}, quietUntil: {},
      sess: {}, day: newDay(''), sh: {}, watch: {}, rest: {}, breaks: [] };
  }
  function siteHist(S, site) {
    if (!S.sh) S.sh = {};
    return S.sh[site] || (S.sh[site] = PO.newSiteHist());
  }

  function rawOf(r) {
    const d = r.dur || 5, has = (r.shapeSamples || 0) > 0;
    return {
      itemsSeen: (r.itemsSeen || 0) / d,
      itemsInView: has ? (r.itemsInView || 0) : null,
      mediaShare: has ? (r.mediaShare || 0) : null,
      textShare: has ? (r.textShare || 0) : null
    };
  }
  function features(wins) {
    const n = wins.length;
    let seen = 0;
    const sm = { itemsInView: [0, 0], mediaShare: [0, 0], textShare: [0, 0] };
    for (const w of wins) {
      seen += w.raw.itemsSeen;
      for (const k in sm) if (w.raw[k] !== null) { sm[k][0] += w.raw[k]; sm[k][1]++; }
    }
    const m = (k) => (sm[k][1] ? sm[k][0] / sm[k][1] : 0);
    return { itemsInView: m('itemsInView'), mediaShare: m('mediaShare'), textShare: m('textShare'), itemsSeen: n ? seen / n : 0 };
  }

  function prune(S, ts) {
    const curDay = U.dayKey(ts);
    S.nudges = S.nudges.filter((n) => n.ts > ts - U.HOUR);
    S.overrides = U.pruneTimes(S.overrides, ts - U.HOUR);
    S.restTimes = U.pruneTimes(S.restTimes || [], ts - 12 * U.HOUR);
    for (const s of Object.keys(S.acks)) { S.acks[s] = U.pruneTimes(S.acks[s], ts - 10 * U.MIN); if (!S.acks[s].length) delete S.acks[s]; }
    for (const s of Object.keys(S.wrongs)) { S.wrongs[s] = U.pruneTimes(S.wrongs[s], ts - U.HOUR); if (!S.wrongs[s].length) delete S.wrongs[s]; }
    for (const s of Object.keys(S.sh || {})) {
      const h = S.sh[s];
      PO.pruneHist(h, ts);
      if (!h.tuned.length && !h.reflex.length && !h.backs.length && !h.rests.length && (!h.left || ts - h.left > 12 * U.HOUR) &&
        (!h.shownAt || ts - h.shownAt > PO.T.habituatedHours * U.HOUR) && !(h.soft && h.soft >= curDay)) delete S.sh[s];
    }
    for (const s of Object.keys(S.rest || {})) if (S.rest[s].until <= ts) delete S.rest[s];
    for (const s of Object.keys(S.watch || {})) if (ts - S.watch[s].at > 2 * U.MIN) delete S.watch[s];
    for (const s of Object.keys(S.quietUntil || {})) if (S.quietUntil[s] <= ts) delete S.quietUntil[s];
    for (const s of Object.keys(S.talkSites || {})) if (ts >= S.talkSites[s]) delete S.talkSites[s];
    for (const s of Object.keys(S.sess || {})) if (ts - S.sess[s].last > SESSION_GAP * 1000) delete S.sess[s];
    S.breaks = U.pruneTimes(S.breaks, ts - U.HOUR);
  }
  const overridesLeft = (S, st) => Math.max(0, st.overridesPerHour - S.overrides.length);
  function nextOverrideAt(S, st, ts) {
    prune(S, ts);
    if (overridesLeft(S, st) > 0) return 0;
    const idx = Math.max(0, S.overrides.length - st.overridesPerHour);
    return (S.overrides[idx] || ts) + U.HOUR;
  }
  // A closed site opened early with "Keep going" is open only for that long; then the rest of its closed time resumes.
  // (It used to be deleted outright, so one "Keep going" cancelled a 30-minute closure.)
  function resting(S, site, ts) { const r = S.rest && S.rest[site]; return r && r.until > ts && !(r.openUntil > ts) ? r : null; }

  // rec: one window from content.js. ctx: { settings, score(f, site) -> {p,...}, paused, intent, freeOut, other }
  // ctx.other: today's plain numbers from the other set of windows ({ nudges, high, driftSec, rests }: a private window
  // counts what the normal ones did today, so switching to one is not a fresh start up the ladder or under the budget)
  function stillPage(S, mine, rec, site, ts, s, ctx) {
    if (rec.isPdfPage) return true;
    if (!S.hops) S.hops = {}; if (!S.chain) S.chain = {};
    const workMode = !!(ctx && ctx.workMode), samePl = !!(ctx && ctx.samePlaylist), lookup = !!(ctx && ctx.lookup), unengaged = !!(ctx && ctx.unengaged), feedRoot = !!(ctx && ctx.feedRoot);
    if (unengaged && (rec.videoSecs || 0) === 0) return true;
    const sitePart = workMode ? Math.min(0, s.parts.site) : s.parts.site;
    const priorPart = workMode ? Math.min(0, s.parts.prior) : s.parts.prior;
    const lean = s.parts.cat + sitePart + priorPart;
    const skipHops = samePl && (lean <= -0.4 || workMode);
    const skipChain = skipHops || (samePl && lean < LEISURE);
    if (!(feedRoot && lean >= LEISURE) && (rec.videoSecs || 0) > 0 && (rec.urlChanges || 0) > 0) {
      if (!skipHops) (S.hops[site] || (S.hops[site] = [])).push(ts);
      if (rec.urlAutoChanges && !skipChain) S.chain[site] = ts;
    }
    for (const k of Object.keys(S.hops)) { S.hops[k] = S.hops[k].filter((t) => ts - t <= HOP_SECS * 1000); if (!S.hops[k].length) delete S.hops[k]; }
    for (const k of Object.keys(S.chain)) if (ts - S.chain[k] > CHAIN_SECS * 1000) delete S.chain[k];
    const textThread = lookup && (rec.shapeSamples || 0) > 0 && (rec.textShare || 0) >= 0.22 && (rec.mediaShare || 0) < 0.2 && s.parts.global < 0 && !s.parts.cat && (rec.videoSecs || 0) === 0;
    if (lean >= LEISURE && !textThread) return false;
    if (!s.parts.cat && lean <= WORK) return true;
    let items = 0, urls = 0, px = 0;
    for (const w of mine) { items += w.items; urls += w.urls; px += w.px; }
    const minutes = Math.max(mine.length * 5, 15) / 60; // the first seconds on a page count at their rate, not as a full minute
    if (items / minutes >= FLOW_ITEMS || urls >= FLOW_URLS || px / minutes >= FLOW_PX) return false;
    return !(PO.mediumOf(mine) === 'video' && ((!skipChain && S.chain[site]) || (!skipHops && (S.hops[site] || []).length >= HOPS)));
  }

  function push(S, rec, ctx) {
    const st = ctx.settings, ts = rec.ts, oth = ctx.other || {};
    if (!S.sh) S.sh = {}; if (!S.watch) S.watch = {}; if (!S.rest) S.rest = {};
    const active = (rec.activeSecs || 0) > 0 || (rec.videoSecs || 0) > 0;
    const hasTab = rec.tabId !== undefined && rec.tabId !== null;
    S.wins.push({ ts, host: rec.host, site: rec.site, tabId: hasTab ? rec.tabId : null, raw: rawOf(rec), active, videoSecs: rec.videoSecs || 0, items: rec.itemsSeen || 0, urls: rec.urlChanges || 0, px: rec.scrollPx || 0 });
    const newest = Math.max(ts, S.lastTs || 0);
    S.wins = S.wins.filter((w) => w.ts > newest - ROLL_SECS * 1000);

    // Each tab is judged on its own page (last 60 s of that tab, falling back to host when no tab id is given), so a feed next to a lecture or thread is not blended.
    const sameTab = (w) => hasTab && w.tabId !== undefined && w.tabId !== null ? w.tabId === rec.tabId : w.host === rec.host;
    const mine = S.wins.filter(sameTab);
    const f = features(mine);
    const s = ctx.score(f, rec.site);
    const own = mine.filter((w) => w.ts > ts - NOW_SECS * 1000);
    const pOwn = own.length >= NOW_MIN_WINS ? ctx.score(features(own), rec.site).p : 0;

    // elapsed time, not number of windows: two visible tabs must not fill the meter twice as fast
    const dt = S.lastTs ? U.clamp((ts - S.lastTs) / 1000, 0, MAX_DT) : (rec.dur || 5);
    S.lastTs = newest;

    const key = U.dayKey(ts);
    if (!S.day.key || key > S.day.key) S.day = newDay(key);
    const site = rec.site || rec.host || '';
    const limitSec = st.limitMin * 60;
    const onBreak = ctx.intent && ctx.intent.kind === 'break';
    const talk = !!rec.talk || !!rec.chat;
    if (!S.talkUntil || typeof S.talkSites !== 'object') S.talkSites = {};
    if (talk) { S.talkUntil = ts + TALK_HOLD * 1000; S.talkSites[site] = S.talkUntil; }
    const out = { p: s.p, pOwn, meter: S.meter, limitSec, nudge: null, block: null, spent: null, ret: false, score: s, f, drifting: false, ownDrift: false, active, talk };
    prune(S, ts);

    // a resting site stays covered (except its messaging pages); nothing else happens on it
    const r = resting(S, site, ts);
    if (r && !rec.chat) { out.block = { kind: 'rest', site, until: r.until, minutes: r.minutes, why: r.why || '', tuneLimit: r.tuneLimit, backLimit: r.backLimit }; return out; }

    // Time counts once: while you scroll a feed in one visible tab, the windows of another visible tab
    // (arriving in between) keep the meter filling instead of draining it. Talking is not drifting (rule-talk).
    const still = stillPage(S, mine, rec, site, ts, s, ctx);
    out.still = still;
    const ownDrift = s.p >= 0.5 && active && !talk && !still;
    if (ownDrift) { S.lastDrift = { ts, host: rec.host, site, tabId: hasTab ? rec.tabId : null }; S.lastDriftTs = ts; }
    const sameLastDrift = !!(S.lastDrift && (hasTab && S.lastDrift.tabId !== undefined && S.lastDrift.tabId !== null ? S.lastDrift.tabId === rec.tabId : S.lastDrift.host === rec.host));
    const other = !ownDrift && !talk && S.lastDrift && !sameLastDrift && ts - S.lastDrift.ts <= 7000 ? S.lastDrift : null;
    const drifting = ownDrift || !!other;
    out.drifting = drifting; out.ownDrift = ownDrift;
    const h = S.sh[site];

    // came back to a site you left on a nudge: the meter restarts at least half full (rule-relapse)
    if (!ctx.paused && !onBreak && ownDrift && h && h.left && ts - h.left >= PO.T.returnSec * 1000 && ts - h.left <= PO.T.backMin * U.MIN && !(h.returned >= h.left)) {
      h.returned = ts; h.backs.push(ts);
      S.meter = Math.max(S.meter, limitSec * 0.5);
      out.ret = true;
    }
    // a nudge ignored, or dismissed with "Got it" or "That's wrong", followed by more feed scrolling, post-ack video drifting,
    // or 60 continuous seconds (12 windows) of unanswered unmuted video drifting spends at most one "Keep going" (rule-spend)
    const w = S.watch[site];
    if (w) {
      const vidAfterAck = !!(w.acked && PO.mediumOf(mine) === 'video' && (rec.videoSecs || 0) > 0);
      const keptGoing = (rec.scrollEvents || 0) > 0 || (rec.urlChanges || 0) > 0 || vidAfterAck;
      const audibleVid = rec.audibleVideo !== undefined ? rec.audibleVideo > 0 : (rec.videoSecs || 0) >= 3;
      if (!w.acked && ts - w.at <= 95 * 1000) {
        w.vn = ownDrift && (rec.videoSecs || 0) >= 3 && audibleVid ? (w.vn || 0) + 1 : 0;
      }
      const activeTune = ownDrift && keptGoing && ts - w.at <= PO.T.keepAfterAckSec * 1000 && (w.n = (w.n || 0) + 1) >= 2;
      const passiveVideoTune = !w.acked && (w.vn || 0) >= 12;
      if (activeTune || passiveVideoTune) {
        delete S.watch[site];
        const hh = siteHist(S, site);
        hh.tuned.push(ts);
        const left = overridesLeft(S, st);
        if (left > 0) { S.overrides.push(ts); out.spent = { site, left: left - 1, used: true, pid: w.pid, unanswered: passiveVideoTune && !activeTune }; }
        else out.spent = { site, left: 0, used: false, pid: w.pid, unanswered: passiveVideoTune && !activeTune };
      }
    }

    if (ctx.paused || onBreak) {
      if (onBreak && active) S.day.breakSec += dt;
    } else if (drifting) {
      const overBudget = (S.day.driftSec + (oth.driftSec || 0)) / 60 >= st.budgetMin;
      const mult = (ctx.intent && ctx.intent.kind === 'task' && !(ctx.workMode || ctx.skipTaskMult) ? 2 : 1) * (overBudget ? 1.5 : 1);
      S.meter = Math.min(S.meter + dt * mult, limitSec * 1.5);
      S.day.driftSec += dt;
      const ds = other ? other.site : site;
      (S.day.sites[ds] || (S.day.sites[ds] = { d: 0, f: 0 })).d += dt;
      let se = S.sess[ds];
      if (!se || ts - se.last > SESSION_GAP * 1000) se = S.sess[ds] = { start: ts, driftSec: 0, scrollPx: 0, last: ts };
      se.driftSec += dt; se.last = ts;
      if (!other) se.scrollPx += rec.scrollPx || 0;
    } else if (active && !(ctx.unengaged && !talk && s.p >= 0.5)) {
      const otherWinDrift = !!(S.lastDriftTs && ts - S.lastDriftTs <= 7000 && !(S.lastDrift && S.lastDrift.ts === S.lastDriftTs && sameLastDrift));
      if (!otherWinDrift) S.meter = Math.max(0, S.meter - dt * 0.5);
      S.day.focusSec += dt;
      (S.day.sites[site] || (S.day.sites[site] = { d: 0, f: 0 })).f += dt;
    }

    const talkHold = ((S.talkSites && S.talkSites[site]) || 0) > ts;
    const due = !ctx.paused && !onBreak && !talk && !still && S.meter >= limitSec && pOwn >= 0.5 &&
      ts >= S.snoozeUntil && ts >= (S.quietUntil[site] || 0) && !talkHold;
    if (due) {
      const prev = S.nudges.length + (oth.nudges || 0), prevHigh = S.nudges.filter((n) => n.level >= 2).length + (oth.high || 0);
      const overBudget = (S.day.driftSec + (oth.driftSec || 0)) / 60 >= st.budgetMin;
      let level = st.strictness === 'gentle' ? (prev < 2 ? 1 : 2) : st.strictness === 'strict' ? 2 : (prev === 0 ? 1 : 2);
      if ((overBudget && prev >= (st.strictness === 'gentle' ? 2 : 1)) || (st.strictness === 'strict' && prev >= 2)) level = 3;
      const hh = S.sh[site];
      const c = PO.contextOf(hh, own.length ? own : mine, ts);
      const ease = easing(S, ts);
      const restsRecent = Math.max((S.restTimes || []).length, (S.day.rests || 0) + (oth.rests || 0));
      const pl = PO.plan({ level, typed: level === 3, breaks: (S.breaks || []).filter((t) => ts - t < U.HOUR).length, ease,
        freeOut: !!ctx.freeOut, restsToday: restsRecent }, c, hh, st, ts, key);
      if (pl.rest) {
        const hr = siteHist(S, site);
        hr.rests.push(ts);
        (S.restTimes = S.restTimes || []).push(ts);
        S.rest[site] = { until: ts + pl.rest * U.MIN, minutes: pl.rest, since: ts, why: pl.restWhy || '', tuneLimit: pl.tuneLimit, backLimit: pl.backLimit };
        S.day.rests = (S.day.rests || 0) + 1;
        S.meter = 0;
        out.block = { kind: 'rest', site, until: S.rest[site].until, minutes: pl.rest, why: pl.restWhy || '', tuneLimit: pl.tuneLimit, backLimit: pl.backLimit, fresh: true, ctx: c, rules: pl.rules };
        return out;
      }
      const acks = (S.acks[site] || []).length;
      const se = S.sess[site] || { driftSec: 0, scrollPx: 0 };
      const lv = pl.level;
      out.nudge = {
        level: lv, site, host: rec.host, ctx: c, plan: pl,
        countdown: lv >= 2 && !pl.soften ? WAITS[Math.min(prevHigh, 3)] : 0,
        ackCountdown: st.useWaits && lv >= 2 && acks > 0 && !pl.soften ? WAITS[Math.min(acks - 1, 3)] : 0,
        allowAck: pl.allowAck,
        overridesLeft: overridesLeft(S, st),
        nextOverrideAt: nextOverrideAt(S, st, ts),
        typed: lv === 3 || pl.typed,
        mins: Math.max(1, Math.round(se.driftSec / 60)),
        scrollPx: Math.round(se.scrollPx),
        overBudget
      };
      S.nudges.push({ ts, site, level: lv });
      S.day.nudges++;
      S.meter = ease ? 0 : limitSec * 0.5; // ignore it and the next one comes after half the limit (a full one while easing off)
    }
    out.meter = S.meter;
    return out;
  }

  // What the person chose. action: close | back | ack | keep | wrong | break
  // info: { latencySec, kind (of the nudge shown), pid }
  function applyAction(S, action, ts, site, st, info) {
    prune(S, ts);
    info = info || {};
    const limitSec = st.limitMin * 60, h = siteHist(S, site);
    switch (action) {
      case 'close': case 'back':
        S.meter = 0; S.day.stops++; delete S.sess[site];
        h.left = ts; h.tuned = []; delete S.watch[site];
        if (S.hops) delete S.hops[site];
        if (S.chain) delete S.chain[site];
        S.lastDrift = null; S.lastDriftTs = 0;
        return { ok: true };
      case 'ack':
        (S.acks[site] = S.acks[site] || []).push(ts);
        S.meter = Math.min(S.meter, limitSec * 0.5);
        if (info.latencySec !== undefined && info.latencySec !== null && info.latencySec <= PO.T.reflexSec) h.reflex.push(ts);
        S.watch[site] = { at: ts, n: 0, pid: info.pid || null, acked: true };
        return { ok: true };
      case 'keep': {
        if (S.overrides.length >= st.overridesPerHour) return { ok: false, reason: 'no overrides left this hour' };
        S.overrides.push(ts);
        const mins = keepMinutes(st, info); // the day's free time used up: 2 minutes (rule-free-time)
        S.snoozeUntil = ts + mins * U.MIN;
        delete S.watch[site]; // an open choice to continue, not a tune-out
        return { ok: true, until: S.snoozeUntil, left: overridesLeft(S, st), minutes: mins };
      }
      case 'wrong': {
        const w = (S.wrongs[site] = S.wrongs[site] || []);
        w.push(ts);
        const wd = S.wrongDay || (S.wrongDay = {}), day = U.dayKey(ts);
        wd[site] = wd[site] && wd[site].day >= day ? { day: wd[site].day, n: wd[site].n + 1 } : { day, n: 1 };
        // always learned from (by the caller); it buys quiet only while a "Keep going" is left (rule-wrong), and only
        // with free time left. Without either it works like "Got it": the meter goes to half, and if the feed scrolling
        // goes on, that is a tune-out. Only the first tap within the hour on a site buys quiet (10 minutes); a second
        // asks for a line of feedback instead (it once was 10, 20, 30, then 10, 5), and after two in a day the button is
        // gone on that site until midnight (wrongHidden), so it is neither a loop nor a way out. (User, 10 Nov 2026.)
        const quietMin = info.freeOut ? 0 : [10][w.length - 1] || 0;
        if (S.overrides.length >= st.overridesPerHour || !quietMin) {
          S.meter = Math.min(S.meter, limitSec * 0.5);
          S.watch[site] = { at: ts, n: 0, pid: info.pid || null, acked: true };
          return { ok: true, quiet: false, repeated: w.length >= 2, minutes: 0 };
        }
        S.overrides.push(ts);
        S.meter = 0;
        S.quietUntil[site] = ts + quietMin * U.MIN;
        delete S.watch[site];
        return { ok: true, quiet: true, repeated: w.length >= 2, left: overridesLeft(S, st), minutes: quietMin };
      }
      case 'break': {
        // a break is free time: none once the day's is used up
        if (info.freeOut) return { ok: false, reason: 'no free time left today' };
        // rule-break-budget: one free break an hour, taken from a nudge on a fresh site; any other costs a "Keep going"
        S.breaks = U.pruneTimes(S.breaks, ts - U.HOUR);
        const free = !!info.fresh && S.breaks.length < PO.T.breaksPerHour;
        if (!free) {
          if (S.overrides.length >= st.overridesPerHour) return { ok: false, reason: 'no overrides left this hour' };
          S.overrides.push(ts);
        }
        S.breaks.push(ts);
        S.meter = 0;
        delete S.watch[site];
        return { ok: true, spent: !free, left: overridesLeft(S, st) };
      }
    }
    return { ok: false, reason: 'unknown action' };
  }
  // left the site some other way within a few minutes of a nudge (navigated away, switched tab for good)
  function markLeft(S, site, ts) { const h = siteHist(S, site); h.left = ts; h.tuned = []; delete S.watch[site]; if (S.hops) delete S.hops[site]; if (S.chain) delete S.chain[site]; }
  function markShown(S, site, kind, ts) { const h = siteHist(S, site); h.lastKind = kind; h.shownAt = ts || h.shownAt || 0; }
  // A nudge that is ignored while the feed scrolling goes on is a tune-out too, not only one dismissed with "Got it".
  function watchNudge(S, site, pid, ts) { if (!S.watch) S.watch = {}; S.watch[site] = { at: ts, n: 0, vn: 0, pid: pid || null, acked: false }; }
  function markSoft(S, site, ts) { const h = siteHist(S, site), d = U.dayKey(ts); if (!h.soft || d > h.soft) h.soft = d; }
  // Pushback against 10x Blocker as a whole: pausing or loosening a rule right after a nudge. The
  // second one in a day starts easing off until 4 AM (rule-ease). Returns true when this one started it.
  // At most 2 easing days in any 7: being annoyed is real, but a soft day cannot become every day.
  const EASE_DAYS_PER_WEEK = 2;
  function notePushback(S, ts) {
    const key = U.dayKey(ts);
    S.pushes = (S.pushes || []).filter((t) => U.dayKey(t) >= key);
    S.pushes.push(ts);
    S.easeDays = (S.easeDays || []).filter((d) => ts - new Date(d + 'T12:00').getTime() < 7 * U.DAY);
    if (!(S.ease && S.ease >= key) && S.pushes.length >= EASE_AFTER && S.easeDays.length < EASE_DAYS_PER_WEEK) { S.ease = key; S.easeDays.push(key); return true; }
    return false;
  }
  function easing(S, ts) { return !!(S.ease && S.ease >= U.dayKey(ts)); }
  // How long a "Keep going" lasts: your setting, or 2 minutes once the day's free time is used up.
  function keepMinutes(st, info) { return info && info.freeOut ? 2 : st.snoozeMin; }
  // "Keep going anyway" on a closed site or a blocked one: spends a "Keep going" and opens it for that long. A closed
  // site's remaining closed time resumes afterwards.
  function liftBlock(S, site, ts, st, info) {
    prune(S, ts);
    if (S.overrides.length >= st.overridesPerHour) return { ok: false, reason: 'no overrides left this hour' };
    S.overrides.push(ts);
    const mins = keepMinutes(st, info);
    if (S.rest && S.rest[site]) S.rest[site].openUntil = ts + mins * U.MIN;
    S.snoozeUntil = ts + mins * U.MIN;
    return { ok: true, until: S.snoozeUntil, left: overridesLeft(S, st), minutes: mins };
  }

  // "That's wrong" tapped twice on this site today: the nudges there stop offering it until 4 AM
  function wrongHidden(S, site, ts) { const x = (S.wrongDay || {})[site]; return !!x && x.day >= U.dayKey(ts) && x.n >= 2; }
  return { ROLL_SECS, NOW_SECS, WAITS, TALK_HOLD, EASE_AFTER, EASE_DAYS_PER_WEEK, notePushback, easing, keepMinutes, newMeter, newDay, siteHist, rawOf, features, push, applyAction, markLeft, markShown, watchNudge, markSoft, liftBlock, resting, overridesLeft, nextOverrideAt, wrongHidden };
});
