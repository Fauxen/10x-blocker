// Unit tests for the shared core (run: node --test test/unit)
const test = require('node:test');
const assert = require('node:assert/strict');
const C = '../../extension/src/core/';
const U = require(C + 'util.js'), M = require(C + 'model.js'), L = require(C + 'learner.js'), B = require(C + 'bandit.js');
const P = require(C + 'privacy.js'), K = require(C + 'commit.js'), MT = require(C + 'meter.js'), N = require(C + 'nudges.js');
const S = require(C + 'sites.js'), PO = require(C + 'policy.js'), MG = require(C + 'migrate.js');

test('siteOf handles subdomains and two-part suffixes', () => {
  assert.equal(U.siteOf('old.reddit.com'), 'reddit.com');
  assert.equal(U.siteOf('www.dawn.com'), 'dawn.com');
  assert.equal(U.siteOf('www.daraz.com.pk'), 'daraz.com.pk');
  assert.equal(U.siteOf('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(U.siteOf('localhost'), 'localhost');
  assert.equal(U.siteOf('127.0.0.1'), '127.0.0.1');
  assert.equal(U.siteOf('www.google.com'), 'google.com', 'search stays google.com');
  assert.equal(U.siteOf('colab.research.google.com'), 'colab.research.google.com', 'google products are told apart');
  assert.equal(U.siteOf('news.google.com'), 'news.google.com');
});

test('day-one site leanings: feeds lean towards drift, tools and course sites towards purpose', () => {
  assert.ok(S.dayOne('www.reddit.com', 'reddit.com') > 0.5);
  assert.ok(S.dayOne('colab.research.google.com', 'colab.research.google.com') <= -1.5);
  assert.ok(S.dayOne('www.overleaf.com', 'overleaf.com') <= -1.5);
  assert.ok(S.dayOne('lms.umt.edu.pk', 'umt.edu.pk') < -1, 'course site pattern');
  assert.equal(S.dayOne('example.org', 'example.org'), 0);
  assert.equal(S.idOf('www.overleaf.com', 'overleaf.com'), S.INDEX['overleaf.com']);
  assert.equal(new Set(S.LIST).size, S.LIST.length, 'no duplicates in the public list');
});

test('seeded rng is deterministic and beta samples have the right mean', () => {
  const a = U.seeded(7), b = U.seeded(7);
  assert.equal(a(), b());
  const r = U.seeded(1); let s = 0; for (let i = 0; i < 20000; i++) s += U.beta(3, 7, r);
  assert.ok(Math.abs(s / 20000 - 0.3) < 0.01);
});

test('seed model passes its own canaries; bad models are rejected', () => {
  assert.equal(M.validateModel(M.SEED), null);
  assert.deepEqual(M.canaryFailures(M.SEED), []);
  const flipped = Object.assign({}, M.SEED, { coef: M.SEED.coef.map((c) => -c) });
  assert.match(M.validateModel(flipped), /canary/);
  assert.match(M.validateModel(Object.assign({}, M.SEED, { sd: [1, 1, 1, 1] })), /standardisation/);
  assert.match(M.validateModel(Object.assign({}, M.SEED, { schema: 'fs1' })), /schema/);
  assert.match(M.validateModel(Object.assign({}, M.SEED, { coef: [9, 0.8, -0.9, 1.2] })), /bounds/);
  assert.equal(M.SEED.id, 'v04-detector', 'ships the v0.4 tester detector');
});

test('score: feed high, article low, prior fades with own answers', () => {
  const feed = M.score({ itemsInView: 6, mediaShare: 0.8, textShare: 0.05, itemsSeen: 0.2 }, {}, M.SEED);
  const art = M.score({ itemsInView: 0.3, mediaShare: 0.01, textShare: 0.4, itemsSeen: 0 }, {}, M.SEED);
  assert.ok(feed.p > 0.95 && art.p < 0.1, JSON.stringify([feed.p, art.p]));
  const per = M.newPersonal();
  const withPrior = M.score({ itemsInView: 2, mediaShare: 0.3, textShare: 0.25, itemsSeen: 0.1 }, { site: 'x.com', prior: 0.8 }, M.SEED, per);
  per.nSite['x.com'] = 12;
  const faded = M.score({ itemsInView: 2, mediaShare: 0.3, textShare: 0.25, itemsSeen: 0.1 }, { site: 'x.com', prior: 0.8 }, M.SEED, per);
  assert.ok(withPrior.parts.prior === 0.8 && Math.abs(faded.parts.prior - 0.2) < 1e-9);
});

test('learner: "That\'s wrong" on a known feed counts once a day, only for that site; global gradient restarts on a new model', () => {
  const l = L.newLearner();
  const f = { itemsInView: 6, mediaShare: 0.7, textShare: 0.06, itemsSeen: 0.25 };
  const z = M.standardize(M.inputs(f), M.SEED);
  const ex = { z, site: 'pinterest.com', hb: 2, prior: 0.6, global: M.globalLogit(z, M.SEED) };
  const one = L.learn(L.newLearner(), ex, 'wrong', 1e12, 0);
  assert.equal(one.oneTap, false, 'a known feed never learns from one tap');
  for (let i = 0; i < 60; i++) L.learn(l, ex, 'wrong', 1e12 + i, 0);
  const once = l.personal.site['pinterest.com'];
  assert.ok(once < 0 && once > -1, '60 taps in one sitting move it like one: ' + once);
  assert.equal(l.personal.b, 0, 'the personal weights (every other site) are not moved by it');
  assert.ok(!l.personal.hour[2], 'nor the time of day');
  assert.ok(M.score(f, { site: 'pinterest.com', hb: 2, prior: 0.6 }, M.SEED, l.personal).p > 0.5, 'a feed-shaped page there is still a feed');
  for (let d = 1; d <= 40; d++) L.learn(l, ex, 'wrong', 1e12 + d * U.DAY, 0); // one answer a day for weeks
  assert.ok(l.personal.site['pinterest.com'] < once && l.personal.site['pinterest.com'] >= -L.CAPS.site, 'answers on many days do move it, within the cap');
  assert.equal(l.acc.k, 100, "every answer still feeds the shared model");
  assert.ok(L.meanGradient(l)[4] > 0, 'error was positive (model said feed, answer said no), so the bias gradient is positive');
  L.learn(l, ex, 'drifting', 1e12 + 99, 3);
  assert.equal(l.acc.k, 1);
  assert.equal(l.acc.model, 3);
  assert.equal(L.learn(l, ex, 'nonsense', 0, 3), null);
});

test('learner: one "That\'s wrong" is enough on a site that is not a known feed', () => {
  const l = L.newLearner();
  const f = { itemsInView: 5, mediaShare: 0.6, textShare: 0.1, itemsSeen: 0.1 }; // an Overleaf preview, say
  const z = M.standardize(M.inputs(f), M.SEED);
  const ex = { z, site: 'notebook.example', hb: 3, prior: 0, global: M.globalLogit(z, M.SEED) };
  assert.ok(M.score(f, { site: 'notebook.example' }, M.SEED, l.personal).p > 0.8);
  const r = L.learn(l, ex, 'wrong', 1e12, 0);
  assert.equal(r.oneTap, true);
  assert.ok(M.score(f, { site: 'notebook.example', hb: 3 }, M.SEED, l.personal).p <= 0.31, 'the same page now scores 0.3');
  assert.ok(l.personal.site['notebook.example'] >= -L.CAPS.siteOneTap);
});

test('the shared-model gradient is class-balanced: a pile of "feed" answers does not outvote a few "not a feed" ones', () => {
  const l = L.newLearner();
  const zf = M.standardize(M.inputs({ itemsInView: 3, mediaShare: 0.4, textShare: 0.15, itemsSeen: 0.2 }), M.SEED);
  const ex = { z: zf, site: 'x.example', hb: 2, prior: 0.5, global: M.globalLogit(zf, M.SEED) };
  for (let i = 0; i < 20; i++) L.learn(l, ex, 'ack', 1e12 + i, 0);
  for (let i = 0; i < 2; i++) L.learn(l, ex, 'wrong', 1e12 + 50 + i, 0);
  const g = L.meanGradient(l), p = U.sigmoid(ex.global);
  // balanced: half of (p - 1) from the "feed" class, half of (p - 0) from the other, whatever the counts
  assert.ok(Math.abs(g[4] - (0.5 * (p - 1) + 0.5 * p)) < 1e-9, JSON.stringify([g[4], p]));
});

test('learner asks only when unsure, rarely, and not during video', () => {
  const l = L.newLearner(), t0 = new Date(2026, 10, 5, 12).getTime();
  const info = { p: 0.5, site: 'reddit.com', dwellSec: 200 };
  assert.equal(L.shouldAsk(l, Object.assign({}, info, { p: 0.9 }), t0), false);
  assert.equal(L.shouldAsk(l, Object.assign({}, info, { videoPlaying: true }), t0), false);
  assert.equal(L.shouldAsk(l, Object.assign({}, info, { dwellSec: 30 }), t0), false);
  assert.equal(L.shouldAsk(l, info, t0), true);
  L.recordAsk(l, 'reddit.com', t0);
  assert.equal(L.shouldAsk(l, Object.assign({}, info, { site: 'x.com' }), t0 + 10 * U.MIN), false, 'gap between questions');
  assert.equal(L.shouldAsk(l, Object.assign({}, info, { site: 'x.com' }), t0 + 50 * U.MIN), true);
  assert.equal(L.shouldAsk(l, info, t0 + 50 * U.MIN), false, 'same site again within hours');
});

test('bandit converges to the variant that works', () => {
  const rng = U.seeded(3), b = B.newBandit(), cat = N.STARTER_CATALOG;
  const good = cat.variants[5].id;
  let picks = 0;
  for (let i = 0; i < 400; i++) {
    const v = B.choose(b, cat, 1, rng, 0);
    const r = rng() < (v.id === good ? 0.7 : 0.25) ? 1 : 0;
    B.update(b, v.id, 0, r, v.g);
    if (i >= 300 && v.id === good) picks++;
  }
  assert.ok(picks > 60, 'good variant chosen in most of the last 100 rounds: ' + picks);
  assert.equal(B.choose(b, cat, 1, rng, 0).g.kind === 'breath', false, 'breath is never a level-1 corner card');
});

test('bandit keeps beliefs per context: what works after a tune-out is learned separately', () => {
  const rng = U.seeded(8), b = B.newBandit(), cat = N.STARTER_CATALOG;
  // in the fresh feed context check-in cards work; after a tune-out (context 1) only greying the page does
  const works = (ctx, g) => (ctx === 0 ? (g.kind === 'card' ? 0.6 : 0.2) : (g.after === 'grey' ? 0.6 : 0.1));
  const tally = { 0: 0, 1: 0 };
  for (let i = 0; i < 1200; i++) {
    const ctx = i % 2;
    const v = B.choose(b, cat, 2, rng, ctx);
    B.update(b, v.id, ctx, rng() < works(ctx, v.g) ? 1 : 0, v.g);
    if (i >= 1000) tally[ctx] += ctx === 0 ? (v.g.kind === 'card' ? 1 : 0) : (v.g.after === 'grey' ? 1 : 0);
  }
  assert.ok(tally[0] > 55 && tally[1] > 55, JSON.stringify(tally));
  // the map's starting beliefs: check-in cards start low after a tune-out
  const bel = PO.beliefs('feed/habituated')['kind:card'];
  assert.ok(bel[0] / (bel[0] + bel[1]) < 0.2);
  // constraints from the response map are respected, with a fallback when nothing fits
  for (let i = 0; i < 200; i++) {
    const v = B.choose(b, cat, 2, rng, 1, { excludeKinds: ['card'], requireAfter: true });
    assert.ok(v.g.kind !== 'card' && v.g.after !== 'none');
  }
  assert.ok(B.eligible({ variants: [cat.variants[0]] }, 2, { excludeKinds: ['card'], requireAfter: true }).length === 1, 'never left with nothing');
});

test('privacy: report shape, validation, and unbiased estimators', () => {
  const rng = U.seeded(11);
  const r = P.buildReport({ gradient: [0.5, -2, 0.1, 0, 3], examples: 12, siteCount: S.LIST.length,
    siteVersion: S.VERSION, siteCategoryOf: () => 2, events: [{ gene: 3, level: 1, ctx: 0, r: 1 }, { gene: 404, level: 2, ctx: 4, r: 0 }], client: '1.1.0' }, rng);
  assert.equal(P.validateReport(r, { siteCount: S.LIST.length }), null);
  assert.equal(Object.keys(r).sort().join(','), 'a,c,client,e,g,s,schema,sv', 'no number the server chose, no answer count');
  assert.equal(r.s.length, 5); assert.equal(new Set(r.s.map((x) => x[0])).size, 5, 'five different sites');
  assert.match(P.validateReport(Object.assign({}, r, { c: [[9, 0, 1, 0, 0]] })), /counts/, 'kind of page out of range');
  assert.match(P.validateReport(Object.assign({}, r, { c: [[0, 0, 999, 0, 0]] })), /counts/, 'counts are capped');
  assert.match(P.validateReport(Object.assign({}, r, { c: [['reddit.com', 0, 1, 0, 0]] })), /counts/, 'no site can ride along in the counts');
  assert.match(P.validateReport(Object.assign({}, r, { a: 3 })), /age/);
  assert.deepEqual(P.buildReport({ gradient: null, examples: 0, siteCount: 10, siteCategoryOf: () => 0, usage: [[0, 2, 900, 1, 2]], age: 7 }, rng).c, [[0, 2, 50, 1, 2]], 'capped when built');
  assert.equal(P.pageKind({ itemsInView: 5, mediaShare: 0.7 }, false), 0); assert.equal(P.pageKind({}, true), 1); assert.equal(P.pageKind({ itemsInView: 0, mediaShare: 0.8 }, false), 2); assert.equal(P.pageKind({ textShare: 0.6 }, false), 3);
  assert.deepEqual([P.siteKind(0.8), P.siteKind(-1.5), P.siteKind(0)], [0, 1, 2]);
  assert.equal(r.g.length, 5); assert.equal(r.e.length, 2);
  assert.deepEqual(r.e.map((e) => e.slice(0, 3)), [[3, 1, 0], [404, 2, 4]], 'nudge genes, level, context; the last number is the randomised bit');
  assert.match(P.validateReport(Object.assign({}, r, { e: [[405, 1, 0, 1]] })), /event/, 'gene index out of range');
  assert.match(P.validateReport(Object.assign({}, r, { e: [[3, 1, 9, 1]] })), /event/, 'context out of range');
  assert.match(P.validateReport(Object.assign({}, r, { e: [[3, 1, 1]] })), /event/, 'a 1.0 event is refused');
  assert.match(P.validateReport(Object.assign({}, r, { url: 'x' })), /unexpected/);
  assert.match(P.validateReport(Object.assign({}, r, { g: [99, 0, 0, 0, 0] })), /range/);
  const none = P.buildReport({ gradient: [1, 1, 1, 1, 1], examples: 3, siteCount: 10, siteCategoryOf: () => 0 }, rng);
  assert.equal(none.g, null, 'too few answers: no model update at all');
  // randomised response estimators recover the truth on average
  let ones = 0; const n = 50000;
  for (let i = 0; i < n; i++) ones += P.rrBit(i < n * 0.3 ? 1 : 0, P.CFG.EPS_EVENT, rng);
  assert.ok(Math.abs(P.rrBitEstimate(ones, n, P.CFG.EPS_EVENT) / n - 0.3) < 0.02);
  const counts = [0, 0, 0];
  for (let i = 0; i < n; i++) counts[P.kRR(i % 10 < 6 ? 0 : i % 10 < 8 ? 1 : 2, 3, P.CFG.EPS_SITE, rng)]++;
  const est = P.kRREstimate(counts, P.CFG.EPS_SITE).map((c) => c / n);
  assert.ok(Math.abs(est[0] - 0.6) < 0.02 && Math.abs(est[1] - 0.2) < 0.02 && Math.abs(est[2] - 0.2) < 0.02, JSON.stringify(est));
  const bud = P.budget();
  assert.ok(bud.model > 20 && bud.model < 30 && Math.abs(bud.site - Math.log(6)) < 0.01);
});

test('commit: stricter is instant, laxer waits, cooling-off guards itself, and no setting can switch off the report', () => {
  const c = K.newCommit(), t = 1e12;
  let r = K.propose(c, { limitMin: 3 }, t);
  assert.deepEqual(r.applied, ['limitMin']);
  r = K.propose(c, { limitMin: 15, strictness: 'strict' }, t);
  assert.deepEqual(r.applied, ['strictness']); assert.equal(r.delayed[0].key, 'limitMin');
  assert.equal(c.settings.limitMin, 3);
  r = K.propose(c, { learning: 'off', serverUrl: 'https://elsewhere.example' }, t);
  assert.deepEqual(r.applied, [], 'the daily report has no off switch, and the server has no setting');
  assert.ok(!('learning' in c.settings) && !('serverUrl' in c.settings));
  assert.ok(!('learning' in K.clampSettings({ learning: 'off' })), 'an old saved choice is dropped');
  r = K.propose(c, { cooloffMin: 60 }, t);
  assert.deepEqual(r.applied, ['cooloffMin'], 'a longer cooling-off is stricter, so it applies at once');
  r = K.propose(c, { cooloffMin: 10 }, t);
  assert.equal(r.delayed[0].key, 'cooloffMin', 'lowering the cooling-off is itself delayed');
  assert.equal(r.delayed[0].applyAt, t + 60 * U.MIN, 'by the cooling-off in force, not the new one');
  K.tick(c, t + 9 * U.MIN); assert.equal(c.settings.limitMin, 3);
  K.tick(c, t + 10 * U.MIN); assert.equal(c.settings.limitMin, 8, 'the limit was asked for under the 10-minute cooling-off (clamped to max 8)');
  K.tick(c, t + 60 * U.MIN); assert.equal(c.settings.cooloffMin, 10);
  assert.equal(K.clampSettings({ limitMin: 999, strictness: 'x' }).limitMin, 8);
  assert.equal(K.clampSettings({ budgetMin: 999 }).budgetMin, 45);
  // switching presets syncs the preset bundle
  const c2 = K.newCommit();
  K.propose(c2, { strictness: 'strict' }, t);
  assert.equal(c2.settings.limitMin, 3); assert.equal(c2.settings.budgetMin, 15); assert.equal(c2.settings.overridesPerHour, 1);
  K.propose(c2, { strictness: 'gentle' }, t);
  assert.equal(c2.settings.limitMin, 3, 'loosening preset waits out the cooling-off');
  K.propose(c2, { strictness: 'gentle', plan: 'walk' }, t + 4 * U.MIN);
  assert.equal(c2.pending.strictness.applyAt, t + 10 * U.MIN, 're-saving the same pending preset does not restart its timer');
  K.tick(c2, t + 10 * U.MIN);
  assert.equal(c2.settings.strictness, 'gentle'); assert.equal(c2.settings.limitMin, 8); assert.equal(c2.settings.budgetMin, 45);
  assert.equal(K.freeAllowance(c2), 45, 'Gentle free-time allowance equals its budgetMin (45 min)');
  // blockList pending removals keep independent per-site timers and survive adding another site
  const cList = K.newCommit();
  K.propose(cList, { blockList: ['a.com', 'b.com'] }, t);
  K.propose(cList, { blockList: ['b.com'] }, t);
  K.propose(cList, { blockList: [] }, t + 3 * U.MIN);
  K.propose(cList, { blockList: ['a.com', 'b.com', 'c.com'] }, t + 4 * U.MIN); // adding c.com from current settings
  assert.deepEqual(cList.pending.blockList.remove, ['a.com', 'b.com'], 'adding c.com keeps pending removals');
  K.tick(cList, t + 10 * U.MIN);
  assert.deepEqual(cList.settings.blockList, ['b.com', 'c.com'], 'a.com comes off at its own 10-min mark while b.com waits');
  K.tick(cList, t + 13 * U.MIN);
  assert.deepEqual(cList.settings.blockList, ['c.com'], 'b.com comes off at its own 10-min mark');
  // arrival intent bar backs off for a day after 3 unanswered offers on a site, and resets when used
  const cInt = K.newCommit();
  for (let i = 0; i < 3; i++) {
    const now = t + i * 65 * U.MIN;
    assert.equal(K.shouldOfferIntent(cInt, 'reddit.com', true, now), true);
    K.recordOffer(cInt, 'reddit.com', now);
  }
  assert.equal(K.shouldOfferIntent(cInt, 'reddit.com', true, t + 4 * U.HOUR), false, 'backed off for 24h after 3 unanswered offers');
  assert.equal(K.shouldOfferIntent(cInt, 'reddit.com', true, t + 2 * 65 * U.MIN + U.DAY + 1000), true, 'offered again after 24h');
  K.setIntent(cInt, 'reddit.com', 'task', t + 2 * 65 * U.MIN + U.DAY + 2000);
  assert.equal(cInt.intentSkip['reddit.com'], undefined, 'using the intent bar resets the skip count');
});

test('commit: there is no "none" cooling-off, a loosening in the heat of the moment waits an hour, and reset waits too', () => {
  // the old loophole: one 10-minute wait to set the cooling-off to none, then every loosening was instant
  assert.equal(K.sanitize('cooloffMin', 0), 10, 'none is not a choice any more');
  assert.equal(K.clampSettings({ cooloffMin: 0 }).cooloffMin, 10, 'a saved "none" from 1.1 comes back as 10 minutes');
  const c = K.newCommit(), t = 1e12;
  assert.equal(K.propose(c, { cooloffMin: 0 }, t).delayed.length, 0, 'asking for none changes nothing');
  let r = K.propose(c, { limitMin: 15 }, t, { hot: true });
  assert.equal(r.delayed[0].applyAt, t + K.HOT_MIN * U.MIN, 'asked right after a nudge: at least an hour');
  assert.equal(r.delayed[0].hot, true); assert.equal(c.pending.limitMin.hot, true, 'the waiting list can say why');
  r = K.propose(c, { strictness: 'gentle' }, t);
  assert.equal(r.delayed[0].applyAt, t + 10 * U.MIN, 'a calm change waits only the cooling-off');
  r = K.propose(c, { strictness: 'strict' }, t, { hot: true });
  assert.deepEqual(r.applied, ['strictness'], 'stricter is instant even in the heat of the moment');
  r = K.propose(c, { blockList: ['x.com'] }, t, { hot: true });
  assert.deepEqual(r.applied, ['blockList']);
  r = K.propose(c, { blockList: [] }, t, { hot: true });
  assert.equal(r.delayed[0].applyAt, t + 60 * U.MIN, 'taking a site off a list waits the hour too');
  const c2 = K.newCommit(); c2.settings.cooloffMin = 1440;
  assert.equal(K.propose(c2, { limitMin: 15 }, t, { hot: true }).delayed[0].applyAt, t + 1440 * U.MIN, 'a longer cooling-off is never shortened');
  // pauses: the two quick ones stay instant (the small way out), the rest wait the hour when hot
  const c3 = K.newCommit(), d = new Date(2026, 10, 5, 10).getTime();
  assert.equal(K.requestPause(c3, 15, d, { hot: true }).now, true);
  assert.equal(K.requestPause(c3, 15, d, { hot: true }).now, true);
  const p3 = K.requestPause(c3, 15, d, { hot: true });
  assert.equal(p3.now, false); assert.equal(p3.applyAt, d + 60 * U.MIN); assert.equal(p3.hot, true);
  // resetting what it learned is a loosening that waits like one
  const c4 = K.newCommit();
  assert.equal(K.proposeReset(c4, t), t + 10 * U.MIN);
  assert.deepEqual(K.tick(c4, t + 5 * U.MIN), []);
  assert.deepEqual(K.tick(c4, t + 11 * U.MIN), ['reset']);
  assert.equal(c4.settings.reset, undefined, 'nothing leaks into the settings');
  // the picture shield: on by default, turning it off is laxer, the blur list works like the block list
  assert.equal(K.defaults().shieldAdult, true);
  const c5 = K.newCommit();
  assert.equal(K.propose(c5, { shieldAdult: false }, t).delayed[0].key, 'shieldAdult');
  K.propose(c5, { blurList: ['https://www.Instagram.com/explore'] }, t);
  assert.equal(K.blurred(c5, 'www.instagram.com.'), 'instagram.com');
  assert.equal(K.blurred(c5, 'example.com'), '');
});

test('commit: two quick pauses a day, then pauses wait; breaks end and can be extended once', () => {
  const c = K.newCommit(), t = new Date(2026, 10, 5, 10).getTime();
  assert.equal(K.requestPause(c, 15, t).now, true);
  assert.equal(K.requestPause(c, 10, t).now, true);
  const third = K.requestPause(c, 15, t);
  assert.equal(third.now, false); assert.equal(third.applyAt, t + 10 * U.MIN);
  const long = K.requestPause(c, 60, t + U.DAY);
  assert.equal(long.now, false, 'an hour-long pause always goes through the cooling-off');
  K.setIntent(c, 'youtube.com', 'break', t, 10);
  assert.equal(K.breakOver(c, 'youtube.com', t + 9 * U.MIN), false);
  assert.equal(K.breakOver(c, 'youtube.com', t + 10 * U.MIN), true);
  assert.equal(K.endBreak(c, 'youtube.com', 'extend', t + 10 * U.MIN), true);
  assert.equal(K.breakOver(c, 'youtube.com', t + 11 * U.MIN), false);
  K.endBreak(c, 'youtube.com', 'extend', t + 12 * U.MIN); // second extension is refused, the break simply ends
  assert.equal(K.breakOver(c, 'youtube.com', t + 12 * U.MIN), false);
  assert.equal(K.intentOf(c, 'youtube.com', t + 12 * U.MIN), null);
});

// meter helpers
const feedWin = (t, o) => Object.assign({ ts: t, host: 'www.reddit.com', site: 'reddit.com', dur: 5, activeSecs: 5, scrollPx: 900, scrollEvents: 12, itemsSeen: 1, itemsInView: 6, mediaShare: 0.8, textShare: 0.05, shapeSamples: 5 }, o);
const artWin = (t, o) => Object.assign({ ts: t, host: 'docs.python.org', site: 'python.org', dur: 5, activeSecs: 3, scrollPx: 200, itemsSeen: 0, itemsInView: 0.3, mediaShare: 0.01, textShare: 0.45, shapeSamples: 5 }, o);
const settings = (o) => Object.assign(K.defaults(), { limitMin: 2 }, o);
const ctxOf = (st, extra) => Object.assign({ settings: st, score: (f, site) => M.score(f, { site }, M.SEED) }, extra);
function runUntilNudge(S, st, t0, mk = feedWin, max = 400, extra) {
  let t = t0;
  for (let i = 0; i < max; i++) { t += 5000; const r = MT.push(S, mk(t), ctxOf(st, extra)); if (r.nudge) return { nudge: r.nudge, t }; }
  return { nudge: null, t };
}

test('meter: chatting and typing never fill the meter or bring a nudge; a resting site stays open on its messages', () => {
  const st = settings({ limitMin: 2 }), T = new Date(2026, 10, 5, 9).getTime();
  // Instagram DMs: a message list full of avatars looks exactly like a feed to the page-shape model
  const dm = (t, o) => feedWin(t, Object.assign({ host: 'www.instagram.com', site: 'instagram.com', chat: 1, talk: 1 }, o));
  let S = MT.newMeter(), t = T, nudged = false, filled = 0;
  for (let i = 0; i < 120; i++) { t += 5000; const r = MT.push(S, dm(t), ctxOf(st)); nudged = nudged || !!r.nudge; filled = Math.max(filled, r.meter); }
  assert.equal(nudged, false, '10 minutes in the DMs: no nudge'); assert.equal(filled, 0, 'and the meter never filled');
  assert.ok(S.day.focusSec > 500 && S.day.driftSec === 0, 'it counts as purposeful time');
  // typing a comment on a feed: the window counts as talking, and a nudge that is due waits until the typing stops
  S = MT.newMeter(); t = T;
  const due = runUntilNudge(MT.newMeter(), st, T); // how long the plain feed takes
  for (let i = 0; i < 400; i++) { t += 5000; if (t >= due.t - 5000) break; MT.push(S, feedWin(t), ctxOf(st)); }
  let r = MT.push(S, feedWin(t += 5000, { talk: 1, editKeys: 30 }), ctxOf(st));
  assert.equal(r.nudge, null, 'not while typing');
  // chatting on another site (e.g. a second-monitor chat window) does not hold the nudge on the feed site
  MT.push(S, dm(t += 5000), ctxOf(st));
  r = MT.push(S, feedWin(t += 5000), ctxOf(st));
  assert.equal(r.nudge, null, 'not in the seconds right after the typing on the feed site stops');
  let later = null;
  for (let i = 0; i < 10 && !later; i++) later = MT.push(S, feedWin(t += 5000), ctxOf(st)).nudge;
  assert.ok(later, 'it comes once the typing has stopped for ' + MT.TALK_HOLD + ' s and the scrolling goes on');
  S = MT.newMeter(); t = T;
  for (let i = 0; i < 400; i++) { t += 5000; if (t >= due.t) break; MT.push(S, feedWin(t), ctxOf(st)); }
  MT.push(S, dm(t - 5000), ctxOf(st));
  assert.ok(MT.push(S, feedWin(t), ctxOf(st)).nudge, 'a chat window on another site does not hold a due nudge on the feed site');
  // a resting site: the feed is covered, the messages are not
  S = MT.newMeter(); t = T;
  S.rest['instagram.com'] = { until: t + 10 * U.MIN, minutes: 10, since: t };
  assert.equal(MT.push(S, feedWin(t += 5000, { host: 'www.instagram.com', site: 'instagram.com' }), ctxOf(st)).block.kind, 'rest');
  assert.equal(MT.push(S, dm(t += 5000), ctxOf(st)).block, null, 'its DMs stay open');
});

test('easing off: two pushbacks in a day make every nudge gentler until midnight, and nudges still come', () => {
  const T = new Date(2026, 10, 5, 9).getTime();
  const S = MT.newMeter();
  assert.equal(MT.notePushback(S, T), false, 'one pushback is not enough');
  assert.equal(MT.easing(S, T), false);
  assert.equal(MT.notePushback(S, T + 60000), true, 'the second one starts it');
  assert.equal(MT.notePushback(S, T + 120000), false, 'and says so only once');
  assert.equal(MT.easing(S, T + 8 * U.HOUR), true);
  // strict would normally dim from the first nudge and ask for typing by the third
  const st = settings({ strictness: 'strict' });
  let t = T + 180000; const seen = [];
  for (let i = 0; i < 4; i++) {
    const r = runUntilNudge(S, st, t);
    assert.ok(r.nudge, 'nudges still come');
    seen.push(r.nudge); t = r.t;
    assert.equal(S.meter, 0, 'the next one only after a full limit');
  }
  for (const n of seen) {
    assert.ok(n.level <= 2 && n.countdown === 0 && n.ackCountdown === 0 && !n.typed && n.allowAck, JSON.stringify(n.plan));
    assert.ok(n.plan.soften && n.plan.rules.includes('rule-ease'));
  }
  // a site you keep coming back to still closes for a while when easing off (easing used to cancel that, which made
  // it worth faking); the gentleness is in the voice, the waits and the typing
  const h = PO.newSiteHist(); h.left = t - 60000; h.backs = [t - 2000, t - 1000];
  const pl = PO.plan({ level: 2, typed: true, breaks: 0, ease: true }, { state: 'back', medium: 'feed' }, h, st, t, U.dayKey(t));
  assert.deepEqual([pl.rest, pl.typed, pl.allowAck], [10, false, true]);
  const plain = PO.plan({ level: 2, typed: true, breaks: 0 }, { state: 'back', medium: 'feed' }, h, st, t, U.dayKey(t));
  assert.equal(plain.rest > 0, true, 'without easing it would close the site for a while');
  assert.equal(plain.restWhy, 'back', 'and it knows which rule did it, so the screen can say so');
  // the next day is normal again, and pushbacks on different days do not add up
  assert.equal(MT.easing(S, T + 24 * U.HOUR), false);
  const S2 = MT.newMeter();
  MT.notePushback(S2, T); assert.equal(MT.notePushback(S2, T + 24 * U.HOUR), false);
});

test('"Back to …" titles: no unread count, no site name, cut at a word, never empty, never splitting an emoji', () => {
  const c = (t) => U.cleanTitle(t, 'docs.google.com');
  assert.equal(c('(3) Inbox - someone@gmail.com - Gmail'), 'Inbox');
  assert.equal(c('Quarterly report - Google Docs'), 'Quarterly report');
  assert.equal(c('Chapter 3: Methods | Overleaf, Online LaTeX Editor'), 'Chapter 3: Methods');
  assert.equal(c('How to reverse a list in Python without creating a copy - Stack Overflow'), 'How to reverse a list in…');
  assert.equal(c(''), 'docs.google.com'); assert.equal(c('   '), 'docs.google.com');
  // a page without a title: the browser shows its address instead, which is no label
  assert.equal(U.cleanTitle('work-audit.com:8766/article.html?w=3', 'work-audit.com', 0, 'https://www.work-audit.com:8766/article.html?w=3'), 'work-audit.com');
  assert.equal(U.cleanTitle('https://example.org/a/b', 'example.org', 0, 'https://example.org/a/b'), 'example.org');
  assert.equal(U.cleanTitle('Example Domain', 'example.org', 0, 'https://example.org/'), 'Example Domain', 'a real title stays');
  assert.equal(c('"Quoted title"'), 'Quoted title', 'its own quotes go, so there are never two pairs');
  assert.equal(c('‮evil reversed‬ text'), 'evil reversed text', 'direction overrides are taken out');
  assert.ok(Array.from(c('😀'.repeat(40))).every((ch) => ch === '😀' || ch === '…'), 'an emoji is never cut in half');
  assert.ok(Array.from(c('x'.repeat(60))).length <= 29);
});

test('abuse: one daily allowance of free time covers every way out, so nothing can be pressed again and again', () => {
  const t0 = new Date(2026, 10, 5, 9).getTime();
  // the popup's planned break used to have no limit at all: press 15 minutes, and again when it ends
  let C = K.newCommit(), t = t0, got = 0;
  for (let i = 0; i < 50; i++) { const r = K.startBreak(C, 'reddit.com', 15, t, 'break'); if (r.ok) got += 15; t += 16 * U.MIN; }
  assert.equal(got, 30, 'two 15-minute breaks on the default 30-minute budget, then none');
  assert.equal(K.freeLeft(C, t), 0);
  // hopping between sites with the arrival bar's breaks draws from the same allowance
  C = K.newCommit(); got = 0;
  for (const site of ['reddit.com', 'x.com', 'youtube.com', 'instagram.com', 'tiktok.com']) { if (K.startBreak(C, site, 15, t0, 'break').ok) got += 15; }
  assert.equal(got, 30, 'four sites in an hour used to give 60 minutes');
  // only lengths that fit: with 8 minutes left a 15-minute break is refused, a 5-minute one is not
  C = K.newCommit(); K.spendFree(C, 22, t0, 'keep');
  assert.equal(K.startBreak(C, 'x.com', 15, t0).ok, false);
  assert.equal(K.startBreak(C, 'x.com', 5, t0).ok, true);
  // a new day, a new allowance
  assert.equal(K.freeLeft(C, t0 + U.DAY), 30);
  // the extra 2 minutes of a break are free time too
  C = K.newCommit(); K.startBreak(C, 'x.com', 15, t0); K.spendFree(C, 15, t0, 'keep');
  assert.equal(K.endBreak(C, 'x.com', 'extend', t0 + 15 * U.MIN), false, 'none left: no extension');
});

test('abuse: asking for a pause every time the last one ends cannot fill the day', () => {
  const t0 = new Date(2026, 10, 5, 9).getTime();
  const C = K.newCommit();
  let paused = 0;
  for (let t = t0; t < t0 + 15 * U.HOUR; t += U.MIN) {
    K.tick(C, t);
    if (K.isPaused(C, t)) { paused++; continue; }
    if (!C.pause.pending) K.requestPause(C, 15, t); // ask again the moment it is possible
  }
  // two quick pauses (30), then each further one waits 1 h, 2 h, 4 h, 8 h: about 3 more in a 15-hour day
  assert.ok(paused <= 90, 'paused for ' + paused + ' minutes in 15 hours (it used to be 15 in every 25 minutes: 9 hours)');
  assert.ok(paused >= 30, 'the two quick pauses still work');
});

test('abuse: "Keep going", "That\'s wrong", a closed site opened early, easing off', () => {
  const st = settings({ limitMin: 2 }), T = new Date(2026, 10, 5, 9).getTime();
  // "Keep going" once the day's free time is used up: 2 minutes, and the nudge asks for the typed sentence
  let S = MT.newMeter();
  let r = MT.applyAction(S, 'keep', T, 'x.com', st, { freeOut: true });
  assert.equal(r.minutes, 2); assert.equal(S.snoozeUntil, T + 2 * U.MIN);
  r = MT.applyAction(MT.newMeter(), 'keep', T, 'x.com', st, {});
  assert.equal(r.minutes, st.snoozeMin);
  const h0 = PO.newSiteHist();
  const out = PO.plan({ level: 1, typed: false, breaks: 0, freeOut: true }, { state: 'fresh', medium: 'feed' }, h0, st, T, U.dayKey(T));
  assert.ok(out.typed && out.noBreakChip && out.excludePrimary.indexOf('break') >= 0 && out.rules.includes('rule-free-time'));
  assert.equal(MT.applyAction(MT.newMeter(), 'break', T, 'x.com', st, { freeOut: true, fresh: true }).ok, false, 'no break once it is used up');
  // "That's wrong": only the first tap in an hour buys quiet (it once grew 10, 20, 30, then shrank 10, 5), none once
  // free time is out, and after two taps in a day the button is gone on that site until midnight
  S = MT.newMeter(); const big = settings({ overridesPerHour: 4 });
  assert.equal(MT.wrongHidden(S, 'reddit.com', T), false);
  const q = [1, 2, 3].map((i) => MT.applyAction(S, 'wrong', T + i * 1000, 'reddit.com', big, {}).minutes);
  assert.deepEqual(q, [10, 0, 0]);
  assert.equal(MT.wrongHidden(S, 'reddit.com', T + 5000), true, 'gone after two taps today');
  assert.equal(MT.wrongHidden(S, 'x.com', T + 5000), false, 'only on that site');
  assert.equal(MT.wrongHidden(S, 'reddit.com', T + U.DAY), false, 'back tomorrow');
  const S1 = MT.newMeter(); MT.applyAction(S1, 'wrong', T, 'reddit.com', big, {});
  assert.equal(MT.wrongHidden(S1, 'reddit.com', T + 1000), false, 'one tap leaves it');
  assert.equal(MT.applyAction(MT.newMeter(), 'wrong', T, 'reddit.com', big, { freeOut: true }).minutes, 0);
  // a closed site opened early: open for the "Keep going" time, then closed again for the rest of its time
  S = MT.newMeter(); S.rest['reddit.com'] = { until: T + 30 * U.MIN, minutes: 30, since: T };
  r = MT.liftBlock(S, 'reddit.com', T, st, {});
  assert.equal(r.minutes, st.snoozeMin);
  assert.equal(MT.resting(S, 'reddit.com', T + 60000), null, 'open for now');
  assert.ok(MT.resting(S, 'reddit.com', T + (st.snoozeMin + 1) * U.MIN), 'closed again afterwards (one "Keep going" used to cancel all 30 minutes)');
  // easing off: at most 2 days in any 7
  S = MT.newMeter(); let days = 0;
  for (let d = 0; d < 7; d++) { const t = T + d * U.DAY; MT.notePushback(S, t); if (MT.notePushback(S, t + 1000)) days++; }
  assert.equal(days, 2);
  // hopping from one feed to the next: each closure today is longer than the last, on any site
  const hb = PO.newSiteHist(); hb.left = T - 60000; hb.backs = [T - 2000, T - 1000];
  const third = PO.plan({ level: 2, typed: false, breaks: 0, restsToday: 2 }, { state: 'back', medium: 'feed' }, hb, st, T, U.dayKey(T));
  assert.equal(third.rest, 30, 'a fresh site still closes for 30 minutes after two closures elsewhere today');
});

test('abuse: tapping "I\'m focused" again and again on a feed does not teach it that feeds are fine', () => {
  const Lr = L.newLearner(), t = new Date(2026, 10, 5, 9).getTime();
  const z = M.standardize(M.inputs({ itemsInView: 6, mediaShare: 0.8, textShare: 0.05, itemsSeen: 1 }), M.SEED);
  const ex = { z, site: 'reddit.com', hb: 3, prior: 0.8, intent: 0, global: M.globalLogit(z, M.SEED) };
  for (let i = 0; i < 30; i++) L.learn(Lr, ex, 'focused', t + i * 1000, 0);
  const once = L.newLearner(); L.learn(once, ex, 'focused', t, 0);
  const P = Lr.personal;
  assert.equal(P.site['reddit.com'], once.personal.site['reddit.com'], 'thirty taps in a day count as one');
  assert.equal(P.b, 0, 'nothing leaks into every other site'); assert.ok(P.w.every((x) => x === 0));
});

test('meter: escalation ladders for standard, strict and gentle', () => {
  const T = new Date(2026, 10, 5, 9).getTime();
  let S = MT.newMeter(), t = T; const seq = [];
  for (let i = 0; i < 5; i++) { const r = runUntilNudge(S, settings(), t); seq.push([r.nudge.level, r.nudge.countdown]); t = r.t; }
  assert.deepEqual(seq, [[1, 0], [2, 10], [2, 20], [2, 40], [2, 60]]);
  S = MT.newMeter();
  const s1 = runUntilNudge(S, settings({ strictness: 'strict' }), T);
  assert.deepEqual([s1.nudge.level, s1.nudge.countdown], [2, 10]);
  S = MT.newMeter(); t = T; const g = [];
  for (let i = 0; i < 3; i++) { const r = runUntilNudge(S, settings({ strictness: 'gentle' }), t); g.push(r.nudge.level); t = r.t; }
  assert.deepEqual(g, [1, 1, 2]);
});

test('private windows: the normal windows\' nudges and feed time today count, so switching is not a fresh start', () => {
  const T = new Date(2026, 10, 5, 9).getTime();
  // a fresh (private) meter alone starts the ladder at a corner card
  assert.equal(runUntilNudge(MT.newMeter(), settings(), T).nudge.level, 1);
  // after two nudges in normal windows this hour (one of them dimmed), its first nudge is the next step up the ladder
  const a = runUntilNudge(MT.newMeter(), settings(), T, feedWin, 400, { other: { nudges: 2, high: 1, driftSec: 0, rests: 0 } });
  assert.deepEqual([a.nudge.level, a.nudge.countdown], [2, MT.WAITS[1]]);
  // and the day's feed budget already used up in normal windows makes it ask for the typed sentence
  const st = settings({ budgetMin: 30 });
  const b = runUntilNudge(MT.newMeter(), st, T, feedWin, 400, { other: { nudges: 1, high: 0, driftSec: 31 * 60, rests: 0 } });
  assert.equal(b.nudge.level, 3);
  assert.ok(b.nudge.typed && b.nudge.overBudget);
});

test('meter: first nudge after the limit, two visible tabs do not double-count, tab gate holds', () => {
  const T = new Date(2026, 10, 5, 9).getTime();
  let S = MT.newMeter();
  const r = runUntilNudge(S, settings(), T);
  assert.ok(r.t - T >= 120000 && r.t - T <= 135000, 'nudge at about 2 minutes: ' + (r.t - T));
  // two feeds visible side by side (two windows every 5 s): the meter must still fill by elapsed time
  S = MT.newMeter(); let t = T, at = null;
  const xWin = (tt) => feedWin(tt, { host: 'x.com', site: 'x.com' });
  for (let i = 0; i < 100 && !at; i++) {
    t += 5000;
    const a = MT.push(S, feedWin(t), ctxOf(settings({ limitMin: 3 })));
    const b = MT.push(S, xWin(t + 10), ctxOf(settings({ limitMin: 3 })));
    if (a.nudge || b.nudge) at = t;
  }
  assert.ok(at !== null && at - T >= 170000 && at - T <= 190000, 'two windows at once must not double the fill rate: ' + (at - T));
  // a feed you are scrolling next to an idle visible document: still fills at the normal rate
  S = MT.newMeter(); t = T; at = null;
  const idleDoc = (tt) => artWin(tt, { activeSecs: 0, scrollPx: 0 });
  for (let i = 0; i < 100 && !at; i++) {
    t += 5000;
    const a = MT.push(S, feedWin(t), ctxOf(settings({ limitMin: 3 })));
    const b = MT.push(S, idleDoc(t + 2500), ctxOf(settings({ limitMin: 3 })));
    if (a.nudge || b.nudge) at = t;
  }
  assert.ok(at !== null && at - T <= 190000, 'idle second window does not slow the meter: ' + (at - T));
  // feed for 3 minutes, then the user switches to an article: no nudge on the article tab
  S = MT.newMeter(); t = T;
  for (let i = 0; i < 20; i++) { t += 5000; MT.push(S, feedWin(t), ctxOf(settings({ limitMin: 2 }))); }
  let fired = false;
  for (let i = 0; i < 12; i++) { t += 5000; if (MT.push(S, artWin(t), ctxOf(settings({ limitMin: 2 }))).nudge) fired = true; }
  assert.equal(fired, false, 'tab gate: the article tab does not look like a feed');
});

test('meter: keep going spends an override and snoozes; repeated Got it waits; That\'s wrong quiets only while one is left', () => {
  const T = new Date(2026, 10, 5, 9).getTime(), st = settings({ overridesPerHour: 2 });
  const S = MT.newMeter();
  let r = runUntilNudge(S, st, T);
  assert.equal(MT.applyAction(S, 'keep', r.t, 'reddit.com', st).ok, true);
  const r2 = runUntilNudge(S, st, r.t);
  assert.ok(r2.t - r.t >= st.snoozeMin * 60000, 'no nudge during the snooze');
  const w = MT.applyAction(S, 'wrong', r2.t, 'reddit.com', st);
  assert.equal(w.quiet, true, 'one "Keep going" was left, so "That\'s wrong" buys quiet');
  const r3 = runUntilNudge(S, st, r2.t);
  assert.ok(r3.t - r2.t >= 10 * 60000, 'site quiet for 10 minutes');
  assert.equal(MT.applyAction(S, 'keep', r3.t, 'reddit.com', st).ok, false, 'two per hour, both spent');
  const w2 = MT.applyAction(S, 'wrong', r3.t + 1, 'reddit.com', st);
  assert.equal(w2.quiet, false, 'no "Keep going" left: recorded and learned, but no quiet (rule-wrong)');
  const S2 = MT.newMeter(), st2 = settings({ overridesPerHour: 4 });
  const a = runUntilNudge(S2, st2, T);
  MT.applyAction(S2, 'ack', a.t, 'reddit.com', st2, { latencySec: 6 });
  const b = runUntilNudge(S2, st2, a.t, feedWin, 400, {});
  assert.ok(b.nudge, 'nudged again');
  assert.equal(b.nudge.allowAck, false, 'a "Got it" followed by more scrolling: the next nudge has no free dismiss');
});

test('response map: a tune-out switches tactics, returns start half full, and repeats make the site rest', () => {
  const T = new Date(2026, 10, 5, 9).getTime(), st = settings({ overridesPerHour: 3 });
  const S = MT.newMeter();
  const ctxS = ctxOf(st);
  let t = T, n1 = null;
  for (let i = 0; i < 400 && !n1; i++) { t += 5000; n1 = MT.push(S, feedWin(t), ctxS).nudge; }
  assert.equal(n1.ctx.key, 'feed/fresh'); assert.equal(n1.allowAck, true);
  MT.markShown(S, 'reddit.com', 'card', t);
  MT.applyAction(S, 'ack', t, 'reddit.com', st, { latencySec: 2 });
  let spent = null;
  for (let i = 0; i < 3; i++) { t += 5000; spent = MT.push(S, feedWin(t), ctxS).spent || spent; }
  assert.ok(spent && spent.left === 2, '"Got it" plus a minute more of scrolling spends a "Keep going": ' + JSON.stringify(spent));
  let n2 = null;
  for (let i = 0; i < 400 && !n2; i++) { t += 5000; n2 = MT.push(S, feedWin(t), ctxS).nudge; }
  assert.equal(n2.ctx.key, 'feed/habituated');
  assert.ok(n2.level >= 2 && n2.allowAck === false);
  assert.deepEqual(n2.plan.excludeKinds, ['card'], 'never the kind you just tuned out');
  assert.equal(n2.plan.requireAfter, true, 'the page changes if you stay');
  assert.ok(n2.typed === false, 'one reflex is not yet two');
  // two more tune-outs within the hour, and the site rests
  let rest = null;
  for (let k = 0; k < 3 && !rest; k++) {
    MT.applyAction(S, 'wrong', t, 'reddit.com', settings({ overridesPerHour: 0 }));
    for (let i = 0; i < 400 && !rest; i++) {
      t += 5000;
      const r = MT.push(S, feedWin(t), ctxS);
      if (r.block && r.block.fresh) rest = r.block;
      else if (r.nudge) break;
    }
  }
  assert.ok(rest && rest.kind === 'rest' && rest.minutes === 10, 'third tune-out within the hour rests the site for 10 minutes: ' + JSON.stringify(rest));
  t += 5000;
  assert.equal(MT.push(S, feedWin(t), ctxS).block.kind, 'rest', 'still resting');
  assert.equal(MT.liftBlock(S, 'reddit.com', t, st).ok, false, 'each tune-out spent a "Keep going": none left to lift it');
  assert.equal(MT.liftBlock(S, 'reddit.com', t, settings({ overridesPerHour: 4 })).ok, true, 'with one left, a "Keep going" lifts it');
  assert.equal(MT.push(S, feedWin(t + 5000), ctxS).block, null);
  // leaving on a nudge, then coming back within 30 minutes: the meter starts half full and the context is "came back"
  const S3 = MT.newMeter();
  let t3 = T, n = null;
  for (let i = 0; i < 400 && !n; i++) { t3 += 5000; n = MT.push(S3, feedWin(t3), ctxS).nudge; }
  MT.applyAction(S3, 'close', t3, 'reddit.com', st);
  t3 += 5 * U.MIN;
  let ret = false, back = null;
  for (let i = 0; i < 400 && !back; i++) { t3 += 5000; const r = MT.push(S3, feedWin(t3), ctxS); ret = ret || r.ret; back = r.nudge; }
  assert.ok(ret, 'the return is noticed');
  assert.equal(back.ctx.key, 'feed/back'); assert.equal(back.allowAck, false);
});

test('response map: responses are told apart by behaviour, and the map is consistent', () => {
  assert.deepEqual(PO.checkMap(), []);
  const c = PO.classify;
  assert.equal(c({ action: 'close', leftSec: 2 }), 'left');
  assert.equal(c({ action: 'close', leftSec: 2, back10: true }), 'cameBack');
  assert.equal(c({ action: 'back', leftSec: 3, movedFeed: true }), 'movedFeed');
  assert.equal(c({ action: 'ack', latencySec: 6, leftSec: 200 }), 'leftLater');
  assert.equal(c({ action: 'ack', latencySec: 6, keptScrolling: true }), 'tunedOut');
  assert.equal(c({ action: 'ack', latencySec: 1.5 }), 'tunedOut', 'a reflex');
  assert.equal(c({ action: 'ack', latencySec: 8, settledShare: 0.9 }), 'settled');
  assert.equal(c({ action: null, keptScrolling: false, settledShare: 0 }), 'tunedOut', 'no answer and still there');
  assert.equal(c({ action: 'keep' }), 'keptGoing');
  assert.equal(c({ action: 'close', leftSec: 2, paused: true }), 'pushedBack');
  assert.equal(c({ action: 'wrong', leftSec: 2 }), 'wrong');
  assert.equal(PO.rewardOf('wrong'), null);
  assert.equal(PO.rewardOf('left'), 1);
  // every gene value the map names exists, and every context has a node
  for (const n of PO.NODES.filter((x) => x.gene && x.gene.indexOf(':') > 0)) {
    const [g, v] = n.gene.split(':');
    assert.ok(N.GENES[g] && N.GENES[g].map(String).indexOf(v) >= 0, n.id + ' ' + n.gene);
  }
  assert.equal(PO.CONTEXTS.length, P.CONTEXTS);
  // gentle steps up after a tune-out, and rests after 4 tune-outs (instead of 3)
  const h = PO.newSiteHist(), now = 1e12; h.tuned = [now - 1000, now - 2000, now - 3000];
  const pl = PO.plan({ level: 1 }, { state: 'habituated' }, h, { strictness: 'gentle' }, now, 'd');
  assert.equal(pl.rest, 0); assert.equal(pl.level, 2); assert.equal(pl.typed, true);
  h.tuned.push(now - 4000);
  const pl2 = PO.plan({ level: 1 }, { state: 'habituated' }, h, { strictness: 'gentle' }, now, 'd');
  assert.equal(pl2.rest, 10);
});

test('migration: v0.4 answers become examples with the page shape of the minute before', () => {
  const t0 = new Date(2026, 9, 20, 15).getTime();
  const wins = [];
  for (let i = 0; i < 12; i++) wins.push({ t: t0 + i * 5000, dur: 5, host: 'www.reddit.com', itemsInView: 6, mediaShare: 0.7, textShare: 0.05, itemsSeen: 1, shapeSamples: 5 });
  wins.push({ t: t0, dur: 5, host: 'www.reddit.com', synthetic: true, itemsInView: 0, mediaShare: 0, textShare: 0, itemsSeen: 0, shapeSamples: 5 });
  const fb = [{ t: t0 + 60000, kind: 'nudge-shown', host: 'www.reddit.com' }, { t: t0 + 61000, kind: 'nudge-action', action: 'ack', host: 'www.reddit.com' },
    { t: t0 + 62000, kind: 'user', action: 'drifting', host: 'www.reddit.com' }, { t: t0 + 63000, kind: 'user', action: 'focused', host: 'newtab' }];
  const ex = MG.examples(wins, fb);
  assert.equal(ex.length, 2, 'the answer on a new tab has no windows and is skipped');
  assert.deepEqual(ex.map((e) => e.label), ['ack', 'drifting']);
  assert.equal(ex[0].site, 'reddit.com');
  assert.ok(Math.abs(ex[0].f.itemsInView - 6) < 1e-9 && Math.abs(ex[0].f.itemsSeen - 0.2) < 1e-9, 'synthetic windows are ignored');
  assert.equal(MG.signature(fb), 'v0:3:' + (t0 + 61000) + ':' + (t0 + 63000));
  assert.equal(MG.looksLikeWindows(wins), true); assert.equal(MG.looksLikeFeedback(wins), false);
});

test('meter: breaks and pauses hold the meter; a task intent fills it twice as fast', () => {
  const T = new Date(2026, 10, 5, 9).getTime();
  let S = MT.newMeter();
  const none = runUntilNudge(S, settings(), T, feedWin, 100, { intent: { kind: 'break' } });
  assert.equal(none.nudge, null);
  assert.ok(S.day.breakSec > 0 && S.day.driftSec === 0);
  S = MT.newMeter();
  const fast = runUntilNudge(S, settings({ limitMin: 4 }), T, feedWin, 400, { intent: { kind: 'task' } });
  assert.ok(fast.t - T <= 130000, 'here-for-one-thing halves the limit: ' + (fast.t - T));
});

test('nudge rendering never leaves a placeholder and falls back when there is no tab to go back to', () => {
  for (const v of N.STARTER_CATALOG.variants) {
    const out = N.render(v, { site: 'reddit.com', mins: 6, limit: 5, scrollPx: 30000, viewportH: 900, plan: 'stand up and stretch', backTitle: '' });
    assert.ok(!/\{\w+\}/.test(out.title + out.body), out.title + out.body);
    if (v.g.primary === 'back') assert.equal(out.primary, 'close');
  }
  assert.equal(N.validateCatalog({ version: 1, variants: [{ id: 1, g: { kind: 'evil', tone: 'warm', delay: 0, primary: 'close' }, a: 1, b: 1 }] }), null);
  const ok = N.validateCatalog({ version: 2, variants: [{ id: 9, g: { kind: 'card', tone: 'warm', delay: 3, primary: 'close' }, a: 4, b: 2, extra: '<script>' }] });
  assert.equal(ok, null, 'a 1.0 variant (no after-effect gene) is dropped');
  const ok2 = N.validateCatalog({ version: 2, variants: [{ id: 9, g: { kind: 'card', tone: 'warm', delay: 3, primary: 'close', after: 'grey' }, a: 4, b: 2, extra: '<script>' }] });
  assert.deepEqual(Object.keys(ok2.variants[0]).sort(), ['a', 'b', 'c', 'g', 'id']);
  const grey = N.render(ok2.variants[0], { site: 'x.com', mins: 3, limit: 5 });
  assert.equal(grey.after, 'grey'); assert.match(grey.afterLine, /x\.com goes grey/);
});

test('a known video category replaces the site terms, both when scoring and when learning', () => {
  const l = L.newLearner();
  const f = { itemsInView: 0.5, mediaShare: 0.55, textShare: 0.05, itemsSeen: 0 };
  const z = M.standardize(M.inputs(f), M.SEED);
  const ex = { z, site: 'youtube.com', hb: 3, cat: 'Education', global: M.globalLogit(z, M.SEED) };
  for (let i = 0; i < 5; i++) L.learn(l, ex, 'wrong', 1e12 + i, 0);
  assert.equal(l.personal.site['youtube.com'], undefined, 'answers on lecture pages do not move the youtube.com offset');
  assert.ok(l.personal.cat['Education'] < 0);
  l.personal.site['youtube.com'] = 1.5; // e.g. learned from Shorts
  const s = M.score(f, { site: 'youtube.com', cat: 'Education', prior: 0.8 }, M.SEED, l.personal);
  assert.equal(s.parts.site, 0); assert.equal(s.parts.prior, 0);
  assert.ok(M.score(f, { site: 'youtube.com' }, M.SEED, l.personal).parts.site === 1.5, 'without a category the site offset applies');
});

test('the shared model learns from its own prediction, not the residual after the personal layer', () => {
  const l = L.newLearner();
  const z = M.standardize(M.inputs({ itemsInView: 6, mediaShare: 0.7, textShare: 0.06, itemsSeen: 0.25 }), M.SEED);
  const ex = { z, site: 'pinterest.com', hb: 2, global: M.globalLogit(z, M.SEED) };
  l.personal.site['pinterest.com'] = -2; // the personal layer already says "fine for this person"
  L.learn(l, ex, 'wrong', 1e12, 0);
  const gBias = l.acc.g0[4];
  assert.ok(gBias > 0.9, 'global error stays large (the global model alone still says feed): ' + gBias);
});

test('only randomly picked nudges are reported, and over-long updates are refused', () => {
  const rng = U.seeded(4), b = B.newBandit(), cat = N.STARTER_CATALOG;
  let ex = 0;
  for (let i = 0; i < 2000; i++) { const v = B.choose(b, cat, 2, rng); if (v.explore) ex++; }
  assert.ok(Math.abs(ex / 2000 - B.EXPLORE) < 0.03, 'explore share ' + ex / 2000);
  const t = new Date(2026, 10, 5, 12).getTime();
  B.logEvent(b, { t, id: 1, level: 1, r: 1, x: true }, t);
  B.logEvent(b, { t, id: 2, level: 1, r: 0, x: false }, t);
  assert.deepEqual(B.eventsOn(b, U.dayKey(t)).map((e) => e.id), [1]);
  const long = { schema: P.SCHEMA, client: 't', g: [2, 2, -2, 2, 0], s: [[0, 0]], sv: 1, e: [], c: [], a: 0 };
  assert.match(P.validateReport(long), /too long/);
  let refused = 0;
  for (let i = 0; i < 5000; i++) {
    const r = P.buildReport({ gradient: [1, 0, 0, 0, 0], examples: 9, siteCount: 10, siteCategoryOf: () => 0 }, rng);
    if (P.validateReport(r, { siteCount: 10 })) refused++;
  }
  assert.equal(refused, 0, 'honest updates are never refused by the length check');
});

test('work that looks like a feed is not one; known feeds, racing past, autoplay, hopping and leisure videos still count', () => {
  const T = new Date(2026, 10, 5, 9).getTime(), st = settings({ limitMin: 2 });
  const shape = { dur: 5, activeSecs: 3, itemsSeen: 0, itemsInView: 1, mediaShare: 0.95, textShare: 0, shapeSamples: 5, scrollPx: 0, scrollEvents: 0 };
  const ctxFor = (extra) => ({ settings: st, paused: false, intent: null, score: (f, site) => M.score(f, Object.assign({ site }, extra), M.SEED) });
  const watch = (host, site, extra, each) => { const S = MT.newMeter(); let t = T, nudged = false, last = null;
    for (let i = 0; i < 120; i++) { t += 5000; last = MT.push(S, Object.assign({ ts: t, host, site }, shape, each ? each(i) : {}), ctxFor(extra)); nudged = nudged || !!last.nudge; }
    return { nudged, meter: S.meter, last }; };
  const video = { videoSecs: 5 };
  let r = watch('viewer.example', 'viewer.example', {});
  assert.ok(r.last.p >= 0.5 && r.last.still && !r.nudged && r.meter === 0, 'a PDF or drawing board looks like pictures but never fills the meter');
  r = watch('stream.example', 'stream.example', {}, () => video);
  assert.ok(r.last.still && !r.nudged, 'a film on a site with no leaning');
  r = watch('www.youtube.com', 'youtube.com', { cat: 'Education' }, () => video);
  assert.ok(r.last.still && !r.nudged, 'a lecture');
  r = watch('www.youtube.com', 'youtube.com', { cat: 'Entertainment' }, () => video);
  assert.ok(!r.last.still && r.nudged, 'an entertainment video still counts');
  r = watch('www.youtube.com', 'youtube.com', { prior: 0.3 }, () => video);
  assert.ok(!r.last.still && r.nudged, 'a video with no known category, on a site that leans feed, still counts');
  r = watch('stream.example', 'stream.example', {}, (i) => (i === 30 ? Object.assign({ urlChanges: 1, urlAutoChanges: 1 }, video) : video));
  assert.ok(r.nudged, 'one video starting the next by itself counts');
  r = watch('stream.example', 'stream.example', {}, (i) => (i % 20 === 0 ? Object.assign({ urlChanges: 1 }, video) : video));
  assert.ok(r.nudged, 'opening one video after another counts');
  r = watch('recycled.example', 'recycled.example', {}, () => ({ scrollPx: 900, scrollEvents: 12 }));
  assert.ok(!r.last.still && r.nudged, 'heavy scrolling counts even where no cards can be seen');
  r = watch('viewer.example', 'viewer.example', {}, () => ({ scrollPx: 100, scrollEvents: 2 }));
  assert.ok(r.last.still && !r.nudged, 'reading down a document does not');
  r = watch('www.reddit.com', 'reddit.com', { prior: 0.8 });
  assert.ok(!r.last.still && r.nudged, 'a pause on a feed site is still the feed');
  // opening a feed site without ever scrolling or playing video (e.g. checking top-bar chats/notifications) stays still
  const S0 = MT.newMeter(); S0.meter = 90; S0.lastTs = T;
  let pre = null;
  for (let i = 1; i <= 40; i++) {
    pre = MT.push(S0, Object.assign({ ts: T + i * 5000, host: 'www.reddit.com', site: 'reddit.com' }, shape), Object.assign(ctxFor({ prior: 0.8 }), { unengaged: true }));
  }
  assert.ok(pre.still && !pre.ownDrift && !pre.nudge && S0.meter === 90, 'before any feed scroll or video, a feed site neither fills nor launders the meter');
  const post = MT.push(S0, Object.assign({ ts: T + 41 * 5000, host: 'www.reddit.com', site: 'reddit.com' }, shape, { scrollPx: 240, scrollEvents: 3 }), Object.assign(ctxFor({ prior: 0.8 }), { unengaged: false }));
  assert.ok(!post.still && post.ownDrift && S0.meter > 90, 'once feed scrolling begins, the meter engages immediately');
  // the cases people asked about: scrolling a panel of templates on a known tool, and paging through pictures at a person's pace
  const paging = (i) => ({ itemsSeen: i % 3 === 0 ? 2 : 0, itemsInView: 4, scrollPx: i % 3 === 0 ? 500 : 0, scrollEvents: i % 3 === 0 ? 4 : 0 });
  r = watch('www.canva.com', 'canva.com', { prior: -1.5 }, () => ({ itemsSeen: 3, itemsInView: 6, scrollPx: 900, scrollEvents: 10 }));
  assert.ok(r.last.still && !r.nudged && r.meter === 0, 'a known work tool never fills, even at speed');
  r = watch('reader.example', 'reader.example', {}, paging);
  assert.ok(r.last.still && !r.nudged, 'a picture book or slides at a reading pace, on a site nobody listed');
  r = watch('fastgrid.example', 'fastgrid.example', {}, () => ({ itemsSeen: 3, itemsInView: 6, scrollPx: 600, scrollEvents: 10 }));
  assert.ok(!r.last.still && r.nudged, 'an unlisted feed racing past is still caught');
  // a full meter from a feed can't fire on the PDF you moved to, and that PDF wears it down
  const S = MT.newMeter(); S.meter = 200; S.lastTs = T;
  const a = MT.push(S, Object.assign({ ts: T + 5000, host: 'viewer.example', site: 'viewer.example' }, shape), ctxFor({}));
  const b = MT.push(S, Object.assign({ ts: T + 10000, host: 'viewer.example', site: 'viewer.example' }, shape), ctxFor({}));
  assert.ok(!a.nudge && !b.nudge && S.meter < 200);
});

test('the map exports as an Obsidian vault whose every [[link]] resolves, plus a page and a canvas', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dgmap-'));
  execFileSync(process.execPath, [path.join(__dirname, '../../tools/map-export.js'), out]);
  const vault = path.join(out, 'DriftGuard map');
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== '.obsidian') walk(p); } else if (f.endsWith('.md')) files.push(p); } };
  walk(vault);
  assert.equal(files.length, PO.NODES.length + 1, 'one note per node plus the home note');
  const names = new Set(files.map((f) => path.basename(f, '.md')));
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g)) assert.ok(names.has(m[1]), path.basename(f) + ' links to a missing note: ' + m[1]);
  const canvas = JSON.parse(fs.readFileSync(path.join(vault, 'DriftGuard map.canvas'), 'utf8'));
  for (const n of canvas.nodes.filter((x) => x.type === 'file')) assert.ok(fs.existsSync(path.join(vault, n.file)), n.file);
  const graph = JSON.parse(fs.readFileSync(path.join(vault, '.obsidian', 'graph.json'), 'utf8'));
  assert.equal(graph.colorGroups.length, 7);
  assert.ok(/10x Blocker Response Map/.test(fs.readFileSync(path.join(out, 'index.html'), 'utf8')));
});

