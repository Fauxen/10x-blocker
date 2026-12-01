// Server aggregation tests + one real HTTP round trip (run: node --test test/unit/*.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const SC = require('../../server/core.js');
const C = '../../extension/src/core/';
const U = require(C + 'util.js'), M = require(C + 'model.js'), P = require(C + 'privacy.js'), N = require(C + 'nudges.js'), S = require(C + 'sites.js');

const report = (o) => Object.assign({ schema: 4, client: 't', g: null, s: [[0, 0]], sv: S.VERSION, e: [], c: [], a: 0 }, o);
const gi = (st, id) => N.geneIndex(st.catalog.variants.find((v) => v.id === id).g); // how devices name a nudge
const noisy = (truth, rng) => P.addNoise(P.clipL2(truth, P.CFG.CLIP), P.CFG.SIGMA * P.CFG.CLIP, rng);

test('trimmed mean ignores a minority of wild values', () => {
  const v = [[1, 1], [1.1, 0.9], [0.9, 1.1], [1, 1], [50, -50], [1.05, 0.95], [0.95, 1.05], [1, 1], [1, 1], [-40, 40]];
  const m = SC.trimmedMean(v, 0.2);
  assert.ok(Math.abs(m[0] - 1) < 0.05 && Math.abs(m[1] - 1) < 0.05, JSON.stringify(m));
});

test('reports are validated strictly, and a clear signal moves the model downhill', () => {
  const st = SC.newState(0, { minReports: 5000 }), rng = U.seeded(1);
  assert.equal(SC.addReport(st, { schema: 2 }, 1).ok, false, 'the old format with server-chosen numbers is refused');
  assert.equal(SC.addReport(st, report({ sv: 99 }), 1).ok, false);
  assert.equal(SC.addReport(st, Object.assign(report({}), { m: 7 }), 1).ok, false, 'no extra fields');
  // 400 people whose answers say "less feed-like than you think" for the bias, each update noised as on a device
  for (let i = 0; i < 400; i++) SC.addReport(st, report({ g: noisy([0, 0, 0, 0, 0.6], rng) }), 2);
  const r = SC.closeRound(st, 3, rng);
  assert.equal(r.model.stepped, true, JSON.stringify(r.model));
  assert.ok(st.model.intercept < M.SEED.intercept && st.model.version === 1);
  assert.equal(M.validateModel(SC.bundle(st, 4).model), null, 'published model passes the device-side check');
});

test('with no real signal, the shared model does not random-walk on the noise (rounds of 10, as shipped)', () => {
  // the reviewer's case: 1,000 honest devices whose true update is zero, rounds closing every 10 reports
  const st = SC.newState(0), rng = U.seeded(21);
  let t = 0, steps = 0;
  for (let day = 0; day < 30; day++) {
    for (let i = 0; i < 1000; i++) {
      SC.addReport(st, report({ g: noisy([0, 0, 0, 0, 0], rng) }), ++t);
      if (SC.roundDue(st, t)) { const r = SC.closeRound(st, t, rng); if (r.model.stepped) steps++; }
    }
  }
  const moved = Math.hypot(...st.model.coef.map((w, i) => w - M.SEED.coef[i]), st.model.intercept - M.SEED.intercept);
  assert.ok(steps <= 1 && moved < 0.45, 'steps ' + steps + ', moved ' + moved.toFixed(3));
  console.log('# 30 days of pure-noise reports, rounds of 10: ' + steps + ' model steps, moved ' + moved.toFixed(3) + ' (L2)');
});

test('a step that breaks a canary page is refused', () => {
  const st = SC.newState(0, { lr: 50, maxStep: 50 });
  for (let i = 0; i < 100; i++) SC.addReport(st, report({ g: [1, 1, -1, 1, 0] }), 1); // would push feeds below 0.5
  const r = SC.closeRound(st, 2, U.seeded(2));
  assert.equal(r.model.stepped, false);
  assert.match(r.model.reason, /canary/);
  assert.equal(st.model.version, 0);
});

