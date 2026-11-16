/* 10x Blocker core: commitments, settings friction, pauses, and declared intents.
 *
 * The idea (commitment devices, "Ulysses contracts"): you set the rules while calm, and the version of you in the
 * middle of a scroll cannot quietly undo them.
 *  - Changes that make 10x Blocker STRICTER apply at once.
 *  - Changes that make it LAXER wait for a cooling-off period (at least 10 minutes, up to 24 hours: there is no
 *    "none", which used to make every later loosening instant after one 10-minute wait) and can be cancelled. The
 *    urge usually passes before the change lands.
 *  - A loosening asked for in the heat of the moment (within 15 minutes of a nudge or a rest, or while the meter is
 *    past half on a feed) waits at least HOT_MIN (an hour). That is when "buying time" happens; a calm change waits
 *    only the normal cooling-off.
 *  - Two short pauses (up to 15 minutes) per day are instant. Longer or extra pauses go through the cooling-off.
 *  - Resetting what it learned waits too (it is the biggest loosening there is); deleting all data does not, because
 *    deleting your data is a privacy right, but it keeps what you committed to (see background.js).
 *
 * Declared intents replace "turn the blocker off for legitimate use": one tap when you arrive says what the visit
 * is for. A planned break is respected and ends with a gentle stop instead of a guilt trip. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Commit = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  const PRESETS = {
    gentle: { limitMin: 8, budgetMin: 45, snoozeMin: 5, overridesPerHour: 3, cooloffMin: 10, useWaits: true, askIntent: true, askQuestions: true, youtubeHint: true, shieldAdult: true },
    standard: { limitMin: 5, budgetMin: 30, snoozeMin: 5, overridesPerHour: 2, cooloffMin: 10, useWaits: true, askIntent: true, askQuestions: true, youtubeHint: true, shieldAdult: true },
    strict: { limitMin: 3, budgetMin: 15, snoozeMin: 3, overridesPerHour: 1, cooloffMin: 10, useWaits: true, askIntent: true, askQuestions: true, youtubeHint: true, shieldAdult: true }
  };

  const SPEC = {
    limitMin: { def: 5, type: 'int', min: 2, max: 8, laxer: 'up' },
    strictness: { def: 'standard', type: 'enum', values: ['gentle', 'standard', 'strict'], laxer: 'down' },
    snoozeMin: { def: 5, type: 'int', min: 2, max: 5, laxer: 'up' },
    overridesPerHour: { def: 2, type: 'int', min: 1, max: 3, laxer: 'up' },
    budgetMin: { def: 30, type: 'int', min: 15, max: 45, laxer: 'up' },
    useWaits: { def: true, type: 'bool', laxer: 'off' },
    askIntent: { def: true, type: 'bool', laxer: 'off' },
    cooloffMin: { def: 10, type: 'enum', values: [10, 60, 1440], laxer: 'down' },
    askQuestions: { def: true, type: 'bool', laxer: 'off' },
    youtubeHint: { def: true, type: 'bool', laxer: 'off' },
    plan: { def: '', type: 'text', max: 140, laxer: 'none' },
    // sites you never want to drift on: adding one is instant, removing one waits out the cooling-off
    blockList: { def: [], type: 'list', max: 50, laxer: 'remove' },
    // the picture shield (shield.js): blur pictures and videos on adult sites, and posts a site itself marks NSFW
    shieldAdult: { def: true, type: 'bool', laxer: 'off' },
    // sites whose pictures you always want blurred: adding one is instant, removing one waits out the cooling-off
    blurList: { def: [], type: 'list', max: 50, laxer: 'remove' }
  };
  const HOT_MIN = 60;
  const QUICK_PAUSE = { maxMin: 15, perDay: 2 };
  // When the day's free time is used up, "Keep going" opens things for only this long (and always takes the typed
  // sentence), breaks are no longer offered, and a pause waits at least HOT_MIN.
  const OUT_KEEP_MIN = 2;
  const INTENT_MIN = { task: 30, browse: 30, dismiss: 30 };
  const BREAK_CHOICES = [5, 10, 15];

  function sanitize(key, v) {
    const s = SPEC[key];
    if (!s) return undefined;
    switch (s.type) {
      case 'int': { const n = Number(v); return Number.isFinite(n) ? U.clamp(Math.round(n), s.min, s.max) : s.def; }
      case 'enum': { const i = s.values.map(String).indexOf(String(v)); return i >= 0 ? s.values[i] : s.def; }
      case 'bool': return v === true || v === 'true' || v === 1;
      case 'text': return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, s.max);
      case 'list': {
        const arr = Array.isArray(v) ? v : String(v || '').split(/[\s,]+/);
        const out = [];
        for (const x of arr) {
          let h = String(x || '').trim().toLowerCase();
          if (!h) continue;
          try { if (/^[a-z]+:\/\//.test(h)) h = new URL(h).hostname; } catch (e) { continue; }
          h = h.replace(/^www\./, '').replace(/\/.*$/, '');
          if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) || out.indexOf(h) >= 0) continue;
          out.push(h);
          if (out.length >= s.max) break;
        }
        return out;
      }
    }
    return undefined;
  }
  function defaults() { const o = {}; for (const k in SPEC) o[k] = Array.isArray(SPEC[k].def) ? SPEC[k].def.slice() : SPEC[k].def; return o; }
  function clampSettings(s) { const o = defaults(); if (s) for (const k in SPEC) if (k in s) o[k] = sanitize(k, s[k]); return o; }
  // Is this site on your block list? (matches the site and any of its subdomains)
  const bareHost = (host) => String(host || '').toLowerCase().replace(/\.+$/, '').replace(/^www\./, ''); // "example.com." is the same site
  function onList(list, host) { const h = bareHost(host); return (list || []).find((b) => h === b || h.endsWith('.' + b)) || ''; }
  function blocked(C, host) { return onList(C.settings.blockList, host); }
  function blurred(C, host) { return onList(C.settings.blurList, host); }

  function isLaxer(key, from, to) {
    const s = SPEC[key];
    if (!s) return false;
    if (s.laxer === 'up') return to > from;
    if (s.laxer === 'down') return s.values ? s.values.indexOf(to) < s.values.indexOf(from) : to < from;
    if (s.laxer === 'off') return from === true && to === false;
    if (s.laxer === 'remove') return (from || []).some((x) => (to || []).indexOf(x) < 0);
    return false;
  }

  function newCommit() { return { settings: defaults(), pending: {}, pause: { until: 0, day: '', quick: 0, pending: null }, intents: {}, intentSkip: {}, offers: [], free: { day: '', used: 0, log: [] } }; }

  // ------------------------------------------------------------------ the day's free time
  // Every minute handed out outside the rules comes out of ONE daily allowance: your daily feed budget. That covers a
  // "Keep going", a break (planned, from the arrival bar or from a nudge), a pause, the quiet after "That's wrong",
  // "Show them", and opening a closed or blocked site. Each way out used to be limited on its own (two "Keep going"
  // an hour, four arrival bars an hour, two quick pauses a day...) while nothing added them up, so cheap ways out
  // could be stacked into hours. Once it is used up: no more breaks, "Keep going" is 2 typed minutes, a pause waits an
  // hour. It comes back at midnight. A grant that starts with any free time left is given in full.
  function freeOf(C, now) {
    const day = U.dayKey(now);
    if (!C.free || C.free.day !== day) C.free = { day, used: 0, log: [] };
    return C.free;
  }
  function freeAllowance(C) { return C.settings.budgetMin; }
  function freeLeft(C, now) { return Math.max(0, freeAllowance(C) - freeOf(C, now).used); }
  function spendFree(C, minutes, now, what) {
    const f = freeOf(C, now), m = Math.max(0, Math.round(Number(minutes) || 0));
    if (!m) return f.used;
    f.used += m; f.log.push([now, what || '', m]); f.log = f.log.slice(-40);
    return f.used;
  }
  // a planned break (from the popup, the arrival bar or a nudge): only with free time left, and it is spent at once
  function startBreak(C, site, minutes, now, what) {
    if (!site) return { ok: false, reason: 'site' };
    const left = freeLeft(C, now);
    // only a length that fits in what is left (the 5-minute one while any is left)
    if (left <= 0 || (Number(minutes) || 5) > Math.max(5, left)) return { ok: false, reason: 'free', left };
    const it = setIntent(C, site, 'break', now, minutes);
    spendFree(C, it.mins, now, what || 'break');
    return { ok: true, intent: it, left: freeLeft(C, now) };
  }

  // How long a loosening waits: the cooling-off in force, and at least HOT_MIN when it is asked for in the heat of the
  // moment (opts.hot, worked out by the caller from recent nudges, rests and the meter).
  function waitMs(C, opts) { return Math.max(C.settings.cooloffMin * U.MIN, opts && opts.hot ? HOT_MIN * U.MIN : 0); }

  function applyPreset(C, mode, explicit) {
    const p = PRESETS[mode];
    if (!p) return;
    for (const k of Object.keys(p)) {
      if (explicit && k in explicit) continue;
      C.settings[k] = p[k];
      delete C.pending[k];
    }
  }

  // Returns { applied: [keys], delayed: [{key, value, applyAt, hot}] }
  function propose(C, patch, now, opts) {
    const out = { applied: [], delayed: [] }, hot = !!(opts && opts.hot);
    for (const key of Object.keys(patch || {})) {
      if (!SPEC[key]) continue;
      const to = sanitize(key, patch[key]), from = C.settings[key];
      const wait = waitMs(C, opts);
      if (SPEC[key].type === 'list') {
        // additions apply now; removals wait out the cooling-off
        const prevPend = C.pending[key] && Array.isArray(C.pending[key].remove) ? C.pending[key].remove : [];
        const prevBySite = (C.pending[key] && C.pending[key].bySite) || {};
        const added = to.filter((x) => from.indexOf(x) < 0);
        const newlyRemoved = from.filter((x) => to.indexOf(x) < 0 && prevPend.indexOf(x) < 0);
        if (added.length) { C.settings[key] = from.concat(added).slice(0, SPEC[key].max); out.applied.push(key); }
        const keptPend = prevPend.filter((x) => to.indexOf(x) < 0 || (added.length > 0 && !newlyRemoved.length && added.indexOf(x) < 0));
        const allRemoved = keptPend.concat(newlyRemoved);
        if (allRemoved.length && wait > 0) {
          const bySite = {};
          for (const s of allRemoved) bySite[s] = prevBySite[s] && newlyRemoved.indexOf(s) < 0 && (!hot || (C.pending[key] && C.pending[key].hot)) ? prevBySite[s] : now + wait;
          const applyAt = Math.min(...Object.values(bySite));
          const isHot = hot || !!(C.pending[key] && C.pending[key].hot && keptPend.length);
          C.pending[key] = { remove: allRemoved, bySite, value: allRemoved.join(', '), applyAt, hot: isHot };
          if (newlyRemoved.length) out.delayed.push({ key, value: allRemoved, applyAt: bySite[newlyRemoved[0]], hot: isHot });
        } else if (newlyRemoved.length) {
          C.settings[key] = C.settings[key].filter((x) => newlyRemoved.indexOf(x) < 0);
          if (!added.length) out.applied.push(key);
          delete C.pending[key];
        } else if (!allRemoved.length) {
          delete C.pending[key];
        }
        continue;
      }
      if (to === from) { delete C.pending[key]; continue; }
      if (isLaxer(key, from, to) && wait > 0) {
        const prev = C.pending[key];
        const applyAt = prev && prev.value === to && (!hot || prev.hot) ? prev.applyAt : now + wait;
        const isHot = hot || !!(prev && prev.value === to && prev.hot);
        C.pending[key] = { value: to, applyAt, hot: isHot };
        out.delayed.push({ key, value: to, applyAt, hot: isHot });
      } else {
        C.settings[key] = to; delete C.pending[key]; out.applied.push(key);
        if (key === 'strictness') applyPreset(C, to, patch);
      }
    }
    return out;
  }
  function cancel(C, key) { if (key === 'pause') C.pause.pending = null; else delete C.pending[key]; }
  // Forgetting what 10x Blocker learned about a site where you drift makes it laxer, so it waits out the cooling-off
  // like a setting. Returns the time it will apply (0 = now).
  function proposeForget(C, site, now, opts) {
    const wait = waitMs(C, opts);
    if (wait <= 0) return 0;
    C.pending['forget:' + site] = { forget: site, value: 'forget ' + site, applyAt: now + wait, hot: !!(opts && opts.hot) };
    return now + wait;
  }
  // Resetting everything it learned (every site you drift on, every nudge result) waits the same way.
  function proposeReset(C, now, opts) {
    const wait = waitMs(C, opts);
    if (wait <= 0) return 0;
    C.pending.reset = { reset: true, value: 'reset what it learned', applyAt: now + wait, hot: !!(opts && opts.hot) };
    return now + wait;
  }

  function tick(C, now) {
    const applied = [];
    for (const key of Object.keys(C.pending)) {
      if (C.pending[key].applyAt > now) continue;
      if (C.pending[key].forget || C.pending[key].reset) { /* the caller forgets the site, or resets (see background.js) */ }
      else if (Array.isArray(C.pending[key].remove)) {
        const pk = C.pending[key], by = pk.bySite || {};
        const minBy = Object.keys(by).length ? Math.min(...Object.values(by)) : pk.applyAt;
        const due = pk.applyAt < minBy ? pk.remove.slice() : pk.remove.filter((x) => (by[x] || pk.applyAt) <= now);
        if (!due.length) continue;
        C.settings[key] = (C.settings[key] || []).filter((x) => due.indexOf(x) < 0);
        const left = pk.remove.filter((x) => due.indexOf(x) < 0);
        if (left.length) {
          for (const d of due) delete by[d];
          pk.remove = left; pk.value = left.join(', ');
          pk.applyAt = Math.min(...left.map((x) => by[x] || pk.applyAt));
          applied.push(key);
          continue;
        }
      } else {
        C.settings[key] = C.pending[key].value;
        if (key === 'strictness') applyPreset(C, C.settings[key], C.pending);
      }
      delete C.pending[key]; applied.push(key);
    }
    const pp = C.pause.pending;
    if (pp && pp.applyAt <= now) { C.pause.until = now + pp.minutes * U.MIN; C.pause.pending = null; applied.push('pause'); spendFree(C, pp.minutes, now, 'pause'); }
    for (const site of Object.keys(C.intents)) {
      const skips = (C.intentSkip && C.intentSkip[site]) || 0;
      if (C.intents[site].until + (skips >= 3 ? U.DAY : U.HOUR) < now) delete C.intents[site];
    }
    C.offers = U.pruneTimes(C.offers, now - U.HOUR);
    return applied;
  }

  // minutes: 15, 60, 240 or 'tomorrow'. The two quick pauses a day stay instant even in the heat of the moment: they
  // are the small, bounded way out that keeps the bigger ones (disabling or removing the extension) unattractive.
  function requestPause(C, minutes, now, opts) {
    const day = U.dayKey(now);
    if (C.pause.day !== day) { C.pause.day = day; C.pause.quick = 0; }
    let mins = minutes;
    if (minutes === 'tomorrow') { const d = new Date(now); d.setHours(24, 0, 0, 0); mins = Math.ceil((d.getTime() - now) / U.MIN); }
    mins = U.clamp(Number(mins) || 15, 1, 24 * 60);
    const out = freeLeft(C, now) <= 0;
    if (!out && mins <= QUICK_PAUSE.maxMin && C.pause.quick < QUICK_PAUSE.perDay) {
      C.pause.quick++; C.pause.until = Math.max(C.pause.until, now + mins * U.MIN);
      spendFree(C, mins, now, 'pause');
      return { now: true, until: C.pause.until, quickLeft: QUICK_PAUSE.perDay - C.pause.quick };
    }
    // Out of free time: a pause waits an hour, then two, then four... Asking again every time the last one ended would
    // otherwise still give 15 minutes in every 75, all day.
    let wait = waitMs(C, opts);
    if (out) { const f = freeOf(C, now), k = f.outPauses || 0; f.outPauses = k + 1; wait = Math.max(wait, HOT_MIN * U.MIN * Math.pow(2, k)); }
    if (wait <= 0) { C.pause.until = Math.max(C.pause.until, now + mins * U.MIN); return { now: true, until: C.pause.until, quickLeft: QUICK_PAUSE.perDay - C.pause.quick }; }
    const hot = !!(opts && opts.hot);
    C.pause.pending = { minutes: mins, applyAt: now + wait, hot };
    return { now: false, applyAt: now + wait, minutes: mins, hot, out };
  }
  function resume(C) { C.pause.until = 0; C.pause.pending = null; }
  function isPaused(C, now) { return now < C.pause.until; }
  function quickPausesLeft(C, now) { return C.pause.day === U.dayKey(now) ? QUICK_PAUSE.perDay - C.pause.quick : QUICK_PAUSE.perDay; }

  // kind: 'task' (here for one thing), 'break' (minutes 5/10/15), 'browse' (just browsing), 'dismiss'
  function setIntent(C, site, kind, now, minutes) {
    if (!site) return null;
    if (kind !== 'dismiss' && C.intentSkip) delete C.intentSkip[site];
    const mins = kind === 'break' ? (BREAK_CHOICES.indexOf(Number(minutes)) >= 0 ? Number(minutes) : 5) : INTENT_MIN[kind] || 30;
    C.intents[site] = { kind, since: now, until: now + mins * U.MIN, mins, extended: false, over: false };
    return C.intents[site];
  }
  function intentOf(C, site, now) {
    const it = C.intents[site];
    if (!it) return null;
    if (it.kind === 'break') return it; // a finished break stays visible until it has been answered
    return now < it.until ? it : null;
  }
  function breakOver(C, site, now) { const it = C.intents[site]; return !!it && it.kind === 'break' && !it.over && now >= it.until; }
  function endBreak(C, site, how, now) {
    const it = C.intents[site];
    if (!it || it.kind !== 'break') return false;
    // the 2 extra minutes are free time too, and only while some is left
    if (how === 'extend' && !it.extended) {
      if (freeLeft(C, now) <= 0) return false; // none left: nothing changes, and the caller says why
      it.extended = true; it.until = now + 2 * U.MIN; spendFree(C, 2, now, 'break'); return true;
    }
    it.over = true; it.until = now; it.kind = how === 'browse' ? 'browse' : 'dismiss';
    return true;
  }
  // Offer the one-tap "what's this visit for?" question on a site that might turn into a feed.
  // If dismissed or ignored 3 times in a row on a site, back off for a day there so it doesn't nag.
  function shouldOfferIntent(C, site, risky, now) {
    if (!C.settings.askIntent || !site || !risky) return false;
    const it = C.intents[site];
    const skips = (C.intentSkip && C.intentSkip[site]) || 0;
    if (it && now < (skips >= 3 ? it.since + U.DAY : it.until + 30 * U.MIN)) return false;
    C.offers = U.pruneTimes(C.offers, now - U.HOUR);
    return C.offers.length < 4;
  }
  function recordOffer(C, site, now) {
    C.offers.push(now);
    const sk = C.intentSkip || (C.intentSkip = {});
    const next = (sk[site] || 0) + 1;
    if (!C.intents[site] || C.intents[site].until <= now) setIntent(C, site, 'dismiss', now);
    sk[site] = next;
  }

  return { PRESETS, SPEC, HOT_MIN, QUICK_PAUSE, OUT_KEEP_MIN, BREAK_CHOICES, sanitize, defaults, clampSettings, blocked, blurred, bareHost, isLaxer, newCommit, applyPreset, propose, proposeForget, proposeReset, cancel, tick,
    freeLeft, freeAllowance, spendFree, startBreak,
    requestPause, resume, isPaused, quickPausesLeft, setIntent, intentOf, breakOver, endBreak, shouldOfferIntent, recordOffer };
});