test('after a failure, devices wait longer each time and spread out, so an outage does not end in a stampede', () => {
  const mid = (f) => U.backoffMs(f, () => 0.5);
  assert.equal(mid(1), 5 * U.MIN);
  assert.equal(mid(2), 10 * U.MIN);
  assert.equal(mid(7), 320 * U.MIN);
  assert.equal(mid(30), 6 * U.HOUR, 'never more than 6 hours');
  const rng = U.seeded(9), first = Array.from({ length: 200 }, () => U.backoffMs(1, rng));
  assert.ok(Math.min(...first) >= 2.5 * U.MIN && Math.max(...first) <= 7.5 * U.MIN);
  assert.ok(Math.max(...first) - Math.min(...first) > 3 * U.MIN, 'retries are spread out, not synchronised');
});

test('the stated privacy level of the model update is the exact one for the Gaussian mechanism', () => {
  // reference values from scipy (analytic Gaussian mechanism, sensitivity 2, delta 1e-5)
  assert.ok(Math.abs(P.gaussianEpsilon(2, 1e-5) - 4.377) < 0.005);
  assert.ok(Math.abs(P.gaussianEpsilon(4, 1e-5) - 1.993) < 0.005);
  assert.equal(P.budget().model, 24.38);
});

test('bypass paths are closed: ignoring, "That\'s wrong" without a Keep going, breaks, and the typed sentence', () => {
  const T = new Date(2026, 10, 5, 9).getTime(), st = settings({ overridesPerHour: 2 });
  const ctxS = ctxOf(st);
  // 1. ignoring a corner card while scrolling on is a tune-out, like "Got it" followed by scrolling
  let S = MT.newMeter(), t = T, n = null;
  for (let i = 0; i < 400 && !n; i++) { t += 5000; n = MT.push(S, feedWin(t), ctxS).nudge; }
  assert.equal(n.level, 1);
  MT.markShown(S, 'reddit.com', 'card', t);
  MT.watchNudge(S, 'reddit.com', 'n1', t); // what the background does when it shows a nudge
  let spent = null;
  for (let i = 0; i < 3; i++) { t += 5000; spent = MT.push(S, feedWin(t), ctxS).spent || spent; }
  assert.ok(spent && spent.pid === 'n1', 'no answer plus scrolling: tuned out, a "Keep going" spent');
  let n2 = null;
  for (let i = 0; i < 400 && !n2; i++) { t += 5000; n2 = MT.push(S, feedWin(t), ctxS).nudge; }
  assert.equal(n2.ctx.key, 'feed/habituated');
  assert.deepEqual(n2.plan.excludePrimary, ['break'], 'no break offered after a tune-out');
  assert.equal(n2.plan.noBreakChip, true);
  // 2. "That's wrong" with no "Keep going" left only halves the meter, like "Got it"
  const S2 = MT.newMeter(), lim = st.limitMin * 60;
  S2.meter = lim; S2.overrides = [t, t];
  const w = MT.applyAction(S2, 'wrong', t, 'reddit.com', st, {});
  assert.equal(w.quiet, false);
  assert.equal(S2.meter, lim * 0.5, 'half the limit, not a fresh start');
  assert.ok(S2.watch['reddit.com'], 'and more scrolling after it is a tune-out');
  // 3. one free break an hour from a fresh nudge; the next costs a "Keep going"; none left, no break
  const S3 = MT.newMeter();
  const b1 = MT.applyAction(S3, 'break', t, 'reddit.com', st, { fresh: true });
  assert.ok(b1.ok && !b1.spent, 'the first break is free');
  const b2 = MT.applyAction(S3, 'break', t + 60000, 'reddit.com', st, { fresh: true });
  assert.ok(b2.ok && b2.spent && S3.overrides.length === 1, 'the second costs a "Keep going"');
  const b3 = MT.applyAction(S3, 'break', t + 120000, 'reddit.com', st, { fresh: false });
  assert.ok(b3.ok && b3.spent && S3.overrides.length === 2, 'after a tune-out every break costs one');
  assert.equal(MT.applyAction(S3, 'break', t + 180000, 'reddit.com', st, { fresh: true }).ok, false, 'none left: no break');
  // 4. two tune-outs on a site (within 3 hours) make "Keep going" ask for the typed sentence
  const h = PO.newSiteHist(); h.tuned = [t - 2 * U.HOUR, t - 60000];
  const pl = PO.plan({ level: 2, typed: false, breaks: 0 }, { state: 'habituated', medium: 'feed' }, h, st, t, U.dayKey(t));
  assert.equal(pl.typed, true);
  const pl1 = PO.plan({ level: 2, typed: false, breaks: 0 }, { state: 'habituated', medium: 'feed' }, Object.assign(PO.newSiteHist(), { tuned: [t - 60000] }), st, t, U.dayKey(t));
  assert.equal(pl1.typed, false, 'one tune-out is not yet two');
  // the chooser honours the break exclusion, and survives a hostile catalog
  const cat = N.validateCatalog({ version: 9, variants: N.STARTER_CATALOG.variants.map((v) => Object.assign({}, v, { a: 1e308, b: 1e308, c: Array(6).fill([1e308, 1e308]) })) });
  const rng = U.seeded(3);
  for (let i = 0; i < 200; i++) {
    const v = B.choose(B.newBandit(), cat, 2, rng, 1, { excludePrimary: ['break'] });
    assert.ok(v && v.g && v.g.primary !== 'break', 'a variant with genes, never a break: ' + JSON.stringify(v && v.g));
  }
});