test('too few gradients carry over to the next round', () => {
  const st = SC.newState(0);
  for (let i = 0; i < 60; i++) SC.addReport(st, report({ g: [0, 0, 0, 0, P.CFG.SIGMA / 2] }), 1);
  assert.equal(SC.closeRound(st, 2).model.stepped, false, 'below the batch size');
  for (let i = 0; i < 60; i++) SC.addReport(st, report({ g: [0, 0, 0, 0, P.CFG.SIGMA / 2] }), 3);
  assert.equal(SC.closeRound(st, 4).model.stepped, true, 'the carried-over 60 count towards the batch');
});

test('site priors emerge from randomised answers, only with enough visits', () => {
  const st = SC.newState(0), rng = U.seeded(5);
  const reddit = S.INDEX['reddit.com'], wiki = S.INDEX['wikipedia.org'];
  // 40000 device-days (about 1300 people for a month). Each report covers one random site of the 117, so this is
  // roughly 340 reports per site. Truth: 40% visit reddit, 80% of those drift; 40% visit wikipedia, 10% of those drift.
  for (let i = 0; i < 40000; i++) {
    const si = Math.floor(rng() * S.LIST.length);
    let cat = 0;
    if (si === reddit && rng() < 0.4) cat = rng() < 0.8 ? 2 : 1;
    if (si === wiki && rng() < 0.4) cat = rng() < 0.1 ? 2 : 1;
    SC.addReport(st, report({ s: [[si, P.kRR(cat, 3, P.CFG.EPS_SITE, rng)]] }), 1);
  }
  SC.closeRound(st, 2, rng);
  const pri = Object.fromEntries(SC.sitePriors(st));
  assert.ok(pri[reddit] > 0.3, 'reddit prior positive: ' + pri[reddit]);
  assert.ok(pri[wiki] < -0.3, 'wikipedia prior negative: ' + pri[wiki]);
  assert.ok(Object.keys(pri).length < 20, 'sites with no real visits stay unpublished: ' + Object.keys(pri).length);
});

test('catalog evolution retires a clear loser and breeds valid children', () => {
  const st = SC.newState(0, { evolveEvery: 1, minExposure: 30, maxVariants: 18 });
  const rng = U.seeded(9);
  const truth = {}; st.catalog.variants.forEach((v) => { truth[v.id] = v.id === 6 ? 0.7 : v.id === 3 ? 0.02 : 0.35; });
  for (let i = 0; i < 4000; i++) {
    const v = st.catalog.variants[Math.floor(rng() * 12)];
    SC.addReport(st, report({ e: [[N.geneIndex(v.g), 1, 0, P.rrBit(rng() < truth[v.id] ? 1 : 0, P.CFG.EPS_EVENT, rng)]] }), 1);
  }
  SC.closeRound(st, 2, rng);
  const ids = st.catalog.variants.map((v) => v.id);
  assert.ok(ids.indexOf(3) < 0, 'variant 3 (2% success) retired');
  assert.ok(ids.indexOf(6) >= 0, 'variant 6 (70% success) kept');
  assert.ok(st.catalog.variants.length === 18 && st.catalog.version === 1, st.catalog.variants.length);
  const b = SC.bundle(st, 3);
  const v = N.validateCatalog(b.catalog);
  assert.equal(v.variants.length, 18, 'everything the server publishes passes the device-side gene check');
  const best = b.catalog.variants.find((x) => x.id === 6);
  assert.ok(best.a / (best.a + best.b) > 0.55, 'de-biased success estimate for the winner: ' + JSON.stringify(best));
});

test('nudge results are kept per context, so devices start each context from the network', () => {
  const st = SC.newState(0), rng = U.seeded(12);
  const id = st.catalog.variants[0].id;
  for (let i = 0; i < 3000; i++) {
    const ctx = i % 2 ? 1 : 4, worked = rng() < (ctx === 1 ? 0.75 : 0.15);
    SC.addReport(st, report({ e: [[gi(st, id), 2, ctx, P.rrBit(worked ? 1 : 0, P.CFG.EPS_EVENT, rng)]] }), 1);
  }
  SC.closeRound(st, 2, rng);
  const v = SC.bundle(st, 3).catalog.variants.find((x) => x.id === id);
  const m = (ab) => ab[0] / (ab[0] + ab[1]);
  assert.ok(m(v.c[1]) > 0.6 && m(v.c[4]) < 0.3 && Math.abs(m(v.c[0]) - 0.5) < 1e-9, JSON.stringify(v.c));
  assert.ok(N.validateCatalog({ version: 1, variants: [v] }).variants[0].c, 'devices accept the per-context numbers');
});

