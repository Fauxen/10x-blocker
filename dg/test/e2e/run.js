// End-to-end test in real Chromium: node test/e2e/run.js
// A local web server serves a fake reddit feed (www.reddit.com is mapped to 127.0.0.1) and a work page; a local
// learning server receives the report. Checks onboarding, sensing with the v0.4.3 measurement, the intent bar,
// nudges at levels 1 and 2, the response map's habituation rule ("Got it" then more scrolling), after-effects,
// a rest block, the block list, "Back to work", learning from answers, the settings cooling-off, importing v0.4
// exports, the report + transparency page, and finally an in-place upgrade from the real v0.4.3 tester build.
// DG_V0_WINDOWS / DG_V0_FEEDBACK: optional paths to real v0.4 exports for the import step.
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const { chromium } = pw;
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const EXT = path.join(ROOT, 'extension');
const SITE = path.join(__dirname, 'site');
const WEB = Number(process.env.DG_E2E_WEB_PORT || 8765), LS = Number(process.env.DG_E2E_SERVER_PORT || 8790); // override to run two copies side by side
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VERSION_UNDER_TEST = () => JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const res = [];
const check = (name, ok, extra) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra))); };

(async () => {
  // The fake sites are served over HTTPS with a throwaway self-signed certificate: newer Chromium sends
  // www.reddit.com (HSTS-preloaded) to https:// even when the address says http://.
  const tlsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-tls-'));
  require('child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=www.reddit.com',
    '-keyout', path.join(tlsDir, 'k.pem'), '-out', path.join(tlsDir, 'c.pem')], { stdio: 'ignore' });
  const web = require('https').createServer({ key: fs.readFileSync(path.join(tlsDir, 'k.pem')), cert: fs.readFileSync(path.join(tlsDir, 'c.pem')) }, (q, s) => {
    const f = path.join(SITE, path.basename(new URL(q.url, 'http://x').pathname) || 'feed.html');
    if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': 'text/html' }); fs.createReadStream(f).pipe(s);
  }).listen(WEB);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-ls-'));
  const ls = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(LS), DATA_DIR: data, MIN_REPORTS: '1', MIN_GRADIENTS: '1', ADMIN_TOKEN: 'e2e-admin-token-0123456789abcdef' }), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => ls.stdout.on('data', (d) => /learning server/.test(String(d)) && r()));

  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-prof-'));
  const ctx = await chromium.launchPersistentContext(prof, {
    channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1100, height: 760 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--host-resolver-rules=MAP www.reddit.com 127.0.0.1']
  });
  try {
    let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;

    // 1. onboarding opens by itself on install; choose "receive and contribute" with the local server
    let onb = ctx.pages().find((p) => p.url().includes('onboarding.html'));
    for (let i = 0; !onb && i < 20; i++) { await sleep(250); onb = ctx.pages().find((p) => p.url().includes('onboarding.html')); }
    check('onboarding page opens on install', !!onb);
    check('with no server in this build, one plain Start button', await onb.locator('#startLocal').isVisible() && await onb.locator('#startShare').isHidden());
    await onb.click('details.card > summary');
    await onb.fill('#serverUrl', 'http://localhost:' + LS);
    await onb.fill('#plan', 'stand up and open my notes');
    await onb.fill('#limitMin', '2');
    check('with a server, "Start, and help it learn" is the one big button', await onb.locator('#startShare').isVisible());
    await onb.screenshot({ path: path.join(os.tmpdir(), 'dg-onboarding.png'), fullPage: true });
    await onb.click('#startShare');
    await sleep(300);
    const s0 = await sw.evaluate(() => ST.commit.settings);
    check('onboarding saved settings', s0 && s0.learning === 'share' && s0.serverUrl === 'http://localhost:' + LS && s0.limitMin === 2 && /notes/.test(s0.plan), s0);
    await onb.close();

    // 2. a work tab first (becomes the "Back to ..." target)
    const work = await ctx.newPage();
    await work.goto('https://127.0.0.1:' + WEB + '/article.html');
    await work.bringToFront();
    await work.mouse.move(400, 300);
    for (let i = 0; i < 10; i++) { await work.mouse.wheel(0, 120); await work.keyboard.press('Shift'); await sleep(1000); }
    await sleep(1500);

    // 3. the feed: the intent bar should appear on arrival (reddit.com is a known feed site)
    const feed = await ctx.newPage();
    await feed.goto('https://www.reddit.com:' + WEB + '/feed.html');
    await feed.bringToFront();
    await feed.mouse.move(500, 380);
    const host = feed.locator('driftguard-ui');
    let barSeen = false;
    for (let i = 0; i < 14 && !barSeen; i++) { await sleep(1000); barSeen = await feed.evaluate(() => { const h = document.querySelector('driftguard-ui'); return !!h; }); }
    check('10x Blocker UI host appears on the feed (intent bar)', barSeen);
    const offered = await sw.evaluate(() => ST.commit.offers.length);
    check('intent question was offered on arrival at a known feed site', offered === 1, offered);
    await sleep(800);
    await feed.screenshot({ path: path.join(os.tmpdir(), 'dg-intent.png') });
    // scroll like a feed for 20 s so the tab gate and features fill up
    let stop = false;
    const scroller = (async () => { while (!stop) { try { await feed.mouse.wheel(0, 380); } catch (e) { return; } await sleep(700); } })();
    await sleep(20000);
    const snap = await sw.evaluate(() => { const s = [...snaps.values()].find((x) => x.site === 'reddit.com'); return s ? { p: s.p, pOwn: s.pOwn, f: s.f } : null; });
    check('feed page scores as a feed (v0.4.3 measurement, v0.4 detector)', snap && snap.p > 0.8 && snap.pOwn > 0.8, snap);
    const wsnap = await sw.evaluate(() => { const s = [...snaps.values()].find((x) => x.site === '127.0.0.1'); return s ? { p: s.p, f: s.f } : null; });
    check('work page scored as purposeful', wsnap && wsnap.p < 0.3, wsnap);

    // 4. fast-forward the meter to just below the limit, then a level-1 nudge must come within ~15 s
    await sw.evaluate(() => { ST.meter.meter = ST.commit.settings.limitMin * 60 - 4; });
    const nudgeId = async (ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const p = await sw.evaluate(() => { const x = ST.pend.filter((q) => !q.done && !q.action); return x.length ? { id: x[x.length - 1].id, level: x[x.length - 1].level, primary: x[x.length - 1].primary, vid: x[x.length - 1].vid } : null; });
        if (p) return p;
        await sleep(500);
      }
      return null;
    };
    const n1 = await nudgeId(20000);
    check('first nudge arrives and is level 1', n1 && n1.level === 1, n1);
    const locked1 = await feed.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');
    check('level 1 does not lock the page', !locked1);
    await feed.screenshot({ path: path.join(os.tmpdir(), 'dg-nudge1.png') });
    // the card lives in a closed shadow root, so answer "Got it" through the same handler its button calls
    const kind1 = await sw.evaluate((id) => { const p = ST.pend.find((q) => q.id === id); return { kind: ST.meter.sh['reddit.com'] && ST.meter.sh['reddit.com'].lastKind, ctx: p.ctxKey }; }, n1.id);
    check('first nudge is in the "scroll feed, fresh" context', kind1.ctx === 'feed/fresh', kind1);
    await sw.evaluate((id) => onAction({ id, action: 'ack' }), n1.id);
    await feed.evaluate(() => 0); await sw.evaluate(() => 0);
    await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' }); await chrome.tabs.sendMessage(t.id, { type: 'hide' }); });
    const learned1 = await sw.evaluate(() => ({ k: ST.learner.acc.k, n: ST.learner.personal.n, log: ST.learner.log.slice(-1)[0] }));
    check('"Got it" became a training example', learned1.k >= 1 && learned1.log && learned1.log.label === 'ack', learned1);
    // ...and then the scrolling goes on: that "Got it" is spent as a "Keep going" and the site counts as habituated
    let spentSeen = false;
    for (let i = 0; i < 20 && !spentSeen; i++) { await sleep(1000); spentSeen = await sw.evaluate(() => !!(ST.meter.sh['reddit.com'] && ST.meter.sh['reddit.com'].tuned.length)); }
    check('"Got it" followed by more scrolling counts as tuning out (and spends a "Keep going")', spentSeen && (await sw.evaluate(() => ST.meter.overrides.length)) === 1);

    // 5. the next nudge: level 2, no free dismiss, a different kind, and the page changes if you stay
    await sw.evaluate(() => { ST.meter.meter = ST.commit.settings.limitMin * 60 - 4; });
    const n2 = await nudgeId(25000);
    check('second nudge is level 2', n2 && n2.level === 2, n2);
    const p2 = await sw.evaluate((id) => { const p = ST.pend.find((q) => q.id === id); return { ctx: p.ctxKey, after: p.after, kind: p.g.kind, rules: p.rules }; }, n2.id);
    check('after a tune-out: habituated context, a different kind, and an after-effect', p2.ctx === 'feed/habituated' && p2.kind !== kind1.kind && p2.after !== 'none' && p2.rules.indexOf('rule-switch') >= 0, Object.assign(p2, { first: kind1.kind }));
    await sleep(800);
    const locked2 = await feed.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');
    check('level 2 locks scrolling', locked2);
    await feed.screenshot({ path: path.join(os.tmpdir(), 'dg-nudge2.png') });
    // reloading the page is not a way past a dimmed nudge: it comes back, still unanswered, and the page locks again
    await feed.reload();
    let relocked = false;
    for (let i = 0; i < 16 && !relocked; i++) { await sleep(500); relocked = await feed.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden').catch(() => false); }
    const still = await sw.evaluate((id) => { const p = ST.pend.find((q) => q.id === id); return p && !p.action && !p.done; }, n2.id);
    check('a reload brings the unanswered dimmed nudge back', relocked && still, { relocked, still });
    await sleep(400);
    // press Enter: focus is on the primary button (the healthy choice) for level 2+
    await feed.keyboard.press('Enter');
    await sleep(1500);
    const after = await sw.evaluate((id) => { const p = ST.pend.find((q) => q.id === id); return p ? { action: p.action, leftAt: !!p.leftAt, closed: p.closed } : null; }, n2.id);
    check('Enter on a level-2 nudge takes the healthy primary action (' + (n2 && n2.primary) + ')', after && (after.action === 'back' || after.action === 'close') && after.leftAt, after);
    stop = true; await scroller;
    if (after && after.action === 'back') {
      const active = await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return t && t.url; });
      check('"Back to ..." switched to the work tab', /article\.html/.test(active || ''), active);
    } else {
      const gone = !ctx.pages().some((p) => p.url().includes('feed.html'));
      check('"Close this tab" closed the feed', gone);
    }

    // 5b. after-effects and blocks on a fresh feed tab (if "Back to ..." left the old feed tab open, close it first)
    for (const pg of ctx.pages()) if (pg.url().includes('feed.html')) await pg.close();
    const feed2 = await ctx.newPage();
    await feed2.goto('https://www.reddit.com:' + WEB + '/feed.html');
    await feed2.bringToFront();
    await feed2.mouse.move(500, 380);
    let stop2 = false;
    const scroller2 = (async () => { while (!stop2) { try { await feed2.mouse.wheel(0, 300); } catch (e) { return; } await sleep(800); } })();
    await sleep(7000);
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' });
      ST.fx.after['reddit.com'] = { mode: 'blur', until: Date.now() + 120000 };
      await chrome.tabs.sendMessage(t.id, { type: 'after', mode: 'blur', until: Date.now() + 120000 });
    });
    await sleep(3000);
    const blurredN = await feed2.evaluate(() => [...document.querySelectorAll('.post')].filter((x) => /blur/.test(x.style.filter)).length);
    check('"blur" after-effect blurs the posts as they come into view', blurredN >= 2, blurredN);
    await feed2.screenshot({ path: path.join(os.tmpdir(), 'dg-blur.png') });
    await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' }); delete ST.fx.after['reddit.com']; await chrome.tabs.sendMessage(t.id, { type: 'after', mode: 'grey' }); });
    await sleep(6000);
    const unblurred = await feed2.evaluate(() => [...document.querySelectorAll('.post')].filter((x) => /blur/.test(x.style.filter)).length);
    const greyRep = await sw.evaluate(() => { const s = [...snaps.values()].find((x) => x.site === 'reddit.com'); return s && s.after; });
    check('switching to "grey" un-blurs the posts and the page reports the mode', unblurred === 0 && greyRep === 'grey', { unblurred, greyRep });
    await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' }); await chrome.tabs.sendMessage(t.id, { type: 'after', mode: 'none' }); });
    // a rest block: the site is covered, locked, and only a "Keep going" with a reason opens it early
    await sw.evaluate(() => { ST.meter.rest['reddit.com'] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now() }; });
    await sleep(6500);
    const restShown = await sw.evaluate(() => [...shownBlock.values()].indexOf('reddit.com') >= 0);
    const restLocked = await feed2.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');
    check('a resting site is covered and locked', restShown && restLocked, { restShown, restLocked });
    await feed2.screenshot({ path: path.join(os.tmpdir(), 'dg-rest.png') });
    const noReason = await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' }); return onBlockAction({ choice: 'keep', reasonLen: 3 }, t); });
    check('opening a rest block early needs a typed reason', noReason && noReason.ok === false, noReason);
    const lifted = await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://www.reddit.com/*' }); return onBlockAction({ choice: 'keep', reasonLen: 24, reasonKind: 'work' }, t); });
    await feed2.evaluate(() => 0);
    await sleep(6500);
    const unlocked = await feed2.evaluate(() => getComputedStyle(document.documentElement).overflow !== 'hidden');
    check('with a reason it opens (and costs a "Keep going")', lifted && lifted.ok && unlocked && (await sw.evaluate(() => ST.meter.overrides.length)) === 2, { lifted, unlocked });
    stop2 = true; await scroller2;
    // your own block list: instant to add, blocks on load, removal waits out the cooling-off
    await sw.evaluate(() => { const r = K.propose(ST.commit, { blockList: ['reddit.com'] }, Date.now()); touch('commit'); return r; });
    const feed3 = await ctx.newPage();
    await feed3.goto('https://www.reddit.com:' + WEB + '/feed.html');
    await feed3.bringToFront();
    await sleep(1500);
    const listLocked = await feed3.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');
    check('a site on the block list is blocked as soon as it loads', listLocked && (await sw.evaluate(() => [...shownBlock.values()].indexOf('reddit.com') >= 0)));
    await feed3.screenshot({ path: path.join(os.tmpdir(), 'dg-blocklist.png') });
    const rm = await sw.evaluate(() => { const r = K.propose(ST.commit, { blockList: [] }, Date.now()); touch('commit'); return { r, list: ST.commit.settings.blockList }; });
    check('taking a site off the block list waits out the cooling-off', rm.list.length === 1 && rm.r.delayed.length === 1, rm);
    await sw.evaluate(() => { ST.commit.settings.blockList = []; delete ST.commit.pending.blockList; touch('commit'); });
    await feed2.close(); await feed3.close();

    // 6. settings: looser waits, stricter is instant
    const opt = await ctx.newPage();
    await opt.goto('chrome-extension://' + extId + '/options.html');
    await sleep(600);
    await opt.locator('#limitMin').fill('12');
    await opt.click('#strictness button[data-v=strict]');
    await opt.click('#save');
    await sleep(600);
    const note = await opt.locator('#saveNote').innerText();
    const st1 = await sw.evaluate(() => ST.commit);
    check('stricter applied at once, looser queued for cooling-off', st1.settings.strictness === 'strict' && st1.settings.limitMin === 2 && st1.pending.limitMin && st1.pending.limitMin.value === 12, { note, s: st1.settings.limitMin, p: st1.pending });
    check('settings page shows the queued change', !(await opt.locator('#pendingCard').isHidden()));

    // 6b. bring in v0.4 exports from the settings page (real ones if DG_V0_* are set, else a small synthetic pair)
    const v0dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-v0-'));
    let wf = process.env.DG_V0_WINDOWS, ff = process.env.DG_V0_FEEDBACK;
    if (!wf || !ff) {
      const t0 = Date.now() - 3 * 86400000, wins = [], fb = [];
      for (let i = 0; i < 40; i++) wins.push({ t: t0 + i * 5000, dur: 5, host: 'www.instagram.com', itemsInView: 3, mediaShare: 0.8, textShare: 0.02, itemsSeen: 1, shapeSamples: 5, activeSecs: 4 });
      for (let i = 0; i < 40; i++) wins.push({ t: t0 + 400000 + i * 5000, dur: 5, host: 'www.overleaf.com', itemsInView: 5, mediaShare: 0.6, textShare: 0.1, itemsSeen: 0.2, shapeSamples: 5, activeSecs: 4 });
      fb.push({ t: t0 + 150000, kind: 'user', action: 'drifting', host: 'www.instagram.com' }, { t: t0 + 600000, kind: 'nudge-action', action: 'wrong', host: 'www.overleaf.com' });
      wf = path.join(v0dir, 'driftguard-windows.json'); ff = path.join(v0dir, 'driftguard-feedback.json');
      fs.writeFileSync(wf, JSON.stringify(wins)); fs.writeFileSync(ff, JSON.stringify(fb));
    }
    await opt.reload(); await sleep(600);
    await opt.setInputFiles('#v0win', wf);
    await opt.setInputFiles('#v0fb', ff);
    await opt.click('#v0import');
    let impNote = '';
    for (let i = 0; i < 40 && !/Learned from \d+/.test(impNote); i++) { await sleep(500); impNote = await opt.locator('#v0note').innerText(); }
    check('v0.4 exports imported from the settings page: ' + impNote, /Learned from \d+ old answers/.test(impNote));
    await opt.click('#v0import'); await sleep(1500);
    check('the same history is not learned twice', /already been learned/.test(await opt.locator('#v0note').innerText()));

    // 7. learning network: give a few answers, then force a sync: bundle + report
    for (let i = 0; i < 5; i++) await sw.evaluate(() => { const s = [...snaps.values()][0]; L.learn(ST.learner, example(ST, s), 'focused', Date.now(), currentModel(ST).version); });
    await opt.click('#syncNow');
    await sleep(2500);
    const sy = await sw.evaluate(() => ({ out: ST.outbox.length, last: ST.outbox.slice(-1)[0], err: ST.sync.lastError, bundleAt: ST.sync.bundleAt, model: currentModel(ST).version }));
    check('bundle downloaded from the learning server', sy.bundleAt > 0, sy.err);
    check('one report sent and accepted', sy.out === 1 && sy.last.status === 200 && sy.last.payload.g && sy.last.payload.g.length === 5, sy.last);
    const stats = await (await fetch('http://localhost:' + LS + '/v1/stats')).json();
    check('server counted the report and closed a round', stats.reports === 1 && stats.rounds === 1, stats);
    console.log('     (server model after one noised update: v' + stats.model + '; log: ' + JSON.stringify(stats.log) + ')');
    const keys = Object.keys(sy.last.payload).sort().join(',');
    check('report has exactly the documented fields, and no number the server chose', keys === 'client,e,g,s,schema,sv', keys);
    const raw = JSON.stringify(sy.last.payload);
    check('report contains no hostnames or URLs', !/reddit|127\.0\.0\.1|localhost|article|feed|http/.test(raw), raw);
    await sw.evaluate(() => { ST.sync.bundleAt = 0; });
    await opt.click('#syncNow'); await sleep(1500);
    check('device runs the same model version as the server', (await sw.evaluate(() => currentModel(ST).version)) === stats.model);

    // 7b. the server goes down: the device backs off instead of retrying on every one-minute alarm
    const down = await sw.evaluate(async () => {
      const keep = ST.commit.settings.serverUrl;
      ST.commit.settings.serverUrl = 'http://127.0.0.1:9'; // nothing listens there
      ST.sync.bundleAt = 0; ST.sync.fails = 0; ST.sync.retryAt = 0;
      let calls = 0; const realFetch = self.fetch; self.fetch = (...a) => { calls++; return realFetch(...a); };
      const t = Date.now();
      await syncTick(ST, t, false);
      const first = { calls, retryIn: ST.sync.retryAt - t, err: ST.sync.lastError };
      // every alarm tick (once a minute) before the retry time: no new try. (The wait is randomised, 2.5 to 7.5 minutes,
      // so a fixed 3-minute window made this check fail now and then.)
      const retryAt = ST.sync.retryAt;
      for (let i = 1; t + i * 60000 < retryAt; i++) await syncTick(ST, t + i * 60000, false);
      const after = calls;
      await syncTick(ST, retryAt + 1000, false); // and once that time has passed, it does try again
      const later = calls;
      self.fetch = realFetch;
      ST.commit.settings.serverUrl = keep; ST.sync.fails = 0; ST.sync.retryAt = 0; ST.sync.lastError = '';
      return { first, after, later };
    });
    check('with the server down, the device waits ' + Math.round(down.first.retryIn / 60000) + ' min before trying again instead of retrying every minute',
      down.first.calls === 1 && down.after === 1 && down.later === 2 && down.first.retryIn >= 2.5 * 60000 && /could not reach/.test(down.first.err), down);
    // a report that does not get through is tried again later byte for byte, never rebuilt with new noise
    const retry = await sw.evaluate(async () => {
      const keep = ST.commit.settings.serverUrl, day = U.dayKey(Date.now() - U.DAY);
      ST.commit.settings.serverUrl = 'http://127.0.0.1:9';
      ST.sync.reportedDay = ''; ST.sync.pending = null; ST.sync.nextFor = day; ST.sync.nextAt = 0;
      const bodies = []; const realFetch = self.fetch;
      self.fetch = (u, o) => { if (o && o.body) bodies.push(o.body); return realFetch(u, o); };
      await sendReport(ST, 'http://127.0.0.1:9', day, Date.now());
      await sendReport(ST, 'http://127.0.0.1:9', day, Date.now() + 6 * U.MIN);
      self.fetch = realFetch;
      const entry = ST.outbox.slice(-1)[0];
      ST.commit.settings.serverUrl = keep; ST.sync.pending = null; ST.sync.reportedDay = day; ST.sync.fails = 0; ST.sync.retryAt = 0; ST.sync.lastError = '';
      return { n: bodies.length, same: bodies.length === 2 && bodies[0] === bodies[1], attempts: entry.attempts.length, status: entry.status };
    });
    check('a report that did not get through is retried byte for byte, and every try is listed', retry.same && retry.attempts === 2 && retry.status === 0, retry);

    // 8. transparency page lists the report verbatim
    const tp = await ctx.newPage();
    await tp.goto('chrome-extension://' + extId + '/transparency.html');
    await sleep(600);
    const ttext = await tp.locator('#outbox').innerText();
    check('transparency page shows the sent report', /server answered 200/.test(ttext) && /"schema": 3/.test(ttext) && /no answer/.test(ttext));

    // 9. popup renders
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 600 });
    await pop.goto('chrome-extension://' + extId + '/popup.html');
    await sleep(800);
    const ptxt = await pop.locator('body').innerText();
    check('popup renders meter, today and network status', /Drift meter/.test(ptxt) && /min of feeds/.test(ptxt) && /model v\d/.test(ptxt), ptxt.slice(0, 300));
    // the feedback bar at the bottom of the popup: type, press the arrow, and the message reaches the server
    const fbPh = await pop.locator('#fbText').getAttribute('placeholder');
    await pop.locator('#fbText').fill('e2e feedback: the rest block felt too long');
    const fbHint = await pop.locator('#fbNote').innerText();
    await pop.locator('#fbSend').click();
    let fbNote = '';
    for (let i = 0; i < 20 && !/Sent|Saved|Could|no server/.test(fbNote); i++) { await sleep(250); fbNote = await pop.locator('#fbNote').innerText(); }
    const fbGot = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: LS, path: '/v1/admin/feedback', headers: { Authorization: 'Bearer e2e-admin-token-0123456789abcdef' } },
      (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); }).on('error', () => resolve(null)));
    check('feedback bar sends to the server, says what is sent before sending, and clears after',
      /suggestions or complaints/.test(fbPh) && /Leave out anything private/.test(fbHint) && /Sent/.test(fbNote) && await pop.locator('#fbText').inputValue() === '' &&
      !!fbGot && fbGot.items.some((x) => x.text === 'e2e feedback: the rest block felt too long' && x.ver === VERSION_UNDER_TEST()), { fbPh, fbHint, fbNote, fbGot });
    await pop.screenshot({ path: path.join(os.tmpdir(), 'dg-popup.png') });
    await opt.screenshot({ path: path.join(os.tmpdir(), 'dg-options.png'), fullPage: true });

    // after all of the above (browsing, nudges, blocks, a report, importing the v0.4 exports) storage stays far below
    // Chrome's 10 MB limit, so 1.1 does not need the unlimitedStorage permission
    const used = await sw.evaluate(async () => { await flushSave(); return chrome.storage.local.getBytesInUse(null); });
    check('storage in use stays small (no unlimited storage needed): ' + Math.round(used / 1024) + ' KB', used < 1024 * 1024, used);

    // 10. first start over a v0.4.3 tester's storage (what 1.1 finds when it is unzipped over the tester and reloaded):
    //     the exact keys v0.4.3 writes (windows in chunks w0..wN under meta, answers in fb, rules in settings)
    const t0 = Date.now() - 86400000, wins = [];
    for (let i = 0; i < 24; i++) wins.push({ t: t0 + i * 5000, dur: 5, host: 'www.reddit.com', itemsInView: 5, mediaShare: 0.7, textShare: 0.05, itemsSeen: 1, shapeSamples: 5, activeSecs: 5, ver: '0.4.3' });
    const mig = await sw.evaluate(async (w) => {
      await flushSave();
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ meta: { start: 0, chunk: 0 }, w0: w, fb: [{ t: w[20].t, kind: 'user', action: 'drifting', host: 'www.reddit.com' }, { t: w[23].t, kind: 'nudge-action', action: 'close', host: 'www.reddit.com', level: 1 }],
        votes: { 'reddit.com': [2, 0] }, settings: { limitMin: 7, strictness: 'strict', snoozeMin: 4, overridesPerHour: 3, useWaits: true, useVideoCategory: false } });
      ST = null; loading = null; // a cold start of the worker
      await state();
      const old = Object.keys(await chrome.storage.local.get(['w0', 'fb', 'meta'])).sort().join(',');
      return { m: ST.sync.migratedV0, s: ST.commit.settings, site: ST.learner.personal.site['reddit.com'], old };
    }, wins);
    check('first start over v0.4.3 storage keeps the old rules', mig.s.limitMin === 7 && mig.s.strictness === 'strict' && mig.s.overridesPerHour === 3 && mig.s.youtubeHint === false, mig.s);
    check('...learns from the old answers once', mig.m && mig.m.n === 2 && mig.site > 0, mig);
    check('...then removes the raw old recordings and keeps the answer log', mig.old === 'fb' && mig.m.freed >= 1, mig.old);
    const again = await sw.evaluate(async () => { await flushSave(); ST = null; loading = null; await state(); return ST.learner.personal.n; });
    check('a second start does not learn them again', Math.abs(again - 1.9) < 1e-9, again);
  } finally {
    await ctx.close();
    ls.kill('SIGTERM');
  }

  web.close();
  const ok = res.every(Boolean);
  console.log(ok ? 'E2E OK (' + res.length + ' checks)' : 'E2E FAILED (' + res.filter((x) => !x).length + ' of ' + res.length + ')');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('E2E CRASHED', e); process.exit(2); });