test('block list: a trailing dot is the same site; forgetting a site you drift on waits out the cooling-off', () => {
  const c = K.newCommit(), t = 1e12;
  K.propose(c, { blockList: ['reddit.com'] }, t);
  assert.equal(K.blocked(c, 'www.reddit.com.'), 'reddit.com');
  assert.equal(K.blocked(c, 'old.reddit.com.'), 'reddit.com');
  const at = K.proposeForget(c, 'x.com', t);
  assert.equal(at, t + 10 * U.MIN);
  assert.deepEqual(K.tick(c, t + 5 * U.MIN), [], 'not yet');
  assert.deepEqual(K.tick(c, t + 11 * U.MIN), ['forget:x.com']);
  assert.equal(c.settings['forget:x.com'], undefined, 'nothing leaks into the settings');
});

test('support: never on a nudge, a closed site or the picture shield; only the popup, "All set", and the rare ask after "Back to …"', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const SUPPORT = /tipUrl|TIP_URL|TIP_PK|DG_TIP|support\.html|buy me a coffee|support it ♥|Support ♥|supportAsk/i;
  for (const f of ['extension/shield.js', 'extension/src/core/nudges.js', 'extension/src/core/policy.js', 'extension/src/core/meter.js']) {
    assert.ok(!SUPPORT.test(read(f)), f + ' must never mention the support link');
  }
  // the page script has the ask, and nothing else of its own mentions support; it never holds the link (the background opens it)
  const cs = read('extension/content.js');
  const body = (name) => { const i = cs.indexOf('\n  function ' + name + '('); assert.ok(i >= 0, name + ' exists'); const j = cs.indexOf('\n  function ', i + 12); return cs.slice(i, j < 0 ? undefined : j); };
  for (const f of ['showNudge', 'showBlock', 'paintShield', 'showIntentBar', 'showAsk', 'showBreakOver']) assert.ok(!/support|♥/i.test(body(f)), f + ' must never mention support');
  assert.ok(/Is it helping\?/.test(body('showSupportAsk')), 'the ask asks first');
  assert.ok(!/tipUrl|TIP_URL|TIP_PK|DG_TIP|support\.html|gumroad|https?:\/\//i.test(body('showSupportAsk')), 'the ask holds no link');
  // the background asks only right after "Back to …" on a nudge or a closed site, and from one place
  const bg = read('extension/background.js');
  assert.equal((bg.match(/(?<!function )maybeAskSupport\(s, /g) || []).length, 2, 'asked from two places only: "Back to …" on a nudge and on a closed site');
  assert.equal((bg.match(/type: 'supportAsk'/g) || []).length, 1, 'sent from one place');
  const cfg = read('extension/config.js');
  const shipped = (cfg.match(/TIP_URL: '([^']*)'/) || [])[1];
  assert.ok(shipped === '' || /^https:\/\/[^\s?#']+$/.test(shipped), 'TIP_URL is empty or one plain https link, with nothing added to it: ' + shipped);
  assert.ok(/TIP_PK_URL: ''/.test(cfg), 'the shipped source keeps TIP_PK_URL empty until a rupee checkout exists');
  const qr = (cfg.match(/TIP_PK_QR: '([^']*)'/) || [])[1];
  assert.ok(qr !== undefined, 'config.js has a TIP_PK_QR line');
  assert.ok(qr === '' || fs.existsSync(path.join(root, 'extension', qr)), 'a Raast QR named in config.js is really in the build: ' + qr);
  const mf = JSON.parse(read('extension/manifest.json'));
  assert.deepEqual(mf.permissions.slice().sort(), ['alarms', 'contextMenus', 'storage', 'tabs'], 'a plain link needs no new permission');
});

test('support links: only plain https, so a typing slip hides a link rather than sending someone somewhere wrong', () => {
  require('../../extension/tip.js');
  const T = globalThis.DG_TIP;
  const none = { abroad: '', pkUrl: '', qr: '', name: '' };
  assert.deepEqual(T({}), none);
  assert.deepEqual(T(undefined), none);
  for (const bad of ['http://example.com/tip', 'javascript:alert(1)', 'https://a b.example/', ' https://x.example']) {
    assert.equal(T({ TIP_URL: bad }).abroad, '', bad);
    assert.equal(T({ TIP_PK_URL: bad }).pkUrl, '', bad);
  }
  assert.deepEqual(T({ TIP_URL: 'https://pay.example/a', TIP_PK_URL: 'https://pay.example/pk' }), { abroad: 'https://pay.example/a', pkUrl: 'https://pay.example/pk', qr: '', name: '' });
});

test('server: the first model check is at 20 updates, and a saved state still waiting for the old 100 starts over', () => {
  const SC = require('../../server/core.js');
  assert.equal(SC.DEFAULTS.minGradients, 20);
  const st = SC.newState(1e12, {});
  st.nextCheck = 100; delete st.checkBase; // as the live server saved it before
  st.carry = Array.from({ length: 19 }, () => [0, 0, 0, 0, 0]);
  st.round.grads = [[0, 0, 0, 0, 0]];
  const r = SC.closeRound(st, 1e12 + 1);
  assert.notEqual(r.model.reason, 'waiting for more updates', 'with 20 updates it checks now: ' + JSON.stringify(r.model));
  assert.equal(r.model.stepped, false, 'all-zero updates hold no signal, so nothing changes');
});

test('the guide PDF that QR payers get is exactly the one Gumroad buyers get', () => {
  const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), root = path.join(__dirname, '..', '..');
  const h = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');
  assert.equal(h('extension/pay/10x-Blocker-guide.pdf'), h('brand/gumroad/10x-Blocker-guide.pdf'), 'copy brand/gumroad/10x-Blocker-guide.pdf into extension/pay/ after re-rendering it');
  assert.ok(/href="pay\/10x-Blocker-guide\.pdf"/.test(fs.readFileSync(path.join(root, 'extension', 'support.html'), 'utf8')));
});

test('"Tell a friend": which link is shared, and one plain link per app with only the message', () => {
  const SH = require('../../extension/src/core/share.js');
  const ID = 'abcdefghijklmnopabcdefghijklmnop';
  assert.equal(SH.link({ SHARE_URL: 'https://example.com/10x' }, null), 'https://example.com/10x', 'config first');
  assert.equal(SH.link({ SHARE_URL: 'http://example.com/10x' }, null), '', 'https only');
  assert.equal(SH.link({}, { id: ID, installType: 'normal', updateUrl: 'https://clients2.google.com/service/update2/crx' }), 'https://chromewebstore.google.com/detail/' + ID);
  assert.equal(SH.link({}, { id: ID, installType: 'admin', updateUrl: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx' }), 'https://microsoftedge.microsoft.com/addons/detail/' + ID, 'a locked copy still shares its store page');
  assert.equal(SH.link({}, { id: ID, installType: 'development', updateUrl: '' }), '', 'a copy loaded by hand has nothing to share');
  assert.equal(SH.link({}, { id: ID, installType: 'normal', updateUrl: 'https://evil.example/u.xml' }), '', 'only the two stores');
  const CWS = 'https://chromewebstore.google.com/detail/dhhccdcaifajnnaicnkcaodndeeliiko';
  assert.equal(SH.link({ SHARE_URL: CWS }, { id: ID, installType: 'development', updateUrl: '' }), CWS, 'unpacked build falls back to shipped CWS SHARE_URL');
  assert.equal(SH.link({ SHARE_URL: CWS }, { id: ID, installType: 'normal', updateUrl: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx' }), 'https://microsoftedge.microsoft.com/addons/detail/' + ID, 'Edge store copy shares its own Edge page even when SHARE_URL is CWS');
  const url = 'https://example.com/10x', text = SH.message(url);
  assert.ok(text.endsWith(url) && /10x Blocker/.test(text) && /free/.test(text));
  const l = SH.links(text, url);
  assert.equal(decodeURIComponent(l.whatsapp.replace('https://wa.me/?text=', '')), text, 'WhatsApp: its own pre-filled message link');
  const m = new URL(l.email); assert.equal(m.protocol, 'mailto:'); assert.equal(m.searchParams.get('body'), text); assert.equal(m.searchParams.get('subject'), SH.SUBJECT);
  const tg = new URL(l.telegram); assert.equal(tg.searchParams.get('url'), url); assert.ok(!tg.searchParams.get('text').includes(url), 'Telegram adds the link itself');
  assert.equal(new URL(l.x).searchParams.get('text'), text);
  assert.equal(new URL(l.facebook).searchParams.get('u'), url);
  for (const k of Object.keys(l)) assert.ok(!/ref=|utm_|aff/i.test(l[k]), k + ': nothing added to track anyone');
  const fs = require('node:fs'), path = require('node:path');
  const cfg = fs.readFileSync(path.join(__dirname, '..', '..', 'extension', 'config.js'), 'utf8');
  const s = (cfg.match(/SHARE_URL: '([^']*)'/) || [])[1];
  assert.ok(s === '' || /^https:\/\/[^\s?#']+$/.test(s), 'SHARE_URL is empty or one plain https link: ' + s);
});

test('"Lock it on": the lock file sets exactly the browser\'s documented policies, and the undo file removes exactly them', () => {
  const LF = require('../../extension/src/core/lockfile.js');
  const ID = 'abcdefghijklmnopabcdefghijklmnop';
  // a small .reg reader: the key, and each "name"=value under it
  const read = (text) => {
    assert.ok(!/[^\r]\n/.test(text), 'Windows line ends only');
    const lines = text.split('\r\n'), out = { header: lines[0], key: '', values: {} };
    for (const l of lines) {
      const k = l.match(/^\[(.+)\]$/); if (k) out.key = k[1];
      const v = l.match(/^"([^"]+)"=(.*)$/); if (v) out.values[v[1]] = v[2];
    }
    return out;
  };
  const unq = (s) => JSON.parse(s.replace(/^"|"$/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  const c = read(LF.lockReg({ browser: 'chrome', id: ID, updateUrl: 'https://clients2.google.com/service/update2/crx' }));
  assert.equal(c.header, 'Windows Registry Editor Version 5.00');
  assert.equal(c.key, 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome');
  assert.deepEqual(unq(c.values.ExtensionSettings), { [ID]: { installation_mode: 'force_installed', update_url: 'https://clients2.google.com/service/update2/crx', toolbar_pin: 'force_pinned' } });
  assert.deepEqual([c.values.IncognitoModeAvailability, c.values.BrowserGuestModeEnabled, c.values.BrowserAddPersonEnabled], ['dword:00000001', 'dword:00000000', 'dword:00000000']);
  const e = read(LF.lockReg({ browser: 'edge', id: ID, updateUrl: '' }));
  assert.equal(e.key, 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge');
  assert.deepEqual(unq(e.values.ExtensionSettings), { [ID]: { installation_mode: 'force_installed', update_url: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx', toolbar_state: 'force_shown' } });
  assert.deepEqual([e.values.InPrivateModeAvailability, e.values.BrowserGuestModeEnabled, e.values.BrowserAddProfileEnabled], ['dword:00000001', 'dword:00000000', 'dword:00000000']);
  // installed into Edge from the Chrome Web Store: Edge's settings, Chrome's store address
  assert.equal(unq(read(LF.lockReg({ browser: 'edge', id: ID, updateUrl: LF.STORE_URL.chrome })).values.ExtensionSettings)[ID].update_url, LF.STORE_URL.chrome);
  assert.equal(unq(read(LF.lockReg({ browser: 'chrome', id: ID, updateUrl: 'https://evil.example/u.xml' })).values.ExtensionSettings)[ID].update_url, LF.STORE_URL.chrome, 'only the two stores');
  for (const b of ['chrome', 'edge']) {
    const set = Object.keys(read(LF.lockReg({ browser: b, id: ID })).values).sort(), undo = read(LF.undoReg({ browser: b }));
    assert.deepEqual(Object.keys(undo.values).sort(), set, b + ': the undo file removes what the lock set, nothing else');
    assert.ok(Object.values(undo.values).every((v) => v === '-'));
    assert.equal(undo.key, read(LF.lockReg({ browser: b, id: ID })).key);
  }
  assert.throws(() => LF.lockReg({ browser: 'chrome', id: 'not-an-id' }));
  assert.throws(() => LF.lockReg({ browser: 'firefox', id: ID }));
  const bytes = LF.encode('Ab\r\n');
  assert.deepEqual([...bytes], [0xff, 0xfe, 65, 0, 98, 0, 13, 0, 10, 0], 'UTF-16LE with a byte-order mark, as regedit writes');
  assert.deepEqual(LF.PLANS, { day: 1, week: 7, month: 30 });
  const uc = read(LF.unlockReg({ browser: 'chrome', id: ID, updateUrl: LF.STORE_URL.chrome }));
  assert.deepEqual(unq(uc.values.ExtensionSettings), { [ID]: { installation_mode: 'normal_installed', update_url: LF.STORE_URL.chrome } });
  assert.deepEqual([uc.values.IncognitoModeAvailability, uc.values.BrowserGuestModeEnabled, uc.values.BrowserAddPersonEnabled], ['-', '-', '-']);
  const ue = read(LF.unlockReg({ browser: 'edge', id: ID, updateUrl: '' }));
  assert.deepEqual(unq(ue.values.ExtensionSettings), { [ID]: { installation_mode: 'normal_installed', update_url: LF.STORE_URL.edge } });
  assert.deepEqual([ue.values.InPrivateModeAvailability, ue.values.BrowserGuestModeEnabled, ue.values.BrowserAddProfileEnabled], ['-', '-', '-']);
});

test('site access & shield: background, content, and shield know the exact same messaging pages, and chats skip listed/marked blur while keeping adult protection', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  const list = (f) => { const src = fs.readFileSync(path.join(root, 'extension', f), 'utf8'), m = src.match(/const CHAT = \[([\s\S]*?)\n\s*\];/); assert.ok(m, f + ' has a CHAT list'); return m[1].replace(/\s+/g, ' ').trim(); };
  assert.equal(list('background.js'), list('content.js'));
  assert.equal(list('background.js'), list('shield.js'));
  const SHD = require('../../extension/shield.js');
  for (const [h, p] of [['www.pinterest.com', '/messages/123'], ['www.instagram.com', '/direct/t/1'], ['www.facebook.com', '/e2ee/t/9'], ['chat.x.com', '/'], ['webk.telegram.org', '/'], ['studygroup.slack.com', '/client/T1/C1']]) {
    assert.equal(SHD.isChatUrl(h, p), true, h + p + ' recognised as chat');
    assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: ['pinterest.com', 'instagram.com'] }, hostname: h, pathname: p, now: 1e12 }).mode, '', 'chat skips blurList and marked blur');
  }
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [] }, hostname: 'pornhub.com', pathname: '/messages', now: 1e12, hardAdult: true }).mode, 'all', 'hard adult still blurs');
  for (const studyHost of ['aistudio.google.com', 'chat.mistral.ai', 'chat.qwen.ai', 'kimi.com', 'phind.com', 'studytogether.com', 'focusmate.com', 'teams.cloud.microsoft']) {
    assert.ok(S.dayOne(studyHost, U.siteOf(studyHost)) <= -1.5, studyHost + ' is a trusted study/work tool');
  }
  for (const dualHost of ['grok.com', 'poe.com', 'you.com']) {
    assert.equal(S.dayOne(dualHost, U.siteOf(dualHost)), -0.5, dualHost + ' leans study (-0.5) while staying above -0.75 work immunity floor');
  }
});

test('the Raast QR: only a picture inside the extension, so the support page still loads nothing from the network', () => {
  require('../../extension/tip.js');
  const T = globalThis.DG_TIP;
  for (const ok of ['pay/raast-qr.svg', 'raast.png', 'pay/qr-2.PNG']) assert.equal(T({ TIP_PK_QR: ok }).qr, ok, ok);
  for (const bad of ['../raast.svg', 'pay/../../x.svg', '/pay/raast.svg', 'https://x.example/qr.svg', '//x.example/qr.svg', 'data:image/svg+xml,<svg/>',
    'pay\\raast.svg', 'pay/raast.gif', 'pay/raast.svg?x=1', ' pay/raast.svg', 42, null]) assert.equal(T({ TIP_PK_QR: bad }).qr, '', String(bad));
  assert.equal(T({ TIP_PK_NAME: '  Test \n  Account ' }).name, 'Test Account', 'spaces tidied');
  assert.equal(T({ TIP_PK_NAME: 'x'.repeat(200) }).name.length, 60, 'kept short');
  assert.equal(T({ TIP_PK_NAME: 7 }).name, '');
});

test('easing off never promises that sites stop closing, because they don\'t', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  for (const f of ['background.js', 'popup.js', 'options.js']) {
    const src = fs.readFileSync(path.join(root, 'extension', f), 'utf8');
    assert.ok(!/typing or rests|no rests/i.test(src), f + ' must not promise no rests while easing off');
    assert.ok(/can still close/.test(src), f + ' says a site can still close');
  }
});

test('commit: adding while hot preserves calm pending removals, hot waits stay monotonic, and intentSkip resets after 24h', () => {
  const t0 = 1e12;
  const C = K.newCommit();
  K.applyPreset(C, 'strict'); C.settings.strictness = 'strict';
  K.propose(C, { blockList: ['reddit.com', 'instagram.com'] }, t0, { hot: false });
  K.propose(C, { blockList: ['reddit.com'] }, t0 + 1000, { hot: false });
  const calmAt = C.pending.blockList.bySite['instagram.com'];
  assert.equal(calmAt, t0 + 1000 + 10 * U.MIN);
  K.propose(C, { blockList: ['reddit.com', 'instagram.com', 'facebook.com'] }, t0 + 2000, { hot: true });
  assert.equal(C.pending.blockList.bySite['instagram.com'], calmAt, 'adding another site while hot must not extend calm removal');
  assert.equal(C.pending.blockList.hot, false);
  K.propose(C, { blockList: ['reddit.com', 'instagram.com'] }, t0 + 3000, { hot: true }); // remove facebook.com while hot
  K.cancel(C, 'blockList', 'facebook.com'); // cancelling facebook.com keeps instagram.com's calm timer
  assert.equal(C.pending.blockList.bySite['instagram.com'], calmAt);

  K.propose(C, { strictness: 'standard' }, t0, { hot: true });
  const hotStrictAt = C.pending.strictness.applyAt;
  const hotForgetAt = K.proposeForget(C, 'reddit.com', t0, { hot: true });
  const hotResetAt = K.proposeReset(C, t0, { hot: true });
  C.pause.day = U.dayKey(t0);
  C.pause.quick = 2;
  const hotPauseAt = K.requestPause(C, 15, t0, { hot: true }).applyAt;
  const later = t0 + 20 * U.MIN;
  K.propose(C, { strictness: 'gentle' }, later, { hot: false });
  assert.equal(C.pending.strictness.applyAt, hotStrictAt, 'switching pending laxer target after hot expires must not shrink 60m wait');
  assert.equal(K.proposeForget(C, 'reddit.com', later, { hot: false }), hotForgetAt);
  assert.equal(K.proposeReset(C, later, { hot: false }), hotResetAt);
  assert.equal(K.requestPause(C, 15, later, { hot: false }).applyAt, hotPauseAt);
  // Repeating out-of-free-time requestPause while pause.pending exists must not double-increment outPauses or extend applyAt
  const cOut = K.newCommit(); K.spendFree(cOut, 30, t0, 'test');
  const pOut1 = K.requestPause(cOut, 15, t0);
  const pOut2 = K.requestPause(cOut, 15, t0 + 60000);
  assert.equal(pOut2.applyAt, pOut1.applyAt);
  assert.equal(cOut.free.outPauses, 1);

  let now = t0;
  for (let i = 0; i < 3; i++) { now += 2 * U.HOUR; K.tick(C, now); K.recordOffer(C, 'reddit.com', now); }
  assert.equal(K.shouldOfferIntent(C, 'reddit.com', true, now + 12 * U.HOUR), false);
  now += 25 * U.HOUR; K.tick(C, now);
  assert.equal(C.intentSkip['reddit.com'], undefined, '24h backoff expiry clears strike count');
  assert.equal(K.shouldOfferIntent(C, 'reddit.com', true, now), true);
  K.recordOffer(C, 'reddit.com', now);
  assert.equal(K.shouldOfferIntent(C, 'reddit.com', true, now + 2 * U.HOUR), true, 'day 2 takes 3 fresh dismissals');
});

test('policy: no zero-nudge repeat-rest cascade when a closure ends', () => {
  const t0 = 1e12, h = PO.newSiteHist(), st = K.PRESETS.standard;
  h.tuned.push(t0, t0 + 180000, t0 + 360000);
  const first = PO.plan({ level: 2, restsToday: 0 }, { state: 'habituated', medium: 'feed' }, h, st, t0 + 360000, 'k');
  assert.equal(first.rest, 10);
  h.rests.push(t0 + 360000);
  const afterEnd = PO.plan({ level: 2, restsToday: 1 }, { state: 'habituated', medium: 'feed' }, h, st, t0 + 360000 + 15 * U.MIN, 'k');
  assert.ok(!afterEnd.rest, '0 post-rest tune-outs must not immediately trigger a 20m rest');
  h.tuned.push(t0 + 360000 + 18 * U.MIN);
  const second = PO.plan({ level: 2, restsToday: 1 }, { state: 'habituated', medium: 'feed' }, h, st, t0 + 360000 + 18 * U.MIN, 'k');
  assert.equal(second.rest, 20);
});

test('learner: known-feed video category offset updates at most once per day across wrong/focused', () => {
  const lr = L.newLearner();
  const ex = { z: [1, 1, 0, 1], site: 'youtube.com', hb: 2, cat: 'Entertainment', prior: 0.3, intent: 0, global: 0.5 };
  L.learn(lr, ex, 'wrong', 1e12, 1);
  const first = lr.personal.cat.Entertainment;
  L.learn(lr, ex, 'focused', 1e12 + 60000, 1);
  L.learn(lr, ex, 'wrong', 1e12 + 120000, 1);
  assert.equal(lr.personal.cat.Entertainment, first);
});

test('sites & util: pattern precedence for dev/docs subdomains and YouTube Studio split', () => {
  assert.equal(S.dayOne('developers.facebook.com', U.siteOf('developers.facebook.com')), -1.0);
  assert.equal(S.dayOne('docs.github.com', U.siteOf('docs.github.com')), -1.0);
  assert.equal(U.siteOf('studio.youtube.com'), 'studio.youtube.com');
  assert.equal(U.siteOf('music.youtube.com'), 'music.youtube.com');
  assert.equal(U.siteOf('www.youtube.com'), 'youtube.com');
  assert.equal(U.siteOf('m.youtube.com'), 'youtube.com');
  assert.equal(S.dayOne('studio.youtube.com', U.siteOf('studio.youtube.com')), -1.5);
  assert.equal(S.dayOne('music.youtube.com', U.siteOf('music.youtube.com')), -0.5);
});

test('meter: shared meter ignores non-drift other window within 7s and relapse skips paused/break', () => {
  const normal = MT.newMeter(), priv = MT.newMeter(), st = K.PRESETS.standard;
  for (const k of ['meter', 'lastTs', 'lastDriftTs']) {
    Object.defineProperty(priv, k, { enumerable: true, get: () => normal[k], set: (v) => { normal[k] = v; } });
  }
  const score = (f, site) => M.score(f, { site, hb: 2, prior: site === 'reddit.com' ? 0.9 : 0 });
  const t0 = 1e12;
  MT.push(normal, { ts: t0, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 3, shapeSamples: 5, activeSecs: 5, scrollEvents: 5, scrollPx: 500 }, { settings: st, score });
  const m1 = normal.meter;
  assert.ok(m1 > 0);
  MT.push(priv, { ts: t0 + 1000, dur: 5, host: 'docs.google.com', site: 'docs.google.com', itemsInView: 1, mediaShare: 0, textShare: 0.9, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, scrollEvents: 0, scrollPx: 0 }, { settings: st, score: () => ({ p: 0.05, parts: { cat: 0 } }) });
  assert.equal(normal.meter, m1, 'calm window in other view must not drain shared meter within 7s of drift');
  normal.sh['reddit.com'] = PO.newSiteHist(); normal.sh['reddit.com'].left = t0;
  assert.equal(MT.push(normal, { ts: t0 + 120000, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 3, shapeSamples: 5, activeSecs: 5, scrollEvents: 5, scrollPx: 500 }, { settings: st, score, intent: { kind: 'break' } }).ret, false);

  // Rest closure limits (tuneLimit / backLimit) persist across ticks after initial creation
  const strictM = MT.newMeter(), strictSt = Object.assign({ strictness: 'strict' }, K.PRESETS.strict);
  let ts = t0, created = null;
  for (let i = 0; i < 150 && !created; i++) {
    ts += 5000;
    const r = MT.push(strictM, { ts, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 3, shapeSamples: 5, activeSecs: 5, scrollEvents: 5, scrollPx: 500 }, { settings: strictSt, score, freeOut: i > 40 });
    if (r.nudge) MT.watchNudge(strictM, 'reddit.com', 'p' + i, ts);
    if (r.block) created = r.block;
  }
  assert.equal(created.tuneLimit, 2);
  assert.equal(created.backLimit, 2);
  const nextTick = MT.push(strictM, { ts: ts + 5000, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 3, shapeSamples: 5, activeSecs: 5, scrollEvents: 5, scrollPx: 500 }, { settings: strictSt, score });
  assert.equal(nextTick.block.tuneLimit, 2);
  assert.equal(nextTick.block.backLimit, 2);
});

test('shield: YouTube og:restrictions:age="18+" and innocent queries do not blur; RTA, adult rating, adult hosts and searches do; 2-day learner lifts only soft meta tags', () => {
  const SHD = require('../../extension/shield.js');
  // 1. YouTube /playlist emits <meta property="og:restrictions:age" content="18+"> on Data Warehousing tutorials — must NOT blur
  const ytMeta = SHD.classifyMetaTags([{ name: '', httpEquiv: '', property: 'og:restrictions:age', content: '18+' }]);
  assert.equal(ytMeta.rta, false);
  assert.equal(ytMeta.soft, false);
  const ytDec = SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: [], offUntil: 0 }, hostname: 'www.youtube.com', now: 1e12, hardAdult: ytMeta.rta, softAdult: ytMeta.soft, adultSearch: false, unsafeSearch: false });
  assert.equal(ytDec.mode, 'marked', 'YouTube Data Warehousing playlist must not full-page blur');

  // 2. RTA label is hard adult; plain rating="adult" is soft adult (eligible for 2-day learner, unlike RTA or adultHost)
  const rtaMeta = SHD.classifyMetaTags([{ name: 'rating', content: 'RTA-5042-1996-1400-1577-RTA' }]);
  assert.equal(rtaMeta.rta, true);
  const softMeta = SHD.classifyMetaTags([{ name: 'rating', content: 'adult' }]);
  assert.equal(softMeta.rta, false);
  assert.equal(softMeta.soft, true);

  // Soft rating="adult" blurs on day 1; after "That's wrong" on 2 different days, learner lifts ONLY soft meta tags
  const lr = L.newLearner(), d1 = new Date(2026, 10, 10, 12, 0, 0).getTime(), d2 = new Date(2026, 10, 11, 12, 0, 0).getTime();
  assert.equal(L.learnShieldWrong(lr, 'artforum.example', d1).learned, false);
  assert.equal(L.learnShieldWrong(lr, 'artforum.example', d1 + 3600000).alreadyToday, true, 'once per day per site');
  assert.deepEqual(L.shieldLearned(lr), []);
  assert.equal(L.learnShieldWrong(lr, 'artforum.example', d2).learned, true);
  assert.deepEqual(L.shieldLearned(lr), ['artforum.example']);

  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: [] }, hostname: 'artforum.example', now: 1e12, hardAdult: false, softAdult: true }).mode, 'all');
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: L.shieldLearned(lr) }, hostname: 'sub.artforum.example', now: 1e12, hardAdult: false, softAdult: true }).mode, 'marked');
  // shieldLearned NEVER overrides RTA, adultHost, blurList, or adultSearch, and clearShieldWrong reverses it
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: ['rta.example'] }, hostname: 'rta.example', now: 1e12, hardAdult: rtaMeta.rta, softAdult: false }).mode, 'all');
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: ['pornhub.com'] }, hostname: 'www.pornhub.com', now: 1e12, hardAdult: SHD.hostHasAdultToken('www.pornhub.com'), softAdult: false }).mode, 'all');
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: ['artforum.example'], shieldLearned: ['artforum.example'] }, hostname: 'artforum.example', now: 1e12, hardAdult: false, softAdult: true }).reason, 'listed');
  assert.equal(SHD.decideShield({ cfg: { adult: true, blurList: [], shieldLearned: ['google.com'] }, hostname: 'www.google.com', now: 1e12, hardAdult: false, softAdult: false, adultSearch: true }).reason, 'search');
  L.clearShieldWrong(lr, 'artforum.example');
  assert.deepEqual(L.shieldLearned(lr), []);

  // 3. Host tokens & query false-positive / true-positive matrix
  assert.equal(SHD.hostHasAdultToken('sexton.edu'), false, 'sex removed from host token false-positives');
  assert.equal(SHD.hostHasAdultToken('essex.gov.uk'), false);
  assert.equal(SHD.hostHasAdultToken('redporn.example'), true);
  for (const safeQ of [
    'https://www.google.com/search?q=sex+differences+in+ecg',
    'https://www.youtube.com/results?search_query=sex+education+lecture+biology',
    'https://www.google.com/search?q=naked+mole+rat+pictures',
    'https://www.google.com/search?q=nude+lipstick+photos',
    'https://www.google.com/search?q=great+tits+bird+photos',
    'https://www.google.com/search?q=pussy+willow+images',
    'https://www.google.com/search?q=horny+toad+pics',
    'https://scholar.google.com/scholar?q=nude+portrait+history+photos',
    'https://www.google.com/search?q=nude+heels+women',
    'https://www.amazon.com/s?k=nude+dress+girl',
    'https://www.google.com/search?q=naked+cake+photos',
    'https://www.google.com/search?q=horny+goat+weed+photos',
    'https://www.youtube.com/results?search_query=sex+trafficking+news+video',
    'https://www.google.com/search?q=nissan+skyline+r34+wallpaper',
    'https://www.youtube.com/results?search_query=nsfw+detection+dataset+github',
    'https://www.google.com/search?q=blue+tits+photos',
    'https://www.google.com/search?q=nude+nail+polish+pics',
    'https://blog.example/post/?p=naked-truth-pics&s=nude+photos'
  ]) assert.equal(SHD.isAdultQueryUrl(safeQ), false, 'innocent query must not blur: ' + safeQ);

  for (const adultQ of [
    'https://www.google.com/search?q=porn',
    'https://www.google.com/search?Q=porn',
    'https://www.google.com/search?q=cats&q=nude+pics',
    'https://www.google.com/search?q=nude+naked+study+pics',
    'https://www.google.com/search?q=xxx+videos',
    'https://www.google.com/search?q=nude+pics',
    'https://www.google.com/search?q=r34+pics',
    'https://www.google.com/search?q=nsfw+pics',
    'https://www.bing.com/images/search?q=boobs+naked',
    'https://www.youtube.com/results?search_query=hentai'
  ]) assert.equal(SHD.isAdultQueryUrl(adultQ), true, 'adult query must blur: ' + adultQ);

  // 4. Token & substring sync check between shield.js and background.js
  const fs = require('node:fs'), path = require('node:path');
  const bgSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'extension', 'background.js'), 'utf8');
  const bgToks = [...bgSrc.match(/const ADULT_HOST_TOKENS = new Set\(\[([\s\S]*?)\]\);/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...SHD.TOKENS].sort(), bgToks, 'shield.js TOKENS and background.js ADULT_HOST_TOKENS must stay identical');
  const bgSub = bgSrc.match(/const ADULT_SUBSTR = (\/[^;]+\/);/)[1];
  assert.equal(String(SHD.ADULT_SUBSTR), bgSub, 'shield.js and background.js ADULT_SUBSTR must stay identical');
});