test('sparse traffic: partial rounds wait 7 days, scale decay by report count, and never breed variants on noise', () => {
  const st1 = SC.newState(0), st10 = SC.newState(0), rng = U.seeded(77);
  // Seed identical evidence in both states
  st1.sites[0] = [100, 50, 50]; st10.sites[0] = [100, 50, 50];
  st1.catalog.variants[0].n1 = 20; st1.catalog.variants[0].o1 = 10;
  st10.catalog.variants[0].n1 = 20; st10.catalog.variants[0].o1 = 10;

  // Partial round with 1 report is NOT due at 24h, IS due at 7 days (168h)
  SC.addReport(st1, report({ s: [[1, 0]] }), 1000);
  assert.equal(SC.roundDue(st1, 1000 + 24 * U.HOUR), false, '1-report round does not close after 24h');
  assert.equal(SC.roundDue(st1, 1000 + 168 * U.HOUR), true, '1-report round closes after 7 days');

  // Ten 1-report rounds decay site & nudge counts identically to one 10-report round
  SC.closeRound(st1, 2000, rng);
  for (let i = 1; i < 10; i++) {
    SC.addReport(st1, report({ s: [[1, 0]] }), 2000 + i);
    SC.closeRound(st1, 3000 + i, rng);
  }
  for (let i = 0; i < 10; i++) SC.addReport(st10, report({ s: [[1, 0]] }), 1000 + i);
  SC.closeRound(st10, 4000, rng);

  assert.ok(Math.abs(st1.sites[0][0] - st10.sites[0][0]) < 1e-9, 'ten 1-report rounds equal one 10-report round decay');
  assert.ok(Math.abs(st1.catalog.variants[0].n1 - st10.catalog.variants[0].n1) < 1e-9);
  assert.equal(st1.catalog.variants.length, 16, 'below 30 showings per parent, round 3/6/9 never breeds random variants on noise');
});

test('the public page escapes what it shows', () => {
  const PG = require('../../server/pages.js');
  const html = PG.home({ ok: true, now: 0, reports: 1234567, rounds: 0, inRound: 0, minReports: 10, maxRoundHours: 24, opened: 0, model: 0, variants: 16, lastRound: null, contact: 'a"b<c@d.org' });
  assert.ok(!html.includes('a"b<c'), 'the contact is escaped');
  assert.match(html, /<b>1,234,567<\/b>/);
});

