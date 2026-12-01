// 10x Blocker visual sweep: every on-page screen with nasty data (a very long site name, a messy Urdu + emoji tab
// title, an Urdu + emoji plan), at three window sizes, photographed in real Chromium with the real extension. It also
// measures what a screenshot can miss: whether a card runs off the screen, and whether 10x Blocker's styles still
// apply on a page whose security policy forbids inline styles. Not pass/fail: a person looks at the pictures.
//
//   node test/e2e/visual.js        VISUAL_OUT=/some/dir  (PNG contact sheets + report.json; default: a temp folder)
//
// The extension is copied with its shadow root opened so the measurements can see inside it.
const path = require('path'), fs = require('fs'), os = require('os'), https = require('https'), http = require('http');
const { execFileSync, spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..'), SITE = path.join(__dirname, 'site');
const OUT = process.env.VISUAL_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'dgv-'));
const WEB = 8767, LS = 8792;
const LONG = 'www.the-very-long-name-of-a-scrolling-site-for-testing.com';
const TITLE = '(12) 📚 مقالہ برائے اردو ادب اور تاریخ کا جائزہ – Chapter 3 - Google Docs';
const PLAN = '🙂 کھڑا ہو کر پانی پیوں گا، then open my thesis draft and write one more paragraph before anything else!!!';
const VIEWS = [['wide', 1200, 800], ['small', 420, 600], ['zoom200', 600, 400]]; // 600×400 CSS px is a 1200×800 window at 200%
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const EXT = fs.mkdtempSync(path.join(os.tmpdir(), 'dgv-ext-'));
  fs.cpSync(path.join(ROOT, 'extension'), EXT, { recursive: true });
  const cjs = path.join(EXT, 'content.js');
  fs.writeFileSync(cjs, fs.readFileSync(cjs, 'utf8').replace("attachShadow({ mode: 'closed' })", "attachShadow({ mode: 'open' })"));
  // the Support link switched on, so its screens get photographed too
  const cfg = path.join(EXT, 'config.js');
  fs.mkdirSync(path.join(EXT, 'pay'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'fixtures', 'raast-sample.svg'), path.join(EXT, 'pay', 'raast-qr.svg')); // fake account
  fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/DEFAULT_SERVER: '[^']*'/, "DEFAULT_SERVER: ''").replace(/TIP_URL: '[^']*'/, "TIP_URL: 'https://example.com/coffee'").replace("TIP_PK_URL: ''", "TIP_PK_URL: 'https://example.com/pk'")
    .replace("TIP_PK_QR: ''", "TIP_PK_QR: 'pay/raast-qr.svg'").replace("TIP_PK_NAME: ''", "TIP_PK_NAME: 'محمد Test Account with a very long name'"));

  const tls =fs.mkdtempSync(path.join(os.tmpdir(), 'dgv-tls-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', path.join(tls, 'k.pem'), '-out', path.join(tls, 'c.pem')], { stdio: 'ignore' });
  const web = https.createServer({ key: fs.readFileSync(path.join(tls, 'k.pem')), cert: fs.readFileSync(path.join(tls, 'c.pem')) }, (q, s) => {
    const u = new URL(q.url, 'http://x');
    const f = path.join(SITE, path.basename(u.pathname) || 'feed.html');
    if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
    const h = { 'Content-Type': 'text/html' };
    // a strict page: no inline styles allowed (its own included), scripts only inline
    if (u.searchParams.get('csp')) h['Content-Security-Policy'] = "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src 'self' data:";
    s.writeHead(200, h); fs.createReadStream(f).pipe(s);
  }).listen(WEB);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'dgv-ls-'));
  const ls = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(LS), HOST: '127.0.0.1', DATA_DIR: data }), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => ls.stdout.on('data', (d) => /learning server/.test(String(d)) && r()));

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dgv-prof-')), {
    channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT,
      '--host-resolver-rules=MAP ' + LONG + ' 127.0.0.1, MAP www.work-visual.com 127.0.0.1, MAP www.shield-visual.com 127.0.0.1']
  });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const EXTURL = 'chrome-extension://' + new URL(sw.url()).host + '/';
  const S = (fn, arg) => sw.evaluate(fn, arg);
  for (const p of ctx.pages()) await p.close().catch(() => {}); // the setup page that opens on install
  await S(async (plan) => {
    await state();
    ST.sync.onboarded = Date.now();
    Object.assign(ST.commit.settings, { plan, askIntent: false, askQuestions: false, limitMin: 20 });
    touch('commit', 'sync');
    self.__forced = null;
    const ch = B.choose; B.choose = function (...a) { return self.__forced || ch.apply(this, a); };
    const push = MT.push; MT.push = function (...a) { const o = push.apply(this, a); o.nudge = null; o.spent = null; if (o.block && o.block.fresh) o.block = null; return o; };
    self.__deliver = async (tabId, o) => {
      const tab = await chrome.tabs.get(tabId), host = new URL(tab.url).hostname, site = U.siteOf(host);
      return run(async (s) => {
        self.__forced = { id: 'visual', g: o.g, explore: false };
        const plan = Object.assign({ excludeKinds: [], requireAfter: false, excludePrimary: [], noBreakChip: false, soften: false, rules: o.rules || [] }, o.plan || {});
        const res = { nudge: { level: o.level, site, host, ctx: { id: 0, key: 'feed/fresh' }, plan, countdown: o.countdown || 0, ackCountdown: o.ackCountdown || 0, allowAck: o.allowAck !== false,
          overridesLeft: o.overridesLeft === undefined ? 2 : o.overridesLeft, typed: !!o.typed, mins: 47, scrollPx: 98000, overBudget: false }, score: { contrib: [1, 0.6, 0, 0], parts: { site: 0, prior: 0.5, hour: 0, cat: 0 } } };
        await deliverNudge(s, res, { site, vh: 800 }, tab, Date.now());
        self.__forced = null;
      });
    };
  }, PLAN);

  const work = await ctx.newPage();
  await work.goto('https://www.work-visual.com:' + WEB + '/article.html', { waitUntil: 'domcontentloaded' });
  await work.evaluate((t) => { document.title = t; }, TITLE);
  const report = [];
  const shots = {}; // case -> [{view, file}]
  async function page(url, view) {
    await S(() => run((s) => { s.meter.rest = {}; touch('meter'); })); // each screen starts clean (a closure from the last one would win)
    const p = await ctx.newPage();
    await p.setViewportSize({ width: view[1], height: view[2] });
    await p.goto(url, { waitUntil: 'domcontentloaded' });
    await p.bringToFront();
    let id = null;
    for (let i = 0; i < 40 && !id; i++) { id = await S(async (u) => { const t = (await chrome.tabs.query({})).filter((x) => x.url === u); return t.length ? t[t.length - 1].id : null; }, p.url()); if (!id) await sleep(150); }
    for (let i = 0; i < 40; i++) { if (await S((i) => chrome.tabs.sendMessage(i, { type: 'ping' }).then((r) => !!(r && r.ok)).catch(() => false), id)) break; await sleep(200); }
    await S(async (o) => { const w = await chrome.tabs.get(o.w), t = await chrome.tabs.get(o.t); lastWork.set(t.windowId, { tabId: o.w, title: w.title, site: U.siteOf(new URL(w.url).hostname), ts: Date.now() }); }, { w: await S(async (u) => (await chrome.tabs.query({})).find((x) => x.url.startsWith(u)).id, 'https://www.work-visual.com'), t: id });
    return { p, id };
  }
  // what a picture can hide: anything of ours that runs past the edges of the window, and unstyled UI
  const measure = (p) => p.evaluate(() => {
    const h = document.querySelector('driftguard-ui'); if (!h || !h.shadowRoot) return { ui: false };
    const out = { ui: true, offscreen: [], styled: null };
    for (const el of h.shadowRoot.querySelectorAll('.card, .bar, .ask, .shield-pill, .toast, button, input')) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const card = el.closest && el.closest('.card');
      if (card && card !== el && card.scrollHeight > card.clientHeight) continue; // inside a card that scrolls: reachable by scrolling it
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.offscreen.push((el.className || el.tagName) + ' ' + Math.round(r.top) + '..' + Math.round(r.bottom) + ' / ' + innerHeight);
    }
    const c = h.shadowRoot.querySelector('.card, .bar, .ask, .shield-pill');
    if (c) out.styled = getComputedStyle(c).position === 'absolute' || getComputedStyle(c).position === 'fixed';
    return out;
  });
  async function shoot(name, view, p) {
    const file = name + '-' + view[0] + '.png';
    await p.screenshot({ path: path.join(OUT, file) });
    const m = await measure(p);
    report.push({ name, view: view[0], m });
    (shots[name] = shots[name] || []).push({ view: view[0], file, w: view[1], h: view[2] });
  }
  const clear = (id) => S((i) => sendTab(i, { type: 'clear' }), id);
  const feedUrl = (q) => 'https://' + LONG + ':' + WEB + '/feed.html?' + q;

  const cases = [
    ['nudge-L1-card', async (f) => S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 1, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'blur' } } })],
    ['nudge-L2-breath-back', async (f) => S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 2, countdown: 20, g: { kind: 'breath', tone: 'warm', delay: 0, primary: 'back', after: 'grey' }, rules: ['rule-switch'] } })],
    ['nudge-L3-typed-intent-back', async (f) => S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 3, typed: true, countdown: 40, ackCountdown: 20, g: { kind: 'intent', tone: 'plain', delay: 0, primary: 'back', after: 'blur' }, rules: ['rule-typed'] } })],
    ['nudge-L3-zero-keep', async (f) => S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 3, typed: true, overridesLeft: 0, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'blur' } } })],
    ['nudge-L2-mirror-direct', async (f) => S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 2, g: { kind: 'mirror', tone: 'direct', delay: 6, primary: 'close', after: 'none' } } })],
    ['closed-site', async (f) => S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 20 * 60000, minutes: 20, since: Date.now(), why: 'back' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id)],
    ['closed-site-zero-keep', async (f) => S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      const ov = s.meter.overrides.slice(); s.meter.overrides = [Date.now(), Date.now(), Date.now(), Date.now()];
      s.meter.rest[site] = { until: Date.now() + 20 * 60000, minutes: 20, since: Date.now(), why: 'back' }; touch('meter');
      await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); s.meter.overrides = ov; }), f.id)],
    ['closed-site-ended', async (f) => { await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 1200, minutes: 30, since: Date.now(), why: 'tuned' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id); await sleep(2200); }],
    // one-tap setup leaves the plan empty: the closed screen then offers something small to do
    ['closed-site-no-plan', async (f) => S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host), plan = s.commit.settings.plan;
      s.commit.settings.plan = ''; s.meter.rest[site] = { until: Date.now() + 20 * 60000, minutes: 20, since: Date.now(), why: 'back' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); s.commit.settings.plan = plan; }), f.id)],
    ['closed-site-ended-no-plan', async (f) => { await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host), plan = s.commit.settings.plan;
      s.commit.settings.plan = ''; s.meter.rest[site] = { until: Date.now() + 1200, minutes: 30, since: Date.now(), why: 'tuned' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); s.commit.settings.plan = plan; }), f.id); await sleep(2200); }],
    ['block-list', async (f) => S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname;
      s.commit.settings.blockList = [U.siteOf(host)]; touch('commit'); await showBlock(s, tab, blockFor(s, U.siteOf(host), host, Date.now()), Date.now()); s.commit.settings.blockList = []; }), f.id)],
    ['intent-bar', async (f) => S((i) => sendTab(i, { type: 'intentAsk', breaks: [5, 10, 15] }), f.id)],
    ['quick-question', async (f) => S((i) => { askFor.set(i, null); return sendTab(i, { type: 'ask' }); }, f.id)],
    ['break-over', async (f) => S((o) => sendTab(o.i, { type: 'breakOver', mins: 15, canExtend: true, planText: o.plan }), { i: f.id, plan: PLAN })],
    ['toast', async (f) => S((i) => sendTab(i, { type: 'toast', text: 'Easing off for today: gentler nudges. A site can still close for a while.' }), f.id)]
  ];
  for (const [name, run] of cases) {
    for (const v of VIEWS) {
      const f = await page(feedUrl(name + v[0]), v);
      await f.p.mouse.move(100, 100);
      await run(f); await sleep(name === 'closed-site-ended' ? 300 : 700);
      await shoot(name, v, f.p);
      await clear(f.id).catch(() => {}); await f.p.close();
    }
  }
  // the picture shield on an adult page, and tucked into its corner pill
  for (const v of VIEWS) {
    const f = await page('https://www.shield-visual.com:' + WEB + '/adult.html', v); await sleep(900);
    await shoot('shield-card', v, f.p);
    await f.p.locator('driftguard-ui [data-shield=tuck]').click(); await sleep(250);
    await shoot('shield-pill', v, f.p);
    await f.p.close();
  }
  // a page whose security policy forbids inline styles
  {
    const v = VIEWS[0], f = await page(feedUrl('csp=1'), v);
    await S((o) => self.__deliver(o.t, o.n), { t: f.id, n: { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'none' } } }); await sleep(700);
    await shoot('strict-csp-nudge', v, f.p); await clear(f.id); await f.p.close();
    const g = await page('https://www.shield-visual.com:' + WEB + '/adult.html?csp=1', v); await sleep(900);
    const blur = await g.p.evaluate(() => getComputedStyle(document.querySelector('img')).filter);
    report.push({ name: 'strict-csp-shield', view: 'wide', m: { imgFilter: blur } });
    await shoot('strict-csp-shield', v, g.p); await g.p.close();
  }
  // the popup with long values, settings and setup at a narrow width, the server's goodbye page
  {
    const f = await page(feedUrl('popup'), VIEWS[0]);
    for (let i = 0; i < 6; i++) { await f.p.mouse.wheel(0, 600); await sleep(1000); }
    await S(() => run((s) => { const now = Date.now();
      s.commit.pending = { strictness: { value: 'gentle', applyAt: now + 3600000, hot: true }, blockList: { remove: ['the-very-long-name-of-a-scrolling-site-for-testing.com'], value: 'the-very-long-name-of-a-scrolling-site-for-testing.com', applyAt: now + 600000 } };
      s.commit.pause.pending = { minutes: 15, applyAt: now + 600000 }; s.meter.ease = U.dayKey(now); s.meter.day.rests = 3; touch('commit', 'meter'); }));
    const pop = await ctx.newPage(); await pop.setViewportSize({ width: 360, height: 760 });
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(1500);
    await pop.fill('#fbText', 'x'.repeat(200)); await pop.locator('#fbText').focus(); await sleep(200);
    await pop.screenshot({ path: path.join(OUT, 'popup.png'), fullPage: true }); (shots.popup = []).push({ view: 'popup', file: 'popup.png', w: 360, h: 760 });
    await pop.close(); await f.p.close();
    await S(() => run((s) => { s.commit.pending = {}; s.commit.pause.pending = null; touch('commit'); }));
    for (const [name, url] of [['settings', EXTURL + 'options.html'], ['setup', EXTURL + 'onboarding.html'], ['feedback', EXTURL + 'feedback.html'], ['noaccess', EXTURL + 'noaccess.html?u=' + encodeURIComponent('https://' + LONG + '/feed')], ['transparency', EXTURL + 'transparency.html'], ['support', EXTURL + 'support.html'], ['support-pk', EXTURL + 'support.html#pk'],['goodbye', 'http://127.0.0.1:' + LS + '/bye?v=1.5.0&d=7']]) {
      const p = await ctx.newPage(); await p.setViewportSize({ width: 420, height: 800 }); await p.goto(url); await sleep(900);
      const wide = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      report.push({ name, view: 'small', m: { horizontalScroll: wide.sw > wide.cw + 1, scrollWidth: wide.sw } });
      await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); (shots[name] = []).push({ view: 'small', file: name + '.png', w: 420, h: 800 });
      await p.close();
    }
    // settings with sticky Save bar active at narrow width
    {
      const p = await ctx.newPage(); await p.setViewportSize({ width: 420, height: 700 }); await p.goto(EXTURL + 'options.html'); await sleep(600);
      await p.click('#strictness button[data-v=gentle]'); await sleep(200);
      const wide = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      report.push({ name: 'settings-dirty', view: 'small', m: { horizontalScroll: wide.sw > wide.cw + 1, scrollWidth: wide.sw } });
      await p.screenshot({ path: path.join(OUT, 'settings-dirty.png') }); (shots['settings-dirty'] = []).push({ view: 'small', file: 'settings-dirty.png', w: 420, h: 700 });
      await p.close();
    }
    // the "All set" screen as someone setting up for the first time sees it, with the Support line
    await S(() => { ST.sync.onboarded = 0; touch('sync'); });
    const od = await ctx.newPage(); await od.setViewportSize({ width: 420, height: 800 }); await od.goto(EXTURL + 'onboarding.html'); await sleep(500);
    await od.click('#start'); await sleep(500);
    const odw = await od.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    report.push({ name: 'setup-done', view: 'small', m: { horizontalScroll: odw.sw > odw.cw + 1, scrollWidth: odw.sw } });
    await od.screenshot({ path: path.join(OUT, 'setup-done.png'), fullPage: true }); (shots['setup-done'] = []).push({ view: 'small', file: 'setup-done.png', w: 420, h: 800 });
    await od.close();
  }
  // contact sheets: each screen at every size side by side, scaled down, one picture per screen
  const sheet = await ctx.newPage();
  for (const [name, list] of Object.entries(shots)) {
    const imgs = list.map((x) => '<figure><img src="data:image/png;base64,' + fs.readFileSync(path.join(OUT, x.file)).toString('base64') + '" style="width:' + Math.round((x.view === 'wide' ? 0.5 : x.view === 'zoom200' ? 0.75 : 0.75) * x.w) + 'px"><figcaption>' + x.view + '</figcaption></figure>').join('');
    await sheet.setContent('<body style="margin:0;background:#888;font:13px sans-serif;display:flex;gap:10px;align-items:flex-start;padding:8px"><b style="writing-mode:vertical-rl">' + name + '</b>' + imgs + '</body>');
    await sheet.setViewportSize({ width: 1500, height: 400 });
    await sheet.screenshot({ path: path.join(OUT, 'sheet-' + name + '.png'), fullPage: true });
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  console.log('visual sweep written to ' + OUT);
  for (const r of report) if ((r.m.offscreen && r.m.offscreen.length) || r.m.styled === false || r.m.horizontalScroll || (r.m.imgFilter !== undefined && !/blur/.test(r.m.imgFilter)) || r.m.ui === false)
    console.log('LOOK ' + r.name + ' ' + r.view + ' ' + JSON.stringify(r.m));
  await ctx.close(); web.close(); ls.kill('SIGTERM');
  process.exit(0);
})().catch((e) => { console.log('VISUAL CRASHED ' + (e && e.stack || e)); process.exit(2); });