test('commit & learner: workSites wait out cooling-off on add, remove/cancel at once, cap at max, skip 2x task multiplier, and unknown focused drops in one tap without poisoning feeds', () => {
  const t0 = 1e12, C = K.newCommit();
  assert.equal('shieldAllow' in K.SPEC, false, 'shieldAllow side-list removed');
  assert.equal(K.clampSettings({ shieldAllow: ['foo.com'], strictness: 'strict' }).shieldAllow, undefined, 'legacy shieldAllow dropped on load');
  // Adding a workSite waits 10 min when calm; removing is instant; cancelling pending is instant
  const r1 = K.propose(C, { workSites: ['youtube.com', 'pinterest.com'] }, t0, { hot: false });
  assert.deepEqual(C.settings.workSites, []);
  assert.equal(r1.delayed.length, 1);
  assert.equal(r1.delayed[0].applyAt, t0 + 10 * U.MIN);
  assert.equal(K.workSite(C, 'www.youtube.com', t0 + 5 * U.MIN), '');
  K.cancel(C, 'workSites', 'pinterest.com');
  assert.deepEqual(C.pending.workSites.add, ['youtube.com']);

  // Upgrading to hot extends if re-asked while hot, and never shrinks back when calm
  K.propose(C, { workSites: ['youtube.com', 'reddit.com'] }, t0 + 60000, { hot: true });
  const hotYoutubeAt = C.pending.workSites.bySite['youtube.com'];
  assert.equal(hotYoutubeAt, t0 + 60000 + 60 * U.MIN);
  K.propose(C, { workSites: ['youtube.com', 'reddit.com'] }, t0 + 25 * U.MIN, { hot: false });
  assert.equal(C.pending.workSites.bySite['youtube.com'], hotYoutubeAt, 'hot wait never shrinks when calm');

  // Tick applies due additions and enforces max 5 across active + pending
  K.tick(C, t0 + 65 * U.MIN);
  assert.deepEqual(C.settings.workSites, ['youtube.com', 'reddit.com']);
  assert.equal(K.workSite(C, 'm.youtube.com', t0 + 66 * U.MIN), 'youtube.com');
  K.propose(C, { workSites: ['youtube.com', 'reddit.com', 'x.com', 'github.com', 'linkedin.com', 'extra.com'] }, t0 + 70 * U.MIN, { hot: false });
  assert.equal(C.settings.workSites.length + C.pending.workSites.add.length, 5, 'capped at 5 total');
  // Removing active site is instant while preserving pending additions
  K.propose(C, { workSites: ['youtube.com'].concat(C.pending.workSites.add) }, t0 + 71 * U.MIN, { hot: true });
  assert.deepEqual(C.settings.workSites, ['youtube.com']);
  assert.equal(C.pending.workSites.add.length, 3);

  // "One specific thing" (task) 2x meter multiplier is skipped on Settings workSites, while fast feed scrolling still fills at 1x
  const wm = MT.newMeter();
  MT.push(wm, { ts: t0, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 10, shapeSamples: 5, activeSecs: 5, scrollPx: 1500, scrollEvents: 10 },
    { settings: K.PRESETS.standard, intent: { kind: 'task' }, workMode: true, score: (ff) => M.score(ff, { site: 'reddit.com', prior: 0 }, M.SEED) });
  assert.equal(wm.meter, 5, 'workMode skips the 2x task multiplier while still filling 1x on fast feed flow');

  // Unknown site + "I'm focused" drops p <= 0.3 in one tap (even if workMode is on), while knownFeed NEVER triggers oneTap
  const lr = L.newLearner();
  const f = { itemsInView: 5, mediaShare: 0.6, textShare: 0.1, itemsSeen: 0.1 };
  const z = M.standardize(M.inputs(f), M.SEED);
  assert.ok(M.score(f, { site: 'internal-bi.corp', hb: 3 }, M.SEED, lr.personal).p > 0.8);
  const res = L.learn(lr, { z, site: 'internal-bi.corp', hb: 3, prior: 0, workMode: true, global: M.globalLogit(z, M.SEED) }, 'focused', t0, 0);
  assert.equal(res.oneTap, true, 'unknown non-feed tool still gets oneTap even when listed in workSites');
  assert.ok(M.score(f, { site: 'internal-bi.corp', hb: 3 }, M.SEED, lr.personal).p <= 0.31);
  const resFeedWork = L.learn(L.newLearner(), { z, site: 'reddit.com', hb: 3, prior: 0, knownFeed: true, workMode: true, global: M.globalLogit(z, M.SEED) }, 'focused', t0, 0);
  assert.equal(resFeedWork.oneTap, false, 'workMode on a known feed must never trigger permanent oneTap excuse');

  // L1 video nudge: 20s reading or 60s muted video does NOT steal Keep going; 60s continuous unmuted unanswered video OR post-ack video DOES
  const vm = MT.newMeter(), vst = K.PRESETS.standard;
  const vScore = (ff) => M.score(ff, { site: 'youtube.com', cat: 'Entertainment' }, M.SEED);
  MT.watchNudge(vm, 'youtube.com', 'p1', t0);
  for (let i = 1; i <= 4; i++) {
    const rv = MT.push(vm, { ts: t0 + i * 5000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, audibleVideo: 1 },
      { settings: vst, score: vScore });
    assert.equal(rv.spent, null, 'reading an L1 card for 20s while video plays must not spend Keep going');
  }
  MT.applyAction(vm, 'ack', t0 + 25000, 'youtube.com', vst, { pid: 'p1', latencySec: 5 });
  let vSpent = null;
  for (let i = 1; i <= 3; i++) {
    const rv = MT.push(vm, { ts: t0 + 25000 + i * 5000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, audibleVideo: 1 },
      { settings: vst, score: vScore });
    vSpent = rv.spent || vSpent;
  }
  assert.ok(vSpent && vSpent.left === 1 && !vSpent.unanswered, 'continuing to watch leisure video after clicking Got it spends Keep going');

  // Unanswered L1: muted video for 60s never spends; 60s continuous unmuted video spends once and escalates Gentle to L2
  const vmMuted = MT.newMeter();
  MT.watchNudge(vmMuted, 'youtube.com', 'pm', t0);
  for (let i = 1; i <= 13; i++) {
    const rv = MT.push(vmMuted, { ts: t0 + i * 5000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, audibleVideo: 0 },
      { settings: K.PRESETS.gentle, score: vScore });
    assert.equal(rv.spent, null, 'muted autoplay video must never count as unanswered video tune-out');
  }
  const vmUnans = MT.newMeter(), gst = K.PRESETS.gentle;
  vmUnans.nudges.push({ ts: t0, site: 'youtube.com', level: 1 });
  vmUnans.meter = gst.limitMin * 30;
  MT.watchNudge(vmUnans, 'youtube.com', 'pu', t0);
  let unansSpent = null;
  for (let i = 1; i <= 12; i++) {
    const rv = MT.push(vmUnans, { ts: t0 + i * 5000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, audibleVideo: 1 },
      { settings: gst, score: vScore });
    if (i < 12) assert.equal(rv.spent, null);
    else unansSpent = rv.spent;
  }
  assert.ok(unansSpent && unansSpent.unanswered === true && unansSpent.left === 2, '60s continuous unmuted unanswered video spends 1 Keep going');
  let nextGentle = null;
  for (let i = 13; i <= 80 && !nextGentle; i++) {
    nextGentle = MT.push(vmUnans, { ts: t0 + i * 5000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, audibleVideo: 1 },
      { settings: gst, score: vScore }).nudge;
  }
  assert.ok(nextGentle && nextGentle.level >= 2 && nextGentle.allowAck === false, 'even in Gentle, ignoring L1 for 60s escalates next nudge to dimmed L2 with no free Got it');

  // People & Blogs (0.1 < LEISURE), curated playlist continuity, PDF immunity, and cloud/localhost priors
  assert.equal(M.CATEGORY_PRIOR['People & Blogs'], 0.1);
  assert.equal(S.dayOne('console.aws.amazon.com', 'amazon.com'), -1.5);
  assert.equal(S.dayOne('localhost', 'localhost'), -1.5);
  assert.equal(S.dayOne('127.0.0.1', '127.0.0.1'), 0);
  const pm = MT.newMeter(), pst = K.PRESETS.standard;
  for (let i = 0; i < 6; i++) {
    const rPl = MT.push(pm, { ts: t0 + i * 180000, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 5, urlChanges: i > 0 ? 1 : 0, urlAutoChanges: i > 0 ? 1 : 0 },
      { settings: pst, samePlaylist: true, score: (ff) => M.score(ff, { site: 'youtube.com', cat: 'Education' }, M.SEED) });
    assert.equal(rPl.still, true, 'curated Education playlist auto-advancing across 5 3-min lessons stays still');
  }
  const rPdf = MT.push(MT.newMeter(), { ts: t0, dur: 5, host: 'papers.example', site: 'papers.example', isPdfPage: 1, itemsInView: 6, mediaShare: 0.9, textShare: 0, itemsSeen: 10, shapeSamples: 5, activeSecs: 5, scrollPx: 2000, scrollEvents: 15 },
    { settings: pst, score: (ff) => M.score(ff, { site: 'papers.example' }, M.SEED) });
  assert.equal(rPdf.still, true, 'application/pdf documents stay still even when scrolled fast');
});