test('HTTP: report, rate limit, bundle, admin close, pages', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgsrv-'));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, [path.join(__dirname, '../../server/server.js')], {
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, MIN_REPORTS: '100', ADMIN_TOKEN: 'test-admin-token-0123456789abcdef', REPORTS_PER_DAY: '2', MIN_GRADIENTS: '1' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    await new Promise((res, rej) => { child.stdout.on('data', (d) => /learning server/.test(String(d)) && res()); setTimeout(() => rej(new Error('server did not start')), 5000); });
    const base = 'http://127.0.0.1:' + port;
    const post = (body, type) => fetch(base + '/v1/report', { method: 'POST', headers: { 'Content-Type': type || 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    assert.equal((await post(report({ g: [0, 0, 0, 0, 0.5] }))).status, 200);
    assert.equal((await post('not json')).status, 400);
    assert.equal((await post(report({}))).status, 429, 'third report from the same address today is refused');
    const b = await (await fetch(base + '/v1/bundle')).json();
    assert.equal(b.model.version, 0);
    assert.equal((await fetch(base + '/v1/admin/close', { method: 'POST' })).status, 403);
    const cl = await (await fetch(base + '/v1/admin/close', { method: 'POST', headers: { Authorization: 'Bearer test-admin-token-0123456789abcdef' } })).json();
    assert.equal(cl.round.reports, 1, 'the round closed with the one report');
    assert.equal(cl.model, 0, 'one noised update is no clear signal, so the model stays put');
    const st = await (await fetch(base + '/v1/stats')).json();
    assert.equal(st.reports, 1);
    // the pages people see
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /^text\/html/);
    assert.match(home.headers.get('content-security-policy'), /default-src 'none'/);
    const html = await home.text();
    assert.match(html, /<b>1<\/b><span>reports received/);
    assert.match(html, /<b>1<\/b><span>rounds finished/);
    assert.match(html, /id="privacy"/);
    assert.ok(!/<script/i.test(html), 'the public page runs no script');
    assert.equal((await fetch(base + '/privacy')).status, 200);
    const hd = await fetch(base + '/', { method: 'HEAD' });
    assert.equal(hd.status, 200, 'monitors that send HEAD get 200');
    const adm = await fetch(base + '/admin');
    assert.equal(adm.status, 200);
    assert.match(adm.headers.get('x-robots-tag'), /noindex/);
    assert.match(adm.headers.get('content-security-policy'), /script-src 'self'/);
    const admHtml = await adm.text();
    assert.match(admHtml, /<script src="\/admin\.js"><\/script>/);
    const js = await fetch(base + '/admin.js');
    assert.match(js.headers.get('content-type'), /javascript/);
    const jsText = await js.text();
    assert.doesNotThrow(() => new (require('vm').Script)(jsText), 'the inbox script parses');
    assert.ok(!/test-admin-token/.test(html + admHtml + jsText), 'the token is in no page');
    assert.match(await (await fetch(base + '/robots.txt')).text(), /Disallow: \/admin/);
    // the goodbye page the browser opens when the extension is removed
    const bye = await fetch(base + '/bye?v=1.2.0&d=7');
    assert.equal(bye.status, 200);
    assert.match(bye.headers.get('content-security-policy'), /form-action 'self'/);
    const byeHtml = await bye.text();
    assert.match(byeHtml, /name="v" value="1\.2\.0"/); assert.match(byeHtml, /name="d" value="7"/);
    assert.match(byeHtml, /findahelpline\.com/, 'it points to free helplines');
    assert.ok(!/<script/i.test(byeHtml), 'no script on the goodbye page');
    assert.match(await (await fetch(base + '/bye?v=<x>&d=99')).text(), /name="v" value=""/, 'odd values from the address are dropped, not echoed');
    const postBye = (body, headers) => fetch(base + '/bye', { method: 'POST', redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, headers || {}), body });
    let pr = await postBye('v=1.2.0&d=7&reason=too-many&text=' + encodeURIComponent('Nudged me\u0007 during a call'), { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(pr.status, 303); assert.equal(pr.headers.get('location'), '/bye?sent=1');
    assert.match(await (await fetch(base + '/bye?sent=1')).text(), /Thank you/);
    assert.equal((await postBye('reason=too-many', { 'Sec-Fetch-Site': 'cross-site' })).status, 403, 'another website cannot post it');
    assert.equal((await postBye('reason=hack')).status, 400, 'only the fixed reasons');
    assert.equal((await fetch(base + '/bye', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 415);
    assert.equal((await fetch(base + '/v1/admin/goodbyes')).status, 403, 'goodbyes need the token');
    const gb = await (await fetch(base + '/v1/admin/goodbyes', { headers: { Authorization: 'Bearer test-admin-token-0123456789abcdef' } })).json();
    assert.equal(gb.count, 1); assert.equal(gb.counts['too-many'], 1);
    assert.deepEqual([gb.items[0].ver, gb.items[0].d, gb.items[0].text], ['1.2.0', 7, 'Nudged me  during a call'], 'control characters are cleaned out');
    assert.ok(gb.labels['too-many'], 'the inbox gets readable labels');
    const saved = fs.readFileSync(path.join(dir, 'state.json'), 'utf8');
    assert.ok(!/127\.0\.0\.1|::1|::ffff/.test(saved), 'no IP address in the stored state');
  } finally { child.kill('SIGTERM'); }
});
