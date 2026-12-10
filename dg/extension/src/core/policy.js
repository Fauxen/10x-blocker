/* 10x Blocker core: the response map.
 *
 * The same nudge lands differently depending on the situation and on what the person did the last time. This file
 * holds that knowledge as data, and the extension runs on it:
 *   situations   what 10x Blocker can recognise (an endless feed, video after video, work that looks like a feed...)
 *   contexts     the six coarse cases it learns in: scroll feed or video, crossed with fresh, habituated, came back
 *   nudges and blocks   everything it can do, from a corner card to a rest block
 *   responses    the ten things a person can do next, told apart by behaviour rather than by which button was tapped
 *   rules        what happens next after each response
 *   beliefs      what to try first in each context, before anyone's own results exist
 *   evidence     what the v0.4 tester logs showed, and the research behind each choice
 * tools/map-export.js renders the same data as an Obsidian vault and an interactive graph. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./util.js') : root.DG.Util);
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Policy = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (U) {
  'use strict';

  // ------------------------------------------------------------------ contexts (what learning is keyed by)
  const MEDIA = ['feed', 'video'];
  const STATES = ['fresh', 'habituated', 'back'];
  const contextId = (medium, state) => Math.max(0, MEDIA.indexOf(medium)) * 3 + Math.max(0, STATES.indexOf(state));
  const CONTEXTS = [];
  MEDIA.forEach((m) => STATES.forEach((s) => CONTEXTS.push({ id: contextId(m, s), medium: m, state: s, key: m + '/' + s, node: 'ctx-' + m + '-' + s })));

  const T = {
    reflexSec: 3,          // a dismissal this fast is a reflex, not a decision
    habituatedHours: 3,    // a tune-out on a site keeps it "habituated" this long, unless the person leaves on a nudge
    backMin: 30,           // drifting again on a site within this long of leaving it on a nudge = "came back"
    restAfterBacks: 2,     // came back this many times within an hour: the site rests
    restAfterTunes: 3,     // or tuned nudges out this many times within an hour
    restMin: [10, 20, 30], // rest lengths, growing with repeats in a day (weak lockout, GoalKeeper)
    keepAfterAckSec: 60,   // a nudge ignored or dismissed, then more feed scrolling within this long, is a tune-out
    typedAfterTunes: 2,    // tuned out this many times on a site (within habituatedHours): "Keep going" needs typing
    leaveSec: 60,          // away from a site this long after a nudge counts as leaving; a quicker return does not
    returnSec: 10,         // drifting again this soon after leaving on a nudge is a return (in-flight windows aside)
    breaksPerHour: 1       // breaks taken from a nudge that cost nothing; more cost a "Keep going" 
  };

  // ------------------------------------------------------------------ responses (classified by behaviour)
  // reward: what the nudge chooser learns from it (null = not scored: a detection error is not a nudge failure)
  const RESPONSES = {
    left: { node: 'resp-left', reward: 1 },
    settled: { node: 'resp-settled', reward: 0.75 },
    leftLater: { node: 'resp-left-later', reward: 0.5 },
    break: { node: 'resp-break', reward: 0.5 },
    cameBack: { node: 'resp-came-back', reward: 0.25 },
    movedFeed: { node: 'resp-moved-feed', reward: 0.25 },
    keptGoing: { node: 'resp-kept-going', reward: 0 },
    tunedOut: { node: 'resp-tuned-out', reward: 0 },
    pushedBack: { node: 'resp-pushed-back', reward: 0 },
    wrong: { node: 'resp-wrong', reward: null }
  };

  // o: { action, latencySec, leftSec (seconds from the nudge to leaving the site, or null), back10, movedFeed,
  //      keptScrolling (more feed scrolling after "Got it" or no answer), settledShare (share of later windows on
  //      that tab that no longer looked like a feed), paused, loosened }
  function classify(o) {
    if (o.action === 'wrong') return 'wrong';
    if (o.paused || o.loosened) return 'pushedBack';
    if (o.action === 'break') return 'break';
    if (o.action === 'keep') return 'keptGoing';
    const left = o.leftSec !== null && o.leftSec !== undefined;
    if (left && o.back10) return 'cameBack';
    if (left && o.movedFeed) return 'movedFeed';
    if (left && o.leftSec <= 90) return 'left';
    if (left) return 'leftLater';
    if (o.keptScrolling) return 'tunedOut';
    if ((o.settledShare || 0) >= 0.7) return 'settled';
    if (o.action === 'ack' && o.latencySec !== null && o.latencySec <= T.reflexSec) return 'tunedOut';
    if (!o.action) return 'tunedOut'; // no answer and still there
    return 'settled';
  }
  const rewardOf = (resp) => (RESPONSES[resp] ? RESPONSES[resp].reward : null);

  // ------------------------------------------------------------------ per-site memory of how nudges went
  function newSiteHist() { return { tuned: [], reflex: [], left: 0, backs: [], lastKind: '', rests: [], soft: '' }; }
  function pruneHist(h, now) {
    h.tuned = U.pruneTimes(h.tuned, now - T.habituatedHours * U.HOUR);
    h.reflex = U.pruneTimes(h.reflex, now - U.HOUR);
    h.backs = U.pruneTimes(h.backs, now - U.HOUR);
    h.rests = U.pruneTimes(h.rests, now - 12 * U.HOUR);
  }
  function stateOf(h, now) {
    if (!h) return 'fresh';
    if (h.left && now - h.left <= T.backMin * U.MIN) return 'back';
    const lastTune = h.tuned.length ? h.tuned[h.tuned.length - 1] : 0;
    if (lastTune && now - lastTune <= T.habituatedHours * U.HOUR && !(h.left > lastTune)) return 'habituated';
    return 'fresh';
  }
  // video if a video was playing for most of the last minute on that tab
  function mediumOf(wins) {
    if (!wins || !wins.length) return 'feed';
    const v = wins.filter((w) => (w.videoSecs || 0) >= 3).length;
    return v / wins.length >= 0.5 ? 'video' : 'feed';
  }
  function contextOf(h, wins, now) {
    const medium = mediumOf(wins), state = stateOf(h, now);
    return { id: contextId(medium, state), medium, state, key: medium + '/' + state };
  }

  // What the response map says about the nudge the meter wants to show.
  // base: { level, typed, breaks (taken from nudges in the last hour) }  st: settings  h: site history  ctx: contextOf(...)
  function plan(base, ctx, h, st, now, day) {
    const p = { level: base.level, allowAck: true, excludeKinds: [], requireAfter: false, typed: !!base.typed,
      excludePrimary: [], noBreakChip: false, soften: false, rest: 0, rules: [] };
    if (ctx.state !== 'fresh') {
      p.allowAck = false; p.rules.push('rule-no-free-dismiss');
      p.level = Math.max(2, p.level);
    }
    if (ctx.state === 'habituated') {
      if (h && h.lastKind) p.excludeKinds.push(h.lastKind);
      p.requireAfter = true;
      p.rules.push('rule-switch');
    }
    const typedTunes = st && st.strictness === 'gentle' ? T.typedAfterTunes + 1 : T.typedAfterTunes;
    if (h && h.tuned.length >= typedTunes) { p.typed = true; p.rules.push('rule-typed'); }
    // a break is offered as a way out only on a fresh site, and only once an hour (rule-break-budget)
    if (ctx.state !== 'fresh' || (base.breaks || 0) >= T.breaksPerHour) { p.excludePrimary.push('break'); p.noBreakChip = true; p.rules.push('rule-break-budget'); }
    if (ctx.state === 'back') p.rules.push('rule-relapse');
    const lastRest = h && h.rests.length ? h.rests[h.rests.length - 1] : 0;
    const tunesHour = h ? h.tuned.filter((t) => now - t <= U.HOUR).length : 0;
    const restTunes = st && st.strictness === 'strict' ? 2 : st && st.strictness === 'gentle' ? 4 : T.restAfterTunes;
    const restBacks = st && st.strictness === 'gentle' ? 3 : T.restAfterBacks;
    const cameBack = !!h && ctx.state === 'back' && h.backs.length >= restBacks && (!lastRest || h.backs.some((t) => t > lastRest));
    const overTuned = !!h && tunesHour >= restTunes && (!lastRest || h.tuned.some((t) => t > lastRest));
    if (h && (cameBack || overTuned)) {
      // the length grows with closures today on ANY site, so hopping from one feed to the next does not start each one
      // again at 10 minutes
      p.rest = T.restMin[Math.min(T.restMin.length - 1, Math.max(h.rests.length, base.restsToday || 0))];
      p.restWhy = cameBack ? 'back' : 'tuned'; // the closed screen says which, instead of "one or the other"
      p.tuneLimit = restTunes;
      p.backLimit = restBacks;
      p.rules.push('rule-rest');
    }
    if (h && h.soft && h.soft >= day) { p.soften = true; p.rules.push('rule-soften'); }
    // Easing off (rule-ease): pushback twice today, anywhere, and every nudge for the rest of the day is gentler: the
    // warm voice, no waits, no typed sentence, a free "Got it", and never above level 2. Nudges still come, and a site
    // you keep returning to still closes for a while (easing used to cancel that too, which made it worth faking).
    if (base.ease) {
      p.soften = true; p.typed = false; p.allowAck = true; p.level = Math.min(p.level, 2);
      p.rules = p.rules.filter((r) => r !== 'rule-typed' && r !== 'rule-no-free-dismiss').concat(['rule-ease']);
    }
    // The day's free time used up (rule-free-time): no break as a way out, no free "Got it", and "Keep going" takes the typed sentence.
    if (base.freeOut) {
      p.typed = true; p.allowAck = false; p.noBreakChip = true;
      if (p.excludePrimary.indexOf('break') < 0) p.excludePrimary.push('break');
      p.rules.push('rule-free-time');
    }
    return p;
  }

  // ------------------------------------------------------------------ starting beliefs per context
  // Mean chance that a nudge carrying this gene value ends in leaving (or settling), before any results exist.
  // Worth BELIEF_ESS nudges; they fade as the network's results for the context arrive and are swamped by your own.
  // Where the tester logs or the research speak, the note in the map says so; the rest are deliberately neutral.
  const BELIEF_ESS = 4;
  const NEUTRAL = { kind: { card: 0.3, mirror: 0.3, intent: 0.3, breath: 0.3, future: 0.3 }, tone: { warm: 0.3, plain: 0.3, direct: 0.27 },
    delay: { 0: 0.3, 3: 0.3, 6: 0.27 }, primary: { close: 0.3, back: 0.33, break: 0.27 }, after: { none: 0.3, grey: 0.3, blur: 0.3 } };
  const BELIEFS = {
    'feed/fresh': {},
    'feed/habituated': { kind: { card: 0.12, breath: 0.33 }, after: { none: 0.1, grey: 0.33, blur: 0.33 }, delay: { 0: 0.22, 3: 0.3, 6: 0.3 } },
    'feed/back': { kind: { card: 0.15, intent: 0.33 }, primary: { back: 0.4, break: 0.2 }, after: { none: 0.2, blur: 0.33 } },
    'video/fresh': { kind: { mirror: 0.22 }, after: { blur: 0.35, grey: 0.27 } },
    'video/habituated': { kind: { card: 0.12, mirror: 0.2, breath: 0.33 }, after: { none: 0.1, blur: 0.36, grey: 0.3 } },
    'video/back': { kind: { card: 0.15, mirror: 0.2, intent: 0.33 }, primary: { back: 0.4, break: 0.2 }, after: { none: 0.2, blur: 0.35 } }
  };
  // -> { 'kind:card': [a, b], ... } pseudo-counts for one context
  function beliefs(ctxIdOrKey) {
    const key = typeof ctxIdOrKey === 'number' ? (CONTEXTS[ctxIdOrKey] || CONTEXTS[0]).key : ctxIdOrKey;
    const over = BELIEFS[key] || {}, out = {};
    for (const g of Object.keys(NEUTRAL)) {
      for (const v of Object.keys(NEUTRAL[g])) {
        const m = over[g] && over[g][v] !== undefined ? over[g][v] : NEUTRAL[g][v];
        out[g + ':' + v] = [m * BELIEF_ESS, (1 - m) * BELIEF_ESS];
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ the map itself
  // type: situation | context | intervention | response | rule | evidence | reference
  // links: ids of related nodes (rendered as [[links]]); group (interventions): message, after, exit, friction, block, commitment
  const N = [];
  const add = (type, id, title, short, body, links, extra) => N.push(Object.assign({ type, id, title, short, body, links: links || [] }, extra || {}));

  // ---- situations
  add('situation', 'sit-scroll-feed', 'Endless feed of posts', 'Cards flowing past, new ones loading, little to read.',
    'Reddit, X, Instagram, Facebook, LinkedIn and every feed nobody listed. Seen from page shape: several card-like items on screen, much of it pictures, little text, new items appearing while you scroll. It becomes a feed context; the first nudge is a corner card, a repeat dims the page.',
    ['ctx-feed-fresh', 'int-card', 'int-lock', 'ev-detector', 'ref-onesec']);
  add('situation', 'sit-short-video', 'Short-video feed', 'Shorts, Reels, TikTok: one clip after another.',
    'Mostly video, one item at a time, a new one every few seconds. Because a video plays most of the time it counts as a video context, so the lock also pauses the clip, and "blur" hides what comes next.',
    ['ctx-video-fresh', 'int-after-blur', 'int-lock']);
  add('situation', 'sit-image-grid', 'Image grid', 'Pinterest, image search, shopping thumbnails.',
    'A grid of pictures scores as a feed, and for most people it is one. For someone doing design work it is not: one "That\'s wrong" teaches that, per site.',
    ['ctx-feed-fresh', 'int-wrong', 'rule-wrong', 'ev-work-lookalike']);
  add('situation', 'sit-video-hopping', 'Video after video', 'Home page, sidebar, autoplay: the rabbit hole.',
    'The video itself may be fine; the hopping is the problem. Recommendations and autoplay are what people say take control away, so the "blur" after-effect hides recommendations instead of fighting each video.',
    ['ctx-video-fresh', 'int-after-blur', 'ref-lukoff2021', 'ev-video']);
  add('situation', 'sit-long-video', 'One long video', 'A lecture and a film look the same to page shape.',
    'A playing video fills the screen whatever it is, so page shape alone flagged about half of the tester\'s video minutes. The video\'s category word (Education, Gaming...), your answers about the site and the time of day decide. Expect a few "That\'s wrong" on lectures that have no category.',
    ['ctx-video-fresh', 'ev-video', 'int-wrong']);
  add('situation', 'sit-news', 'News scroll', 'Headline after headline, refreshing for more.',
    'News pages often carry more text than social feeds, which lowers their score; the day-one site leanings and your own answers make up the difference.',
    ['ctx-feed-fresh', 'int-mirror']);
  add('situation', 'sit-shopping', 'Shopping browse', 'Product grid after product grid.',
    'Looks like an image grid. "What did you come for?" fits it well: a purchase has an end, browsing does not.',
    ['ctx-feed-fresh', 'int-intent']);
  add('situation', 'sit-work-lookalike', 'Work that looks like a feed', 'PDF previews, notebooks, AI chats, search results.',
    'Overleaf\'s preview and notebook tools render as a run of similar picture-like blocks; chat transcripts repeat. Day-one site leanings cover the big tools, and on a site that is not a known feed one "That\'s wrong" is enough.',
    ['int-wrong', 'rule-wrong', 'ev-work-lookalike', 'ev-wrong']);
  add('situation', 'sit-planned-break', 'A planned break', 'You said "a 10-minute break" on arrival.',
    'Left completely alone until it ends, then one card says the break is over, with one 2-minute extension. Break time is counted separately from drift.',
    ['int-arrival', 'int-break-over', 'rule-break']);
  add('situation', 'sit-one-thing', 'Came for one thing', 'You said "one specific thing" on arrival.',
    'The meter fills twice as fast, because a feed is exactly what you said you would avoid. The nudge reminds you what the visit was for.',
    ['int-arrival', 'int-intent', 'ref-gollwitzer']);
  add('situation', 'sit-over-budget', 'Over the daily budget', 'More feed time today than you allowed yourself.',
    'The meter fills 1.5 times faster and a repeat nudge asks you to type why you are continuing.',
    ['int-typed', 'int-budget-line', 'ref-allcott']);
  add('situation', 'sit-late-night', 'Late at night', 'Some people drift more after dark.',
    'The time of day is one of the things learned per person (night, morning, midday, afternoon, evening, late evening). If late evenings are when you drift, nudges come a little sooner then.',
    ['rule-fade']);
  add('situation', 'sit-relapse', 'Back right after leaving', 'You closed it, and 10 minutes later you are back.',
    'In the tester logs this happened after 5 of 12 closes. It is its own context: no free dismiss, "Back to ..." first, and a second return within the hour makes the site rest.',
    ['ctx-feed-back', 'ctx-video-back', 'ev-came-back', 'rule-relapse', 'int-rest']);
  add('situation', 'sit-tuned-out', 'Tuning nudges out', '"Got it" in two seconds, or no answer at all, then more scrolling.',
    'The nudge stopped being read. In the tester logs it took two days. It is its own context: a different kind of nudge, at level 2, without the free dismiss, and the page changes if you stay.',
    ['ctx-feed-habituated', 'ctx-video-habituated', 'ev-reflex', 'ev-wore-out', 'rule-switch']);
  add('situation', 'sit-blocklist', 'A site on your own block list', 'Sites you never want to drift on.',
    'Blocked outright, with a way back to work. Opening one anyway costs a "Keep going" and a typed reason; taking a site off the list waits out your cooling-off.',
    ['int-block-list', 'int-cooloff', 'int-typed']);
  add('situation', 'sit-chat', 'Chatting or writing', 'DMs on a feed site, WhatsApp Web, Discord, email, or typing into any text box.',
    'A message list full of avatars looks like a feed to the page-shape model. Talking is not drifting: no nudge, no question, and a resting site stays open on its messaging pages.',
    ['rule-talk']);
  add('situation', 'sit-adult', 'Adult pictures', 'An adult site, or a post a site marks NSFW.',
    'Recognised in the browser from the site\'s own rating tags and its name; nothing about it is sent. Sites you list in Settings or from the popup are blurred the same way.',
    ['int-shield']);

  // ---- contexts
  const ctxBody = {
    'feed/fresh': ['Scroll feed, fresh', 'A feed, and nothing unusual on this site recently.', 'The default. First nudge in an hour: a corner card; a repeat: the page dims. All nudge kinds are open; the chooser starts neutral and learns from you.', ['sit-scroll-feed', 'sit-image-grid', 'sit-news', 'sit-shopping', 'int-card', 'int-lock', 'resp-tuned-out', 'resp-left']],
    'feed/habituated': ['Scroll feed, habituated', 'A nudge here was dismissed or ignored and the scrolling went on.', 'No "Got it": you leave, or spend a "Keep going". Level 2 at least, never the kind of nudge you just tuned out, and the page greys or blurs if you stay. A third tune-out within the hour rests the site. Check-in cards start with a low belief here: the tester\'s wore out in two days.', ['sit-tuned-out', 'rule-switch', 'int-breath', 'int-after-grey', 'int-after-blur', 'ev-wore-out', 'ref-anderson2015']],
    'feed/back': ['Scroll feed, came back', 'Back on this site within 30 minutes of leaving it on a nudge.', 'No free dismiss; "Back to ..." is favoured; a second return within the hour makes the site rest for 10 minutes (then 20, then 30).', ['sit-relapse', 'rule-relapse', 'int-back', 'int-rest', 'ev-came-back']],
    'video/fresh': ['Video, fresh', 'A video playing for most of the last minute; nothing unusual recently.', 'Single videos are a judgment call, so the first nudge is gentle. "Blur" hides the recommendations rather than the video.', ['sit-long-video', 'sit-video-hopping', 'sit-short-video', 'int-after-blur', 'ref-lukoff2021']],
    'video/habituated': ['Video, habituated', 'A nudge on this video site was dismissed and watching went on.', 'Pauses the video (level 2), drops the free dismiss and the kind you tuned out, and hides what plays next if you stay.', ['sit-tuned-out', 'rule-switch', 'int-after-blur', 'int-lock']],
    'video/back': ['Video, came back', 'Back on the video site within 30 minutes of leaving it on a nudge.', 'Like the feed version: "Back to ..." first, and a second return within the hour rests the site.', ['sit-relapse', 'rule-relapse', 'int-rest', 'int-back']]
  };
  CONTEXTS.forEach((c) => { const b = ctxBody[c.key]; add('context', c.node, b[0], b[1], b[2], b[3], { ctx: c.id, key: c.key }); });

  // ---- nudges and blocks
  add('intervention', 'int-card', 'Check-in card', '"9 minutes of scrolling" with your time on the feed.', 'The plain nudge. Works as a first nudge; wears out fastest when repeated (tester: closes fell to 0-1 a day after two days).', ['ev-wore-out', 'ev-lock', 'ctx-feed-fresh'], { group: 'message', gene: 'kind:card' });
  add('intervention', 'int-mirror', 'Your numbers', '"21 screens in 6 minutes": the scroll made visible.', 'Self-monitoring: the distance you scrolled, in screens and metres. Needs scrolling to say anything, so it starts lower on video.', ['ref-lyngs2019', 'sit-news'], { group: 'message', gene: 'kind:mirror' });
  add('intervention', 'int-intent', 'What did you come for?', 'Three chips: got it, this is a break, nothing really.', 'Turns the nudge into a one-tap question about purpose. "This is a break" starts a 5-minute planned break; the other two end the visit.', ['sit-shopping', 'sit-one-thing', 'ref-gollwitzer', 'ctx-feed-back'], { group: 'message', gene: 'kind:intent' });
  add('intervention', 'int-breath', 'One breath', 'A 5-second breathing circle before the other buttons work.', 'A built-in pause: the delay that made one sec work, without a lecture. Starts with a higher belief where nudges have been tuned out, because it cannot be dismissed in two seconds.', ['ref-onesec', 'ctx-feed-habituated'], { group: 'message', gene: 'kind:breath' });
  add('intervention', 'int-future', 'Future you', '"You, an hour from now: glad you kept scrolling?"', 'Asks you to judge the next stretch of time instead of the last one.', [], { group: 'message', gene: 'kind:future' });
  add('intervention', 'int-tone', 'Tone: warm, plain or direct', 'The same nudge in three voices.', 'Never shaming. Controlling language triggers reactance, so after a pushback the warm voice is used on that site for the rest of the day.', ['ref-steindl', 'rule-soften'], { group: 'message', gene: 'tone' });
  add('intervention', 'int-delay', 'Delay on the other buttons', '0, 3 or 6 seconds before "Got it" and "Keep going" work.', 'The healthy button never waits. The others can, which is the friction that one sec found works.', ['ref-onesec'], { group: 'friction', gene: 'delay' });
  add('intervention', 'int-after-grey', 'Colour off', 'If you stay, the page turns grey for a while.', 'A soft block: everything still works, it is just less rewarding. Lasts until you leave the site for 5 minutes, at most 20 minutes.', ['ref-holte2023', 'ctx-feed-habituated'], { group: 'after', gene: 'after:grey' });
  add('intervention', 'int-after-blur', 'Blur what is next', 'If you stay, new posts and recommendations blur as they appear.', 'Targets the mechanism instead of the page: the next post, the sidebar of recommendations. What you came for stays readable.', ['ref-lyngs2020', 'ref-lukoff2021', 'sit-video-hopping'], { group: 'after', gene: 'after:blur' });
  add('intervention', 'int-after-none', 'Page left as it is', 'If you stay, nothing changes.', 'The 1.0 behaviour. Starts with a low belief where nudges have been tuned out, and is not allowed there.', ['ctx-feed-habituated'], { group: 'after', gene: 'after:none' });
  add('intervention', 'int-close', 'Close this tab', 'The big button. Never waits.', 'The healthy choice is the first and biggest button and is never delayed: in one sec, the easy way out had the strongest effect.', ['ref-onesec', 'ev-close-works'], { group: 'exit', gene: 'primary:close' });
  add('intervention', 'int-back', 'Back to ...', 'Switches to the tab you were working in.', 'Shown when there is a recent work tab in the window. Favoured when you came back to a feed you had just left.', ['ctx-feed-back'], { group: 'exit', gene: 'primary:back' });
  add('intervention', 'int-break', 'Make it a 5-minute break', 'Turns drifting into a bounded, planned break.', 'Respects that a break is legitimate, and gives it an end. Offered only on a fresh site and once an hour; another break that hour costs a "Keep going", so it cannot become an unlimited snooze.', ['sit-planned-break', 'resp-break'], { group: 'exit', gene: 'primary:break' });
  add('intervention', 'int-keep', 'Keep going', '5 minutes, 2 per hour, with a growing countdown.', 'The honest way to continue. A nudge ignored or dismissed with "Got it", followed by more scrolling, spends one too, and "That\'s wrong" only buys quiet while one is left.', ['rule-spend', 'resp-kept-going'], { group: 'exit' });
  add('intervention', 'int-wrong', 'That\'s wrong', 'Teaches 10x Blocker that this is not a feed for you.', 'Always learned from. On a site that is not a known feed, one tap is enough; known feeds need several.', ['rule-wrong', 'resp-wrong'], { group: 'exit' });
  add('intervention', 'int-lock', 'Dim and pause', 'Level 2: page dimmed, scrolling paused, video paused.', 'Stops the scroll until you choose. In the tester logs a bigger block alone did not help (9% closes against 18% for the corner card), so it is paired with a different message rather than repeated.', ['ev-lock', 'ref-goalkeeper'], { group: 'friction' });
  add('intervention', 'int-countdown', 'Growing countdowns', '"Keep going" waits 10, 20, 40, then 60 seconds.', 'Each override in an hour costs a little more time than the last.', ['int-keep'], { group: 'friction' });
  add('intervention', 'int-no-ack', 'No "Got it"', 'After tuning out: leave, or spend a "Keep going".', 'The free dismiss is what became a 2-second reflex. Removing it makes every continuation a choice.', ['ev-reflex', 'rule-no-free-dismiss'], { group: 'friction' });
  add('intervention', 'int-typed', 'Type to continue', 'Level 3: "Keep going" asks you to type a short sentence.', 'Over budget, on Strict after two nudges, or after tuning nudges out twice on a site. The sentence is always the same ("I choose to keep scrolling"), so nothing personal is typed into a page the website could watch; a tap says roughly why (work, a break, a message, other), and only that kind is counted, on the device.', ['rule-typed', 'sit-over-budget'], { group: 'friction' });
  add('intervention', 'int-rest', 'Closed for a while', 'The site closes for 10, then 20, then 30 minutes.', 'After coming back twice, or tuning nudges out three times, within an hour; the screen says which. The page is covered with a countdown; "Back to ..." and "Close" are free, "Keep going" costs one and a typed reason. When the time is up it asks, with the way out first, rather than putting the feed back by itself. A weak lockout with growing durations: in GoalKeeper that was the most preferred option and still cut use.', ['ref-goalkeeper', 'rule-rest', 'sit-relapse'], { group: 'block' });
  add('intervention', 'int-block-list', 'Your block list', 'Sites blocked outright, by your own choice.', 'Adding a site is instant. Removing one waits out the cooling-off, like every change that makes 10x Blocker laxer.', ['sit-blocklist', 'int-cooloff'], { group: 'block' });
  add('intervention', 'int-arrival', 'What\'s this visit for?', 'One tap on arrival: one thing, a break, just browsing.', 'Asked on sites that tend to become feeds. Replaces "turn the blocker off for legitimate use".', ['sit-planned-break', 'sit-one-thing', 'ref-gollwitzer'], { group: 'commitment' });
  add('intervention', 'int-plan', 'Your plan', '"When 10x Blocker taps me on the shoulder, I will..."', 'Your own if-then plan, shown on every nudge.', ['ref-gollwitzer'], { group: 'commitment' });
  add('intervention', 'int-cooloff', 'Cooling-off', 'Laxer settings wait 10 minutes to 24 hours.', 'Stricter changes are instant. The urge usually passes before a laxer change lands. There is no "none", and a loosening asked for right after a nudge waits at least an hour.', ['ref-allcott', 'rule-hot-wait'], { group: 'commitment' });
  add('intervention', 'int-shield', 'Picture shield', 'Pictures and videos blurred, the page still usable.',
    'On adult sites, posts marked NSFW, and sites you chose. Blurred before the page draws, so nothing flashes up. Close or "Back to ..." first; "Show them" takes the typed sentence and a "Keep going", and pausing does not lift it.',
    ['sit-adult', 'int-typed'], { group: 'block' });
  add('intervention', 'int-budget-line', 'Daily feed budget', 'Past it, nudges come faster and ask why.', 'Set by you on a calm day.', ['sit-over-budget', 'ref-allcott'], { group: 'commitment' });
  add('intervention', 'int-break-over', 'Break is over', 'A gentle stop when a planned break ends.', 'Close, 2 more minutes (once), or "it is not a break any more".', ['sit-planned-break', 'rule-break'], { group: 'commitment' });
  add('intervention', 'int-ask', 'Is this on purpose?', 'One-tap question, only when 10x Blocker is unsure.', 'At most 3 a day, never during a video. Uncertainty sampling: the answers that teach the most.', ['rule-fade'], { group: 'commitment' });

  // ---- responses
  add('response', 'resp-left', 'Left', 'Left the site within 90 seconds and stayed away.', 'The nudge worked. Its genes get full credit and the meter resets.', ['rule-reward', 'ev-close-works']);
  add('response', 'resp-left-later', 'Left later', 'Stayed a while, then left within 10 minutes.', 'Half credit.', ['rule-reward']);
  add('response', 'resp-settled', 'Settled', 'Stayed, but stopped scrolling a feed.', 'Opened one post and read it, or picked one video. Counts as most of a success.', ['rule-reward']);
  add('response', 'resp-came-back', 'Came straight back', 'Left, and back on the site within 10 minutes.', 'A quarter of credit, and the site is in the "came back" context for 30 minutes.', ['rule-relapse', 'sit-relapse', 'ev-came-back']);
  add('response', 'resp-moved-feed', 'Moved to another feed', 'Left, and drifting on a different site within 5 minutes.', 'The meter is one meter across sites, so it carries over; the nudge gets a quarter of credit.', ['rule-carry']);
  add('response', 'resp-tuned-out', 'Tuned it out', '"Got it" (or nothing), and the scrolling went on.', 'Ignoring a nudge or dismissing it, then more feed scrolling within a minute (two 5-second windows with scrolling), or a reflex dismissal in 3 seconds or less. Reloading the page does not get around it: a dimmed nudge comes back after a reload. No credit; the site becomes "habituated".', ['rule-switch', 'rule-spend', 'rule-typed', 'ev-reflex', 'ev-stayed']);
  add('response', 'resp-kept-going', 'Kept going on purpose', 'Spent a "Keep going".', 'An honest choice, not a failure of detection, but not a success for the nudge either.', ['int-keep', 'int-countdown']);
  add('response', 'resp-break', 'Made it a break', 'Turned the moment into a planned break.', 'Half credit: the drift got an end.', ['rule-break']);
  add('response', 'resp-wrong', 'Said it was wrong', 'Tapped "That\'s wrong": this is not a feed for them.', 'A detection error, not a nudge failure, so the nudge is not scored. The page shape is learned from.', ['rule-wrong', 'ev-wrong']);
  add('response', 'resp-pushed-back', 'Pushed back', 'Paused 10x Blocker or loosened a setting within 5 minutes.', 'Reactance. No credit, and nudges on that site go soft for the rest of the day.', ['rule-soften', 'ref-steindl']);

  // ---- rules
  add('rule', 'rule-switch', 'After tuning out: switch', 'Different kind, level 2, page changes if you stay.', 'The next nudge on that site is never the kind you just tuned out, comes at level 2 or more, has no "Got it", and greys or blurs the page if you stay. Polymorphic warnings resist habituation; the same warning repeated does not.', ['resp-tuned-out', 'int-no-ack', 'int-after-grey', 'int-after-blur', 'ref-anderson2015', 'ref-vance2018']);
  add('rule', 'rule-no-free-dismiss', 'No free dismiss after a tune-out or a return', '"Got it" disappears in habituated and came-back contexts.', 'Every continuation becomes a choice that costs a "Keep going".', ['int-no-ack', 'ctx-feed-habituated', 'ctx-feed-back']);
  add('rule', 'rule-spend', 'Ignoring or dismissing, then scrolling, spends a "Keep going"', 'Within a minute of a nudge or of "Got it", more feed = one "Keep going" used.', 'You are told on the page when it happens. With none left, the site simply counts as habituated.', ['resp-tuned-out', 'int-keep']);
  add('rule', 'rule-typed', 'Tuned out twice: type to continue', 'Two tune-outs on a site within 3 hours make "Keep going" ask for a typed sentence.', 'Typing is slower than a reflex, which is the point. The ladder on one site: the first tune-out switches the nudge, the second makes continuing take typing, a third within the hour rests the site.', ['resp-tuned-out', 'int-typed']);
  add('rule', 'rule-reward', 'Credit what worked', 'Left = 1, settled = 0.75, left later or break = 0.5.', 'The nudge chooser keeps a belief per gene and per context; every result updates it. Only randomly chosen nudges are reported to the network.', ['resp-left', 'resp-settled', 'resp-left-later', 'rule-explore']);
  add('rule', 'rule-relapse', 'Came back: start half full', 'The meter restarts at half, "Back to ..." first, no free dismiss.', 'Because 5 of 12 tester closes were followed by a return within half an hour.', ['resp-came-back', 'int-back', 'ev-came-back']);
  add('rule', 'rule-rest', 'Came back twice or tuned out three times: rest the site', '10 minutes, then 20, then 30 within 12 hours.', 'Within an hour. A weak lockout with growing durations instead of a nudge every two minutes: "Back to ..." and "Close" stay free, and only a "Keep going" with a typed reason opens it early.', ['int-rest', 'ref-goalkeeper', 'resp-tuned-out', 'resp-came-back']);
  add('rule', 'rule-carry', 'Moving to another feed carries the meter', 'One meter across all sites.', 'Leaving Reddit for Instagram is not a fresh start.', ['resp-moved-feed']);
  add('rule', 'rule-wrong', '"That\'s wrong" teaches, but is not an exit', 'Always learned; quiet only while a "Keep going" is left.', 'On a site that is not a known feed, one tap moves its score below the line. Known feeds need several consistent answers, so "That\'s wrong" cannot be used as a free way out.', ['resp-wrong', 'int-wrong', 'ev-wrong']);
  add('rule', 'rule-soften', 'Pushback: soften', 'Warm tone, no new countdowns, for the rest of the day on that site.', 'Pressure that feels controlling backfires. One soft day is cheaper than an uninstall.', ['resp-pushed-back', 'ref-steindl', 'int-tone']);
  add('rule', 'rule-ease', 'Annoyed: ease off for the day', 'Pushback twice in a day (pausing or loosening a rule right after a nudge) makes every nudge gentler until tomorrow.',
    'The warm voice, no waits, no typed sentence, a free "Got it", never above level 2, and the next nudge only after a full limit; closing a site you keep returning to still happens. A toast says so. At most 2 easing days in any 7, and "That\'s wrong" does not count (two taps used to buy a soft day). People switch a blocker off in the moment it annoys them; an easier day now and then is cheaper than that.',
    ['resp-pushed-back', 'rule-soften']);
  add('rule', 'rule-free-time', 'One daily allowance of free time', 'Every minute handed out outside the rules comes out of your daily feed budget.',
    'A "Keep going", a break (planned, from the arrival bar or from a nudge), a pause, the quiet after "That\'s wrong", "Show pictures", opening a closed or blocked site. Each way out used to be limited on its own while nothing added them up: planned breaks could be pressed again and again, arrival-bar breaks hopped from site to site, and asking for a pause every 25 minutes gave 15 of them. Used up: no breaks, "Keep going" is 2 typed minutes, a pause waits an hour. Back at 4 AM.',
    ['int-cooloff', 'int-budget-line', 'resp-kept-going']);
  add('rule', 'rule-talk', 'Talking is not drifting', 'A chat, or typing in a text box, never fills the meter or gets a nudge.',
    'A nudge that is due waits until 20 seconds after the typing stops. Interrupting someone mid-message is the fastest way to get the extension removed.',
    ['sit-chat']);
  add('rule', 'rule-private', 'Private windows: the same rules, nothing kept', 'Nudges and closures work there as usual, from memory only.',
    'Only if you allow 10x Blocker in private windows. What it needs about them is kept apart in memory, never learned from or saved, and wiped when the last private window closes. Plain numbers that name no site are shared with normal windows (the meter, the hour\'s "Keep going" count, the day\'s free time, easing off), and a private window counts the nudges and feed time of the normal ones today, so switching to one is neither a fresh start nor more free time. A site closed in a normal window stays closed in a private one; one closed privately stays closed only there.',
    ['rule-carry', 'rule-free-time', 'int-rest']);
  add('rule', 'rule-hot-wait', 'Heat of the moment: wait longer', 'Loosening within 15 minutes of a nudge or a rest, or with the meter past half, waits at least an hour.',
    'That is when loosening buys time instead of reflecting a calm decision. The two quick pauses a day stay instant, so the small way out is always there and the drastic ones (disabling, removing) are not tempting.',
    ['int-cooloff', 'resp-pushed-back']);
  add('rule', 'rule-break', 'Breaks are left alone, then end', 'No nudges during a planned break; one card when it is over.', 'One 2-minute extension, then it is drift again.', ['resp-break', 'int-break-over']);
  add('rule', 'rule-break-budget', 'One free break an hour, and only on a fresh site', 'After a tune-out or a return, "Make it a break" is not offered.', 'A break from a nudge is otherwise an unlimited 5-minute snooze. The first one in an hour is free; another costs a "Keep going". Breaks you plan on arrival are not limited.', ['int-break', 'resp-break', 'rule-break']);
  add('rule', 'rule-still', 'Work that looks like a feed is not a feed', 'Known work tools never fill the meter; on an unknown site, only things racing past do.', 'Page shape cannot tell a template panel, a picture-heavy PDF or a chosen video from a feed. Known feeds and leisure videos count as usual. Video also counts when one starts the next by itself, or several are opened in a row.', ['ev-work-lookalike']);
  add('rule', 'rule-first', 'The first nudge counts most', 'Repeat nudges change, they do not repeat.', 'Tester closes came a median 3.0 minutes into a visit; "Got it" at 6.8 minutes. A late, repeated nudge is the one that gets dismissed.', ['ev-first', 'rule-switch']);
  add('rule', 'rule-explore', '15% random picks', 'An honest sample for the network.', 'A micro-randomised trial: random picks show how each nudge works for people in general, unskewed by the chooser\'s preferences. Only these are reported, with the context.', ['ref-klasnja', 'ref-nahum']);
  add('rule', 'rule-fade', 'Starting beliefs fade', 'Map beliefs, then the network\'s, then yours.', 'Each context starts from the beliefs in this map (worth 4 nudges), which fade as the network\'s results for that context arrive (capped at 8 nudges\' worth), which are swamped by your own.', ['rule-explore']);

  // ---- evidence from the v0.4 tester logs (one person, Oct 16-28 2026; numbers from sim/replay.js)
  add('evidence', 'ev-reflex', '"Got it" became a reflex', '102 taps, a median of 2.0 s after the nudge appeared.', '75% of "Got it" taps came within 3 seconds: too fast to have read the card.', ['resp-tuned-out', 'int-no-ack']);
  add('evidence', 'ev-stayed', 'After "Got it", the scrolling went on', '88% still on the site 20 s to 3 min later.', '90 of 102. The next nudge on the same site came a median 3.1 minutes later, and 60 of the 102 led to another nudge there within 10 minutes.', ['resp-tuned-out', 'rule-spend']);
  add('evidence', 'ev-close-works', '"Close this tab" worked', 'Left in 12 of 14; next nudge there a median 69 min later.', 'Against 3.1 minutes after "Got it".', ['int-close', 'resp-left']);
  add('evidence', 'ev-came-back', 'But half came back', '5 of the 12 who left were back 5-30 minutes later.', 'Leaving once is not the end of a habit loop.', ['resp-came-back', 'sit-relapse', 'rule-relapse']);
  add('evidence', 'ev-wore-out', 'The same card wore out in two days', '12 closes on Oct 20; 0-1 a day after.', 'Meanwhile "Got it" ran at 3 to 27 a day. Same card, same wording, every time.', ['int-card', 'rule-switch', 'ref-vance2018']);
  add('evidence', 'ev-lock', 'A bigger block alone did not help', 'Full-screen lock: 9% closes. Corner card: 18%.', '10 of 111 against 4 of 22. The lock came later, on repeat nudges, when the habit had set in.', ['int-lock', 'int-card']);
  add('evidence', 'ev-first', 'The first nudge works best', 'Closes: a median 3.0 min into a visit. "Got it": 6.8 min.', 'Of 133 nudges, the first of a visit ended in a close 9 times out of 64; later ones 5 out of 69.', ['rule-first']);
  add('evidence', 'ev-wrong', 'False alarms were on tools', '6 "That\'s wrong": 2 AI chats, 1 notebook tool, 3 videos.', 'Day-one site leanings now cover AI assistants, notebooks and PDF editors.', ['sit-work-lookalike', 'rule-wrong']);
  add('evidence', 'ev-detector', 'The page-shape model holds up', 'AUC 0.87 on 829 windows the person labelled later.', 'The v0.4 detector was fitted on one morning of labelled browsing. Over the following 11 days of recordings it scored AUC 0.87 on windows labelled by the person\'s own later answers (0.90 counting the morning it was fitted on). Refitting on all of them scored 0.85 on sites held out of the fit, and adding scroll, key, click or video counts dropped that to 0.76, so the detector ships as it is.', ['sit-scroll-feed']);
  add('evidence', 'ev-video', 'Video is a judgment call', 'Page shape flagged 55% of playing-video windows.', 'Whatever was playing. Of the windows with a category and an explicit answer, Education was on purpose 18 times out of 20 and Film & Animation drifting 15 out of 15.', ['sit-long-video', 'sit-video-hopping']);
  add('evidence', 'ev-work-lookalike', 'Some work looks like a feed', 'Overleaf: 86% of active windows flagged.', 'Its PDF preview is a column of similar picture-like pages. Google pages were flagged 76% of the time, and this tester mostly answered "drifting" there.', ['sit-work-lookalike', 'sit-image-grid']);
  add('evidence', 'ev-unanswered', 'Some nudges get no answer', '9 of 133.', 'The tab was switched or closed with the nudge still up. Counted by what happened next, like everything else.', ['resp-left', 'resp-tuned-out']);

  // ---- research
  const ref = (id, title, short, cite, url, links) => add('reference', id, title, short, cite, links, { url });
  ref('ref-onesec', 'one sec (PNAS 2023)', 'Friction plus an easy way out cut app openings by 57%.', 'Grüning, Riedel & Lorenz-Spreen, "Directing smartphone use through the self-nudge app one sec", PNAS 2023. 280 participants, 6 weeks; 36% of opening attempts were abandoned at the pop-up. In the online experiment the option to dismiss had the strongest effect and a delay helped; a deliberation message alone did not.', 'https://doi.org/10.1073/pnas.2213114120', ['int-close', 'int-delay', 'int-breath']);
  ref('ref-anderson2015', 'Polymorphic warnings (CHI 2015)', 'Warnings that change resist habituation.', 'Anderson, Kirwan, Jenkins, Eargle, Howard & Vance, "How polymorphic warnings reduce habituation in the brain: insights from an fMRI study", CHI 2015.', 'https://doi.org/10.1145/2702123.2702322', ['rule-switch']);
  ref('ref-vance2018', 'Tuning out warnings (MIS Quarterly 2018)', 'Habituation to repeated warnings, in the brain and in the field.', 'Vance, Jenkins, Anderson, Bjornn & Kirwan, "Tuning out security warnings: a longitudinal examination of habituation through fMRI, eye tracking, and field experiments", MIS Quarterly 2018.', 'https://doi.org/10.25300/MISQ/2018/14124', ['rule-switch', 'ev-wore-out']);
  ref('ref-goalkeeper', 'GoalKeeper lockouts (IMWUT 2019)', 'Lockouts cut use more than warnings; the hard one stressed people.', 'Kim, Jung, Ko & Lee, "GoalKeeper: exploring interaction lockout mechanisms for regulating smartphone use", IMWUT 2019. Against baseline on weekdays: a warning dialog about 32 min/day less (not significant), a weak lockout with growing durations about 50 min less, a lockout until midnight about 74 min less but with the most frustration and coercion. The weak lockout was the most preferred.', 'https://doi.org/10.1145/3314403', ['int-rest', 'int-lock']);
  ref('ref-lyngs2020', 'Removing the Facebook feed (CHI 2020)', 'Feed removal and goal reminders helped people stay on task.', 'Lyngs et al., "\'I just want to hack myself to not get distracted\': evaluating design interventions for self-control on Facebook", CHI 2020. 58 students, 6 weeks. Both helped participants stay on task; reminders were often annoying, and some missed the feed\'s information.', 'https://doi.org/10.1145/3313831.3376672', ['int-after-blur']);
  ref('ref-lukoff2021', 'YouTube and sense of agency (CHI 2021)', 'Recommendations and autoplay take control away; search and playlists give it back.', 'Lukoff et al., "How the design of YouTube influences user sense of agency", CHI 2021. People wanted control when they had a specific goal and were happy to let the app lead when relaxing.', 'https://doi.org/10.1145/3411764.3445467', ['int-after-blur', 'sit-video-hopping', 'sit-planned-break']);
  ref('ref-holte2023', 'Grayscale (Current Psychology 2023)', 'A grey screen reduced problematic phone use and screen time.', 'Holte, Giesen & Ferraro, "Color me calm: grayscale phone setting reduces anxiety and problematic smartphone use", Current Psychology 2023. 133 students; 63 switched to grayscale between two lab visits.', 'https://doi.org/10.1007/s12144-021-02020-y', ['int-after-grey']);
  ref('ref-allcott', 'Digital addiction (AER 2022)', 'People want limits; self-control problems drive about 31% of use.', 'Allcott, Gentzkow & Song, "Digital addiction", American Economic Review 2022. Letting people set limits on their future use reduced social media use.', 'https://doi.org/10.1257/aer.20210867', ['int-cooloff', 'int-budget-line']);
  ref('ref-gollwitzer', 'If-then plans (2006 meta-analysis)', 'Implementation intentions help people act on goals.', 'Gollwitzer & Sheeran, "Implementation intentions and goal achievement: a meta-analysis of effects and processes", Advances in Experimental Social Psychology 2006.', 'https://doi.org/10.1016/S0065-2601(06)38002-1', ['int-plan', 'int-arrival']);
  ref('ref-steindl', 'Reactance (2015)', 'Controlling pressure makes people resist.', 'Steindl, Jonas, Sittenthaler, Traut-Mattausch & Greenberg, "Understanding psychological reactance", Zeitschrift für Psychologie 2015.', 'https://doi.org/10.1027/2151-2604/a000222', ['rule-soften', 'int-tone']);
  ref('ref-lyngs2019', 'Digital self-control tools (CHI 2019)', 'Blocking, friction, self-monitoring, goals, rewards.', 'Lyngs et al., "Self-control in cyberspace: applying dual systems theory to a review of digital self-control tools", CHI 2019.', 'https://doi.org/10.1145/3290605.3300361', ['int-mirror']);
  ref('ref-nahum', 'Just-in-time adaptive interventions (2018)', 'The right support at the right moment, tailored by context.', 'Nahum-Shani et al., "Just-in-time adaptive interventions (JITAIs) in mobile health", Annals of Behavioral Medicine 2018.', 'https://doi.org/10.1007/s12160-016-9830-8', ['rule-explore']);
  ref('ref-klasnja', 'Micro-randomised trials (2015)', 'Randomise at each decision point to learn what works when.', 'Klasnja et al., "Microrandomized trials: an experimental design for developing just-in-time adaptive interventions", Health Psychology 2015.', 'https://doi.org/10.1037/hea0000305', ['rule-explore']);

  const NODES = N;
  const BY_ID = {};
  NODES.forEach((n) => { BY_ID[n.id] = n; });

  // Every link must point at a real node, and every code-facing name must have one (checked by the unit tests).
  function checkMap() {
    const errs = [];
    for (const n of NODES) for (const l of n.links) if (!BY_ID[l]) errs.push(n.id + ' -> ' + l);
    for (const k of Object.keys(RESPONSES)) if (!BY_ID[RESPONSES[k].node]) errs.push('response ' + k);
    for (const c of CONTEXTS) if (!BY_ID[c.node]) errs.push('context ' + c.key);
    return errs;
  }

  return { MEDIA, STATES, CONTEXTS, contextId, T, RESPONSES, classify, rewardOf, newSiteHist, pruneHist, stateOf, mediumOf, contextOf,
    plan, BELIEF_ESS, NEUTRAL, BELIEFS, beliefs, NODES, BY_ID, checkMap };
});