test('04:00 day boundary, DST-safe shiftKey, forward-only upgrade/clock guards, rolling all-nighter escalation, domain aliases, and nextOverrideAt', () => {
  // 1. 23:55 -> 00:05 -> 03:59 stay on the same day; 04:00 starts the next day
  const late = new Date(2026, 2, 8, 23, 55, 0).getTime();
  const afterMid = new Date(2026, 2, 9, 0, 5, 0).getTime();
  const pre4 = new Date(2026, 2, 9, 3, 59, 59).getTime();
  const at4 = new Date(2026, 2, 9, 4, 0, 0).getTime();
  assert.equal(U.dayKey(late), '2026-03-08');
  assert.equal(U.dayKey(afterMid), '2026-03-08', 'crossing midnight does not start a new day');
  assert.equal(U.dayKey(pre4), '2026-03-08', '03:59:59 is still yesterday');
  assert.equal(U.calendarDayKey(afterMid), '2026-03-09');
  assert.equal(U.dayKey(at4), '2026-03-09', '04:00:00 starts the new day');

  // 2. shiftKey steps calendar days cleanly across month/leap-year/DST boundaries (7 distinct keys)
  for (const anchor of ['2026-03-09', '2026-11-02', '2024-03-01']) {
    const wk = [];
    for (let i = 6; i >= 0; i--) wk.push(U.shiftKey(anchor, -i));
    assert.equal(new Set(wk).size, 7, '7 distinct calendar days for ' + anchor + ': ' + wk.join(','));
    assert.equal(U.shiftKey(U.shiftKey(anchor, -1), 1), anchor);
  }
  assert.equal(U.shiftKey('2024-03-01', -1), '2024-02-29', 'leap day preserved');

  // 3. Forward-only guard: stored day > dayKey(now) (e.g. 1 AM upgrade or backward clock) never refills free time or pauses
  const C = K.newCommit();
  K.spendFree(C, 30, at4 + 1000, 'keep'); // uses full allowance on 2026-03-09
  K.requestPause(C, 15, late, {}); // uses 1 quick pause on 2026-03-08
  C.pause.day = '2026-03-09'; C.pause.quick = 2;
  assert.equal(K.freeLeft(C, afterMid), 0, 'at 00:05 (dayKey 2026-03-08 < stored 2026-03-09), allowance stays used');
  assert.equal(K.quickPausesLeft(C, afterMid), 0, 'quick pauses stay used when stored day is ahead');

  // 4. All-nighter across 04:00 keeps 12h closure escalation (10 -> 20 -> 30m) and 1h -> 2h -> 4h out-of-free-time pause backoff
  const S = MT.newMeter(), st = K.PRESETS.standard;
  const t330 = new Date(2026, 5, 10, 3, 30, 0).getTime(), t415 = new Date(2026, 5, 10, 4, 15, 0).getTime();
  S.restTimes = [t330 - 40 * U.MIN, t330 - 15 * U.MIN]; // two closures earlier tonight on other sites
  S.sh['x.com'] = Object.assign(PO.newSiteHist(), { left: t415 - 5 * U.MIN, backs: [t415 - 10 * U.MIN, t415 - 2 * U.MIN] });
  S.meter = st.limitMin * 60;
  S.wins = [1, 2, 3].map((k) => ({ ts: t415 - k * 5000, host: 'x.com', site: 'x.com', raw: { itemsSeen: 1, itemsInView: 5, mediaShare: 0.7, textShare: 0.05 }, active: true, videoSecs: 0, items: 5, urls: 0, px: 400 }));
  const rAllNight = MT.push(S, { ts: t415, dur: 5, host: 'x.com', site: 'x.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 5, shapeSamples: 5, activeSecs: 5, scrollPx: 400, scrollEvents: 4 },
    { settings: st, score: (ff) => M.score(ff, { site: 'x.com', prior: 0.8 }, M.SEED) });
  assert.equal(rAllNight.block && rAllNight.block.minutes, 30, 'crossing 04:00 during an all-nighter keeps 30m closure escalation');

  const Cp = K.newCommit();
  K.spendFree(Cp, 30, t330, 'keep');
  const p1 = K.requestPause(Cp, 15, t330 + 1000, {});
  assert.equal(Math.round((p1.applyAt - (t330 + 1000)) / U.MIN), 60);
  Cp.pause.pending = null;
  K.spendFree(Cp, 30, t415, 'keep'); // used up again after 04:00 while still awake
  const p2 = K.requestPause(Cp, 15, t415 + 1000, {});
  assert.equal(Math.round((p2.applyAt - (t415 + 1000)) / U.MIN), 120, 'out-of-free-time pause backoff stays at 2h across 04:00');

  // 5. Domain aliases (twitter.com <-> x.com, threads.com <-> threads.net) and nextOverrideAt across preset tightening
  assert.equal(U.siteOf('www.twitter.com'), 'x.com');
  assert.equal(U.siteOf('mobile.twitter.com'), 'x.com');
  assert.equal(U.siteOf('www.threads.com'), 'threads.net');
  const Cb = K.newCommit();
  K.propose(Cb, { blockList: ['twitter.com'], blurList: ['threads.net'] }, t330, {});
  assert.ok(K.blocked(Cb, 'x.com') && K.blocked(Cb, 'twitter.com'));
  assert.ok(K.blurred(Cb, 'www.threads.com'));

  const So = MT.newMeter();
  So.overrides = [t330 + 5 * U.MIN, t330 + 20 * U.MIN, t330 + 35 * U.MIN];
  assert.equal(MT.nextOverrideAt(So, K.PRESETS.standard, t330 + 40 * U.MIN), t330 + 20 * U.MIN + U.HOUR, 'standard (2/h) frees up when 2nd-newest drops below 2');
  assert.equal(MT.nextOverrideAt(So, K.PRESETS.strict, t330 + 40 * U.MIN), t330 + 35 * U.MIN + U.HOUR, 'strict (1/h) frees up when all 3 expire');

  // 6. workMode vs skipTaskMult: feed roots on a workSite still trigger stillPage=false, while skipping task 2x multiplier
  const Sw = MT.newMeter();
  const rw = MT.push(Sw, { ts: t330, dur: 5, host: 'www.youtube.com', site: 'youtube.com', itemsInView: 4, mediaShare: 0.9, textShare: 0.05, itemsSeen: 2, shapeSamples: 5, activeSecs: 5, videoSecs: 5, scrollPx: 100 },
    { settings: K.PRESETS.standard, intent: { kind: 'task' }, workMode: false, skipTaskMult: true, score: (ff) => M.score(ff, { site: 'youtube.com', prior: 0.8 }, M.SEED) });
  assert.equal(rw.still, false, 'feedRootUrl on a work site keeps workMode=false so stillPage does not excuse Shorts/home');
  assert.equal(rw.ownDrift, true);
  assert.equal(Sw.meter, 5, 'skipTaskMult=true skips the 2x task multiplier on a work site (adds 5s, not 10s)');

  // 7. Expanded CHAT URLs (teams.cloud.microsoft, outlook.cloud.microsoft, tumblr/threads messages) & subdomain shieldWrong clear
  const SH = require('../../extension/shield.js');
  assert.equal(SH.isChatUrl('teams.cloud.microsoft', '/v2/'), true);
  assert.equal(SH.isChatUrl('outlook.cloud.microsoft', '/mail/0/'), true);
  assert.equal(SH.isChatUrl('www.tumblr.com', '/messages'), true);
  assert.equal(SH.isChatUrl('www.threads.net', '/messages'), true);
  const Lw = L.newLearner();
  L.learnShieldWrong(Lw, 'alice.tumblr.com', t330);
  L.learnShieldWrong(Lw, 'alice.tumblr.com', t330 + 2 * U.DAY);
  assert.deepEqual(L.shieldLearned(Lw), ['alice.tumblr.com']);
  L.clearShieldWrong(Lw, 'tumblr.com');
  assert.deepEqual(L.shieldLearned(Lw), [], 'clearing tumblr.com also clears subdomain shieldWrong entries');

  // 8. Natural search lookup on a text forum thread stays still while reading, but counts immediately on card feeds or fast scroll
  const Sl = MT.newMeter();
  const rlThread = MT.push(Sl, { ts: t330, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 1, mediaShare: 0, textShare: 0.55, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 0, scrollPx: 120 },
    { settings: K.PRESETS.standard, lookup: true, score: (ff) => M.score(ff, { site: 'reddit.com', prior: 0.8 }, M.SEED) });
  assert.equal(rlThread.still, true, 'text-heavy forum thread opened from search stays still at reading speed');
  assert.equal(rlThread.ownDrift, false);
  const Sl2 = MT.newMeter();
  const rlCards = MT.push(Sl2, { ts: t330, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 5, mediaShare: 0.65, textShare: 0.05, itemsSeen: 2, shapeSamples: 5, activeSecs: 5, videoSecs: 0, scrollPx: 200 },
    { settings: K.PRESETS.standard, lookup: true, score: (ff) => M.score(ff, { site: 'reddit.com', prior: 0.8 }, M.SEED) });
  assert.equal(rlCards.still, false, 'subreddit card/meme feed still counts even when arrived from search');
  assert.equal(rlCards.ownDrift, true);
  const Sl3 = MT.newMeter();
  const rlFast = MT.push(Sl3, { ts: t330, dur: 5, host: 'www.reddit.com', site: 'reddit.com', itemsInView: 1, mediaShare: 0, textShare: 0.55, itemsSeen: 0, shapeSamples: 5, activeSecs: 5, videoSecs: 0, scrollPx: 1200 },
    { settings: K.PRESETS.standard, lookup: true, score: (ff) => M.score(ff, { site: 'reddit.com', prior: 0.8 }, M.SEED) });
  assert.equal(rlFast.still, false, 'fast feed-rate scrolling (>= 3000 px/min) clears stillPage even on a text thread');
});

test('policy, learner, meter & extension guards: freeOut disables allowAck, leisure categories take 3 days to disarm, spent.used is honest', () => {
  const t0 = new Date(2026, 10, 12, 14, 0, 0).getTime(), st = K.PRESETS.standard, h0 = PO.newSiteHist();
  // 1. freeOut disables instant free "Got it" both on a fresh site and when combined with easing off
  const pFreshOut = PO.plan({ level: 1, typed: false, breaks: 0, freeOut: true }, { state: 'fresh', medium: 'feed' }, h0, st, t0, U.dayKey(t0));
  assert.equal(pFreshOut.typed, true);
  assert.equal(pFreshOut.allowAck, false, 'freeOut must not offer free Got it beside typed Keep going');
  const pEaseOut = PO.plan({ level: 2, typed: false, breaks: 0, ease: true, freeOut: true }, { state: 'habituated', medium: 'feed' }, h0, st, t0, U.dayKey(t0));
  assert.equal(pEaseOut.typed, true);
  assert.equal(pEaseOut.allowAck, false, 'easing + freeOut must not allow free 5-min Got it bypass');

  // 2. One tap of "That's wrong" / "I'm focused" on a 0.4 leisure category does not drop lean below LEISURE (0.2); 3 different days can
  const lr = L.newLearner();
  const vf = { itemsInView: 1, mediaShare: 0.7, textShare: 0.05, itemsSeen: 0 };
  const vz = M.standardize(M.inputs(vf), M.SEED);
  const ex = { z: vz, site: 'youtube.com', hb: 2, cat: 'Gaming', prior: 0.3, intent: 0, global: M.globalLogit(vz, M.SEED) };
  L.learn(lr, ex, 'focused', t0, 1);
  const s1 = M.score(vf, { site: 'youtube.com', cat: 'Gaming', prior: 0.3 }, M.SEED, lr.personal);
  assert.ok(s1.parts.cat >= 0.2, 'day 1 tap must keep Gaming at/above LEISURE (0.2), got ' + s1.parts.cat);
  L.learn(lr, ex, 'wrong', t0 + U.DAY, 1);
  const s2 = M.score(vf, { site: 'youtube.com', cat: 'Gaming', prior: 0.3 }, M.SEED, lr.personal);
  assert.ok(s2.parts.cat >= 0.2, 'day 2 tap still keeps Gaming at/above LEISURE (0.2), got ' + s2.parts.cat);
  L.learn(lr, ex, 'wrong', t0 + 2 * U.DAY, 1);
  const s3 = M.score(vf, { site: 'youtube.com', cat: 'Gaming', prior: 0.3 }, M.SEED, lr.personal);
  assert.ok(s3.parts.cat < 0.2, '3 separate days of correction legitimately teach Gaming below LEISURE (0.2), got ' + s3.parts.cat);

  // 3. Scrolling past a nudge accurately sets spent.used=true when an override was available and spent.used=false when 0 were left
  const ctxS = ctxOf(st);
  const sm1 = MT.newMeter();
  MT.watchNudge(sm1, 'reddit.com', 'p1', t0);
  let sp1 = null;
  for (let i = 1; i <= 3; i++) sp1 = MT.push(sm1, feedWin(t0 + i * 5000), ctxS).spent || sp1;
  assert.ok(sp1 && sp1.used === true && sp1.left === 1);

  const sm0 = MT.newMeter();
  sm0.overrides = [t0 - 1000, t0 - 500];
  MT.watchNudge(sm0, 'reddit.com', 'p2', t0);
  let sp0 = null;
  for (let i = 1; i <= 3; i++) sp0 = MT.push(sm0, feedWin(t0 + i * 5000), ctxS).spent || sp0;
  assert.ok(sp0 && sp0.used === false && sp0.left === 0, 'when 0 Keep going remain, spent.used must be false');

  // 4. Shield incognito guard and YouTube microformat slice
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  const shSrc = fs.readFileSync(path.join(root, 'extension', 'shield.js'), 'utf8');
  assert.ok(/inIncognitoContext/.test(shSrc), 'shield.js guards shared shieldOff in incognito windows');
  const csSrc = fs.readFileSync(path.join(root, 'extension', 'content.js'), 'utf8');
  assert.ok(/text\.slice\(pos, pos \+ 16000\)/.test(csSrc), 'extractYtCat reads past long YouTube descriptions');
  assert.ok(!/lastHoverCheck/.test(csSrc), 'passive mousemove no longer grants 45s drawerChatUntil immunity');
});

test('dual-use sites: closing Shorts/feed and returning to a lecture or thread never triggers false relapse, while reopening feeds still relapses', () => {
  const st = K.PRESETS.standard, P = L.newLearner().personal;
  const ytShortsScore = (ff, site) => M.score(ff, { site, hb: 2, cat: '', prior: 0.3, intent: 0 }, M.SEED, P);
  const ytEduScore = (ff, site) => M.score(ff, { site, hb: 2, cat: 'Education', prior: 0, intent: 0 }, M.SEED, P);
  const ytGameScore = (ff, site) => M.score(ff, { site, hb: 2, cat: 'Gaming', prior: 0.3, intent: 0 }, M.SEED, P);
  const ytBlogScore = (ff, site) => M.score(ff, { site, hb: 2, cat: 'People & Blogs', prior: 0, intent: 0 }, M.SEED, P);
  const redditScore = (ff, site) => M.score(ff, { site, hb: 2, cat: '', prior: 0.8, intent: 0 }, M.SEED, P);

  // 1. YouTube Shorts (tab 2) -> nudge -> Close -> immediately return to Education lecture (tab 1, same www.youtube.com host)
  const S = MT.newMeter();
  let t = new Date(2026, 10, 12, 15, 0, 0).getTime();
  let nudged = false;
  for (let i = 0; i < 70 && !nudged; i++) {
    t += 5000;
    const r = MT.push(S, {
      ts: t, dur: 5, tabId: 2, host: 'www.youtube.com', site: 'youtube.com',
      shapeSamples: 2, itemsInView: 2.5, mediaShare: 0.85, textShare: 0.03, itemsSeen: 2,
      activeSecs: 5, videoSecs: 5, scrollPx: 400, scrollEvents: 2, urlChanges: i % 2 === 0 ? 1 : 0, urlAutoChanges: 0
    }, { settings: st, feedRoot: true, score: ytShortsScore });
    if (r.nudge) {
      nudged = true;
      assert.equal((S.hops && S.hops['youtube.com']) ? S.hops['youtube.com'].length : 0, 0, 'Shorts feedRoot never pollutes /watch video hops');
      MT.applyAction(S, 'close', t, 'youtube.com', st, { latencySec: 2 });
    }
  }
  assert.ok(nudged, 'Shorts still nudges on schedule');
  for (let j = 1; j <= 40; j++) {
    t += 5000;
    const r = MT.push(S, {
      ts: t, dur: 5, tabId: 1, host: 'www.youtube.com', site: 'youtube.com',
      shapeSamples: 2, itemsInView: 5, mediaShare: 0.45, textShare: 0.12, itemsSeen: 0,
      activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 0, urlAutoChanges: 0
    }, { settings: st, samePlaylist: true, score: ytEduScore });
    assert.equal(r.still, true, 'Education lecture stays still immediately after closing Shorts (tick ' + j + ')');
    assert.equal(r.ownDrift, false);
    assert.equal(r.ret, false, 'returning to Education lecture must never fire rule-relapse');
    assert.equal(r.meter, 0, 'meter stays 0 on the lecture');
    assert.equal(r.nudge, null, 'no follow-up nudge on the lecture');
  }
  assert.equal((S.sh['youtube.com'].backs || []).length, 0, 'zero return strikes from returning to lecture');

  // 2. Anti-bypass: closing Shorts (tab 2) and opening a brand-new Shorts tab (tab 3) or Gaming video (tab 4) immediately relapses
  const S2 = MT.newMeter();
  let t2 = t;
  for (let i = 0; i < 70; i++) {
    t2 += 5000;
    const r = MT.push(S2, {
      ts: t2, dur: 5, tabId: 2, host: 'www.youtube.com', site: 'youtube.com',
      shapeSamples: 2, itemsInView: 2.5, mediaShare: 0.85, textShare: 0.03, itemsSeen: 2,
      activeSecs: 5, videoSecs: 5, scrollPx: 400, scrollEvents: 2, urlChanges: 1, urlAutoChanges: 0
    }, { settings: st, feedRoot: true, score: ytShortsScore });
    if (r.nudge) { MT.applyAction(S2, 'close', t2, 'youtube.com', st, { latencySec: 2 }); break; }
  }
  t2 += 15000;
  const rBackShorts = MT.push(S2, {
    ts: t2, dur: 5, tabId: 3, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 2.5, mediaShare: 0.85, textShare: 0.03, itemsSeen: 2,
    activeSecs: 5, videoSecs: 5, scrollPx: 300, scrollEvents: 1, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, feedRoot: true, score: ytShortsScore });
  assert.equal(rBackShorts.ownDrift, true, 'new Shorts tab drifts on its very first window');
  assert.equal(rBackShorts.ret, true, 'reopening Shorts in a new tab immediately triggers rule-relapse');
  assert.ok(rBackShorts.meter >= st.limitMin * 30, 'meter jumps to at least half full');
  assert.equal(S2.sh['youtube.com'].backs.length, 1);

  // Gaming video after closing Shorts also relapses immediately
  const S2g = MT.newMeter();
  S2g.sh['youtube.com'] = Object.assign(PO.newSiteHist(), { left: t2 - 15000 });
  const rBackGame = MT.push(S2g, {
    ts: t2, dur: 5, tabId: 4, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 4, mediaShare: 0.6, textShare: 0.08, itemsSeen: 0,
    activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, score: ytGameScore });
  assert.equal(rBackGame.ownDrift, true);
  assert.equal(rBackGame.ret, true, 'opening a leisure Gaming video after closing Shorts still triggers relapse');

  // 3. Active curated Education playlist (tab 1) stays still even if unrelated /watch hops happened on tab 2; People & Blogs playlist still counts hops
  const S3 = MT.newMeter();
  let t3 = t;
  for (let i = 0; i < 4; i++) {
    t3 += 15000;
    MT.push(S3, {
      ts: t3, dur: 5, tabId: 2, host: 'www.youtube.com', site: 'youtube.com',
      shapeSamples: 2, itemsInView: 4, mediaShare: 0.5, textShare: 0.1, itemsSeen: 0,
      activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 1, urlAutoChanges: 1
    }, { settings: st, score: ytBlogScore });
  }
  assert.ok((S3.hops['youtube.com'] || []).length >= 3 && S3.chain['youtube.com'], 'unrelated /watch hops and autoplay recorded');
  t3 += 5000;
  const rPlEdu = MT.push(S3, {
    ts: t3, dur: 5, tabId: 1, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 5, mediaShare: 0.45, textShare: 0.12, itemsSeen: 0,
    activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, samePlaylist: true, score: ytEduScore });
  assert.equal(rPlEdu.still, true, 'curated Education playlist is not invalidated by unrelated /watch hops on another tab');
  const rPlBlog = MT.push(S3, {
    ts: t3 + 5000, dur: 5, tabId: 5, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 5, mediaShare: 0.45, textShare: 0.12, itemsSeen: 0,
    activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, samePlaylist: true, score: ytBlogScore });
  assert.equal(rPlBlog.still, false, 'People & Blogs playlist still respects hop limit (no vlog-playlist loophole)');

  // 4. Dual-monitor same-host check: visible lecture (tab 1) alongside active Shorts (tab 2) must NOT drain the meter
  const S4 = MT.newMeter();
  let t4 = t;
  S4.meter = 100;
  MT.push(S4, {
    ts: t4, dur: 5, tabId: 2, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 2.5, mediaShare: 0.85, textShare: 0.03, itemsSeen: 2,
    activeSecs: 5, videoSecs: 5, scrollPx: 400, scrollEvents: 2, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, feedRoot: true, score: ytShortsScore });
  const mAfterShorts = S4.meter;
  const rSideLecture = MT.push(S4, {
    ts: t4 + 3000, dur: 5, tabId: 1, host: 'www.youtube.com', site: 'youtube.com',
    shapeSamples: 2, itemsInView: 5, mediaShare: 0.45, textShare: 0.12, itemsSeen: 0,
    activeSecs: 5, videoSecs: 5, scrollPx: 0, scrollEvents: 0, urlChanges: 0, urlAutoChanges: 0
  }, { settings: st, samePlaylist: true, score: ytEduScore });
  assert.equal(rSideLecture.ownDrift, false, 'lecture itself is not drifting');
  assert.ok(S4.meter >= mAfterShorts, 'side-by-side lecture on same host does not drain meter while Shorts is actively drifting');

  // 5. Reddit Home feed (tab 10) -> nudge -> Close -> return to Reddit search text thread (tab 11, same www.reddit.com host)
  const S5 = MT.newMeter();
  let t5 = t;
  for (let i = 0; i < 70; i++) {
    t5 += 5000;
    const r = MT.push(S5, {
      ts: t5, dur: 5, tabId: 10, host: 'www.reddit.com', site: 'reddit.com',
      shapeSamples: 5, itemsInView: 6, mediaShare: 0.8, textShare: 0.05, itemsSeen: 2,
      activeSecs: 5, videoSecs: 0, scrollPx: 900, scrollEvents: 10, urlChanges: 0, urlAutoChanges: 0
    }, { settings: st, feedRoot: true, score: redditScore });
    if (r.nudge) { MT.applyAction(S5, 'close', t5, 'reddit.com', st, { latencySec: 2 }); break; }
  }
  for (let j = 1; j <= 6; j++) {
    t5 += 5000;
    const r = MT.push(S5, {
      ts: t5, dur: 5, tabId: 11, host: 'www.reddit.com', site: 'reddit.com',
      shapeSamples: 5, itemsInView: 1, mediaShare: 0, textShare: 0.55, itemsSeen: 0,
      activeSecs: 5, videoSecs: 0, scrollPx: 100, scrollEvents: 1, urlChanges: 0, urlAutoChanges: 0
    }, { settings: st, lookup: true, score: redditScore });
    assert.equal(r.still, true, 'Reddit search text thread stays still immediately after closing Reddit home feed (tick ' + j + ')');
    assert.equal(r.ownDrift, false);
    assert.equal(r.ret, false);
    assert.equal(r.meter, 0);
  }
});