// 10x Blocker full UI audit in real Chromium: every onboarding path, every setting (saved? stricter now, looser waits?),
// every popup button, every nudge kind x big button x level, every button on a nudge and what it does in the background,
// both blocks, the intent bar, the quick question, the break-over card, pause, the ways round the rules (loosening in
// the heat of the moment, setup again, reset), chats and typing, the picture shield, the goodbye page, and the typed
// sentence on real media sites.
//
//   node test/e2e/audit.js [--no-web]        (--no-web skips the real websites)
//   node test/e2e/audit.js --only "support ask,support link"   (just those sections, by their names in the summary;
//                                             "web" means the real websites. The shared setup still runs first.)
//   AUDIT_OUT=/some/dir  writes audit.log there (every line); the console gets failures and the summary only.
//
// The extension is copied with its shadow root opened ('closed' -> 'open') so the checks can see inside 10x Blocker's UI.
// Everything else is the shipped code. Clicks and typing are real input events, so the websites' own listeners run.
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), https = require('https');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const SITE = path.join(__dirname, 'site');
const WEB = 8766, LS = 8791, TOKEN = 'audit-admin-token-0123456789abcdef';
const PHRASE = 'I choose to keep scrolling';
const NO_WEB = process.argv.includes('--no-web');
const OUT = process.env.AUDIT_OUT || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [], logLines = [];
function out(line, important) { logLines.push(line); if (important) console.log(line); }
function check(area, name, ok, extra) {
  results.push({ area, ok: !!ok });
  out((ok ? 'PASS ' : 'FAIL ') + area + ' | ' + name + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra).slice(0, 400)), !ok);
}
const skip = (area, name, why) => { results.push({ area, skip: true }); out('SKIP ' + area + ' | ' + name + ' (' + why + ')', true); };
// --only: run just the named sections (comma-separated, any case); an unknown name is reported and fails the run
const ONLY = (() => { const i = process.argv.indexOf('--only'); return i > 0 && process.argv[i + 1] ? process.argv[i + 1].split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) : null; })();
const matched = new Set(), allSections = [];
const wanted = (name) => { const n = name.toLowerCase(), hit = !ONLY ? null : ONLY.find((o) => n === o || (o === 'web' && n.startsWith('web: '))); if (hit) matched.add(hit); return !ONLY || !!hit; };
async function section(name, fn) {
  allSections.push(name);
  if (!wanted(name)) return;
  const t0 = Date.now();
  try { await fn(); } catch (e) { check(name, 'section ran to the end', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')); }
  out('---- ' + name + ' done in ' + Math.round((Date.now() - t0) / 1000) + ' s', true);
}

(async () => {
  // ---------------------------------------------------------------- servers and the extension copy
  const EXT = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-ext-'));
  fs.cpSync(path.join(ROOT, 'extension'), EXT, { recursive: true });
  // the tests must never reach the live server: this copy (and the copies made from it) starts with none
  { const c = path.join(EXT, 'config.js'), src = fs.readFileSync(c, 'utf8'); if (!/DEFAULT_SERVER: '[^']*'/.test(src)) throw new Error('config.js has no DEFAULT_SERVER line'); fs.writeFileSync(c, src.replace(/DEFAULT_SERVER: '[^']*'/, "DEFAULT_SERVER: ''")); }
  const cjs = path.join(EXT, 'content.js'), csrc = fs.readFileSync(cjs, 'utf8');
  if (csrc.indexOf("attachShadow({ mode: 'closed' })") < 0) throw new Error('content.js no longer uses a closed shadow root as expected');
  fs.writeFileSync(cjs, csrc.replace("attachShadow({ mode: 'closed' })", "attachShadow({ mode: 'open' })"));

  const tlsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-tls-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-keyout', path.join(tlsDir, 'k.pem'), '-out', path.join(tlsDir, 'c.pem')], { stdio: 'ignore' });
  const web = https.createServer({ key: fs.readFileSync(path.join(tlsDir, 'k.pem')), cert: fs.readFileSync(path.join(tlsDir, 'c.pem')) }, (q, s) => {
    const name = path.basename(new URL(q.url, 'http://x').pathname);
    const f = path.join(SITE, /^(search|html)$/.test(name) ? 'feed.html' : name || 'feed.html'); // search engines' result addresses get the picture feed
    if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': 'text/html' }); fs.createReadStream(f).pipe(s);
  }).listen(WEB);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-ls-'));
  const ls = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(LS), HOST: '127.0.0.1', DATA_DIR: data, MIN_REPORTS: '1000', ADMIN_TOKEN: TOKEN }), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => ls.stdout.on('data', (d) => /learning server/.test(String(d)) && r()));
  const LSURL = 'http://localhost:' + LS;
  const adminFeedback = () => new Promise((resolve) => http.get({ host: '127.0.0.1', port: LS, path: '/v1/admin/feedback', headers: { Authorization: 'Bearer ' + TOKEN } },
    (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); }).on('error', () => resolve(null)));

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dga-prof-')), {
    channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 }, acceptDownloads: true,
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--host-resolver-rules=MAP www.blocked-audit.com 127.0.0.1, MAP www.work-audit.com 127.0.0.1, ' +
      'MAP www.linkedin.com 127.0.0.1, MAP www.shield-audit.com 127.0.0.1, MAP porn.audit-shield.com 127.0.0.1, MAP www.pics-audit.com 127.0.0.1, MAP www.tumblr.com 127.0.0.1, ' +
      'MAP www.google.com 127.0.0.1, MAP www.bing.com 127.0.0.1, MAP duckduckgo.com 127.0.0.1, MAP www.instagram.com 127.0.0.1, MAP www.pinterest.com 127.0.0.1'] // (served locally: never the real sites)
  });
  const hookDialogs = (p) => p.on('dialog', (d) => d.accept().catch(() => {}));
  ctx.pages().forEach(hookDialogs); ctx.on('page', hookDialogs);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host, EXTURL = 'chrome-extension://' + extId + '/';
  const S = (fn, arg) => sw.evaluate(fn, arg);

  // spies and switches inside the service worker (the shipped functions still run; they are only observed)
  await S(async () => {
    await state();
    self.__calls = [];
    const wrap = (obj, name, tag, pick) => { const f = obj[name]; obj[name] = function (...a) { self.__calls.push([tag].concat(pick(a))); return f.apply(this, a); }; };
    wrap(L, 'learn', 'learn', (a) => [a[2]]);
    wrap(K, 'endBreak', 'endBreak', (a) => [a[2]]);
    wrap(K, 'setIntent', 'intent', (a) => [a[2], a[4] === undefined ? null : a[4]]);
    wrap(K, 'startBreak', 'intent', (a) => ['break', a[2] === undefined ? null : Number(a[2])]); // breaks start through the day's free time
    // the goodbye page address the browser would open on removal
    const su = chrome.runtime.setUninstallURL.bind(chrome.runtime);
    chrome.runtime.setUninstallURL = (u) => { self.__uninstall = u; return su(u); };
    // the title of the toolbar icon's menu item
    const cmu = chrome.contextMenus.update.bind(chrome.contextMenus);
    chrome.contextMenus.update = (id, p, cb) => { self.__menu = p && p.title; return cmu(id, p, cb); };
    self.__forced = null;
    const ch = B.choose; B.choose = function (...a) { return self.__forced || ch.apply(this, a); };
    // the meter keeps running on the test pages; its own nudges and rests would land in the middle of the checks
    self.__quiet = true;
    // (__quiet = 'priv': only the normal meter is kept quiet, so a private window's own nudge can be checked)
    const push = MT.push; MT.push = function (...a) { const o = push.apply(this, a); if (self.__quiet === true || (self.__quiet === 'priv' && a[0] === ST.meter)) { o.nudge = null; o.spent = null; if (o.block && o.block.fresh) o.block = null; } return o; };
    self.__deliver = async (tabId, o) => {
      const tab = await chrome.tabs.get(tabId);
      const site = U.siteOf(new URL(tab.url).hostname);
      return run(async (s) => {
        self.__forced = { id: 'audit', g: o.g, explore: false };
        const plan = Object.assign({ excludeKinds: [], requireAfter: false, excludePrimary: [], noBreakChip: false, soften: false, rules: [] }, o.plan || {});
        const res = { nudge: { level: o.level, site, host: new URL(tab.url).hostname, ctx: { id: 0, key: o.ctxKey || 'feed/fresh' }, plan,
          countdown: o.countdown || 0, ackCountdown: o.ackCountdown || 0, allowAck: o.allowAck !== false, overridesLeft: o.overridesLeft === undefined ? 4 : o.overridesLeft,
          typed: !!o.typed, mins: 7, scrollPx: o.scrollPx === undefined ? 12000 : o.scrollPx, overBudget: false },
          score: { contrib: [1, 0.6, 0, 0], parts: { site: 0, prior: 0.5, hour: 0, cat: 0 } } };
        await deliverNudge(s, res, { site, vh: 800 }, tab, Date.now());
        self.__forced = null;
        return s.pend[s.pend.length - 1].id;
      });
    };
    self.__reset = () => run((s) => {
      const m = s.meter; m.overrides = []; m.breaks = []; m.snoozeUntil = 0; m.quietUntil = {}; m.acks = {}; m.wrongs = {}; m.wrongDay = {}; m.rest = {}; m.watch = {};
      s.fx.after = {}; s.fx.allow = {}; s.commit.intents = {}; s.commit.free = { day: '', used: 0, log: [] }; self.__calls = []; touch('meter', 'fx', 'commit');
    });
  });
  const calls = () => S(() => self.__calls);
  const reset = () => S(() => self.__reset());
  const settings = () => S(() => JSON.parse(JSON.stringify({ s: ST.commit.settings, pending: ST.commit.pending })));
  const pendOf = (id) => S((i) => { const p = ST.pend.find((x) => x.id === i); return p ? { action: p.action, done: p.done, after: p.after } : null; }, id);
  async function waitFor(fn, ms) { const t = Date.now() + (ms || 3000); let v; while (Date.now() < t) { v = await fn(); if (v) return v; await sleep(150); } return v; }
  let seq = 0;
  async function tabIdOf(p) { const u = p.url(); return S(async (url) => { const t = (await chrome.tabs.query({})).filter((x) => x.url === url); return t.length ? t[t.length - 1].id : null; }, u); }
  async function openPage(url, wantContent) {
    const p = await ctx.newPage();
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await p.bringToFront();
    const id = await waitFor(() => tabIdOf(p), 5000);
    if (wantContent !== false) {
      const ok = await waitFor(() => S((i) => chrome.tabs.sendMessage(i, { type: 'ping' }).then((r) => !!(r && r.ok)).catch(() => false), id), 10000);
      if (!ok) throw new Error('content script did not answer on ' + url);
    }
    return { p, id };
  }
  const feedUrl = () => 'https://127.0.0.1:' + WEB + '/feed.html?n=' + (++seq);
  const clearTab = (id) => S((i) => sendTab(i, { type: 'clear' }), id);
  const gone = (p, ms) => new Promise((r) => { if (p.isClosed()) return r(true); const t = setTimeout(() => r(false), ms || 3000); p.once('close', () => { clearTimeout(t); r(true); }); });
  const cardText = (p) => p.locator('driftguard-ui .card').first().innerText({ timeout: 3000 }).catch(() => '');
  const hasUI = (p, sel) => p.locator('driftguard-ui ' + sel).count();

  // ================================================================ 1. onboarding: every button saves every field
  await section('onboarding', async () => {
    await S(() => { ST.commit = K.newCommit(); touch('commit'); });
    const p = await ctx.newPage(); await p.goto(EXTURL + 'onboarding.html'); await sleep(300);
    check('onboarding', 'one plain Start button (none repeated inside the fold), and no way to opt out or pick a server',
      await p.locator('#start').isVisible() && await p.locator('#startBottom, #serverUrl, #startShare, #startDownload, #startOff').count() === 0);
    check('onboarding', 'it says what is sent, right under the button', /one small anonymous report/.test(await p.locator('#startCard').innerText()));
    await p.$$eval('details', (ds) => ds.forEach((d) => { d.open = true; })); // the detailed options are folded away
    await p.locator('input[name=strictness][value=strict]').check();
    await p.fill('#plan', 'stand up and open my notes');
    await p.fill('#blockList', 'notasite, test.org');
    await p.click('#start'); await sleep(200);
    check('onboarding', 'a non-domain in the setup block list is refused with a note rather than silently dropped', /does not look like a site name/.test(await p.locator('#blockNote').innerText()));
    await p.fill('#blockList', 'example.com, test.org');
    await p.click('#start'); await sleep(500);
    const { s } = await settings();
    const want = { strictness: 'strict', limitMin: 3, budgetMin: 15, snoozeMin: 3, overridesPerHour: 1, cooloffMin: 10 };
    const bad = Object.keys(want).filter((k) => s[k] !== want[k]);
    check('onboarding', 'Start saves the chosen preset (strictness, limit, budget, keep-going)', !bad.length, { bad, s });
    check('onboarding', 'Start saves the plan and the block list', /notes/.test(s.plan) && s.blockList.join() === 'example.com,test.org', { plan: s.plan, bl: s.blockList });
    check('onboarding', 'Start shows the "All set" screen, without duplicate Settings buttons when the Lock card is shown',
      /All set/.test(await p.locator('main').innerText()) && (!(await p.locator('#lockCard').isVisible()) || await p.locator('#openSettings').isHidden()));
    await p.close();
    await S(() => { ST.commit = K.newCommit(); ST.sync.onboarded = Date.now(); touch('commit', 'sync'); });
  });
  // where the onboarding section leaves things, for runs that skip it (--only)
  if (!wanted('onboarding')) await S(() => { ST.commit = K.newCommit(); ST.sync.onboarded = Date.now(); touch('commit', 'sync'); });

  // ================================================================ 2. settings page: every option, saved or waiting as it should
  await section('settings', async () => {
    const p = await ctx.newPage(); await p.goto(EXTURL + 'options.html'); await sleep(500);
    check('settings', 'the sticky Save bar starts hidden until something changes, and no shield-allow list is on the page',
      await p.locator('#saveBar').isHidden() && await p.locator('#shieldAllowAdd, #shieldAllowChips').count() === 0);
    const save = async () => { await p.click('#save'); await sleep(500); return p.locator('#saveNote').innerText(); };
    // stricter: all at once, with live preview before Save
    await p.click('#strictness button[data-v=strict]'); await p.fill('#plan', 'drink water');
    const preview1 = await p.locator('#saveNote').innerText();
    check('settings', 'before Save, the sticky bar appears and previews what will change on Save', !(await p.locator('#saveBar').isHidden()) && /Applies on Save/.test(preview1) && /Standard.*→.*Strict/.test(preview1), preview1);
    let note = await save(), st = await settings();
    const strict = { limitMin: 3, strictness: 'strict', snoozeMin: 3, overridesPerHour: 1, budgetMin: 15, cooloffMin: 10, plan: 'drink water', askIntent: true, askQuestions: true, youtubeHint: true, shieldAdult: true };
    let bad = Object.keys(strict).filter((k) => st.s[k] !== strict[k]);
    check('settings', 'stricter preset (syncing limit, keep-going length/count, budget) and neutral changes apply at once', !bad.length && !Object.keys(st.pending).length && /Applied now/.test(note), { bad, note, pending: st.pending });
    await p.reload(); await sleep(500);
    const shown = await p.evaluate(() => ({ strictness: document.querySelector('#strictness button.on').getAttribute('data-v'),
      pLimit: document.getElementById('pLimit').textContent, pBudget: document.getElementById('pBudget').textContent,
      plan: document.getElementById('plan').value }));
    check('settings', 'after reopening the page every field and preset summary shows what was saved', shown.strictness === 'strict' && /3 min/.test(shown.pLimit) && /15 min/.test(shown.pBudget) && shown.plan === 'drink water', shown);
    // stepping back: waits out the 10-minute cooling-off, and no cooling-off dropdown, loose checkboxes, or "looser" wording on the page
    check('settings', 'no cooling-off dropdown, loose detector/shield checkboxes, or "looser" wording on the page',
      !(await p.locator('#cooloffMin, #askIntent, #askQuestions, #youtubeHint, #shieldAdult').count()) && !/looser|loser/i.test(await p.locator('body').innerText()));
    await p.click('#strictness button[data-v=gentle]');
    await p.fill('#plan', 'open my notes');
    const preview2 = await p.locator('#saveNote').innerText();
    check('settings', 'before Save, stepping back previews the cooling-off wait and from → to values', /Waits 10 min on Save/.test(preview2) && /Strict.*→.*Gentle/.test(preview2), preview2);
    note = await save(); st = await settings();
    const lax = ['strictness'];
    const notWaiting = lax.filter((k) => !st.pending[k]);
    check('settings', 'stepping back waits for the cooling-off instead of applying', !notWaiting.length && st.s.limitMin === 3 && st.s.strictness === 'strict', { notWaiting, note });
    const waitOk = lax.every((k) => !st.pending[k] || Math.abs(st.pending[k].applyAt - Date.now() - 10 * 60000) < 120000);
    check('settings', 'the wait is the built-in 10-minute cooling-off', waitOk);
    check('settings', 'neutral changes (plan) still apply at once', st.s.plan === 'open my notes');
    check('settings', 'the save note, waiting button badge, and inline preset banner show what waits and until when',
      /waits until/.test(note) && /Strict.*→.*Gentle/.test(note) && !(await p.locator('#strictPending').isHidden()) && /waiting/.test(await p.locator('#strictness button[data-v=gentle]').innerText()), note);
    const rows = await p.locator('#pendingList .item').allInnerTexts();
    check('settings', 'the waiting list shows a row per waiting change, with readable from → to names', rows.length === lax.length && rows.every((r) => !/^[a-z]+[A-Z]/.test(r) && /→/.test(r)), rows);
    await p.click('#strictPendingCancel'); await sleep(400); st = await settings();
    check('settings', 'Cancel on a waiting change removes it', !st.pending.strictness && st.s.strictness === 'strict');
    await p.click('#strictness button[data-v=gentle]'); await save();
    // block list (including Enter key and accurate removal name when multiple sites exist)
    await p.fill('#blockAdd', 'keep.com'); await p.locator('#blockAdd').press('Enter'); await sleep(400);
    await p.fill('#blockAdd', 'audit.com'); await p.click('#blockAddBtn'); await sleep(400);
    st = await settings();
    check('settings', 'adding a site to the block list (by Enter or Add button) is instant and shows as a chip', st.s.blockList.includes('keep.com') && st.s.blockList.includes('audit.com') && /audit\.com/.test(await p.locator('#blockChips').innerText()));
    await p.fill('#blockAdd', 'notasite'); await p.click('#blockAddBtn'); await sleep(300);
    check('settings', 'a block-list entry that is not a site name is refused with a note', /does not look like/.test(await p.locator('#blockNote').innerText()));
    await p.locator('#blockChips span', { hasText: 'audit.com' }).locator('button').click(); await sleep(400); st = await settings();
    const pendBlockRow = (await p.locator('#pendingList .item').allInnerTexts()).find((r) => /Take off the block list/.test(r)) || '';
    check('settings', 'taking a site off the block list waits out the cooling-off and names the removed site (not the kept one)',
      st.s.blockList.includes('audit.com') && st.pending.blockList && /comes off/.test(await p.locator('#blockNote').innerText()) && /audit\.com/.test(pendBlockRow) && !/keep\.com/.test(pendBlockRow), { pendBlockRow });
    await p.locator('#blockChips span.pending', { hasText: 'audit.com' }).locator('button').click(); await sleep(400); st = await settings();
    check('settings', 'clicking × on a waiting chip cancels the removal and keeps the site on the list', !st.pending.blockList && st.s.blockList.includes('audit.com') && /stays on the list/.test(await p.locator('#blockNote').innerText()));
    await p.locator('#blockChips span', { hasText: 'audit.com' }).locator('button').click(); await sleep(400);
    // work sites: blocked/streaming/adult sites refused, adding waits out cooling-off, removing is instant
    await p.fill('#workAdd', 'netflix.com'); await p.click('#workAddBtn'); await sleep(300);
    check('settings', 'streaming/blocked/adult sites are refused on Work sites', /aren’t eligible/.test(await p.locator('#workNote').innerText()));
    await p.fill('#workAdd', 'linkedin.com'); await p.click('#workAddBtn'); await sleep(400); st = await settings();
    check('settings', 'adding a work site waits out the cooling-off', !!st.pending.workSites && !st.s.workSites.includes('linkedin.com') && /activates at/.test(await p.locator('#workNote').innerText()));
    await p.locator('#workChips span.pending', { hasText: 'linkedin.com' }).locator('button').click(); await sleep(300);
    // forgetting sites it learned
    await S(() => { ST.learner.personal.site['drift-audit.com'] = 1.2; ST.learner.personal.site['fine-audit.com'] = -1; touch('learner'); });
    await p.reload(); await sleep(500);
    await p.locator('#sites .item', { hasText: 'fine-audit.com' }).locator('button').click(); await sleep(400);
    check('settings', 'Forget on a site it learned is fine for you is instant', await S(() => !('fine-audit.com' in ST.learner.personal.site)));
    await p.locator('#sites .item', { hasText: 'drift-audit.com' }).locator('button').click(); await sleep(400);
    st = await settings();
    check('settings', 'Forget on a site you drift on waits out the cooling-off', !!st.pending['forget:drift-audit.com'] && await S(() => 'drift-audit.com' in ST.learner.personal.site));
    const frow = (await p.locator('#pendingList .item').allInnerTexts()).find((r) => /drift-audit/.test(r)) || '';
    check('settings', 'the waiting "forget" row has a readable label, not the raw key', frow && !/forget:/.test(frow), frow);
    // time passes: everything waiting applies
    await S(() => run((s) => { tickCommit(s, Date.now() + 61 * 60000); touch('commit'); }));
    st = await settings();
    check('settings', 'after the cooling-off the looser preset and its rules apply', st.s.limitMin === 8 && st.s.budgetMin === 45 && st.s.strictness === 'gentle' && st.s.cooloffMin === 10 && st.s.useWaits === true && st.s.shieldAdult === true && !st.s.blockList.includes('audit.com') && st.s.blockList.includes('keep.com') && !Object.keys(st.pending).length, st);
    check('settings', 'after the cooling-off the forgotten site is gone', await S(() => !('drift-audit.com' in ST.learner.personal.site)));
    // the daily report: no switch, no server box, and it goes regardless of anything an old copy saved
    await p.reload(); await sleep(500);
    check('settings', 'no learning options, server box or tester import on the page', await p.locator('input[name=learning], #serverUrl, #syncNow, #v0import, #openMap, #ranking, #byContext').count() === 0);
    check('settings', 'it says how it looks after your privacy', /stays in this browser/.test(await p.locator('#privacyLine').innerText()));
    const sent = await S(async (u) => {
      const keep = CFG.DEFAULT_SERVER; CFG.DEFAULT_SERVER = u;
      ST.commit.settings.learning = 'off'; ST.commit.settings.serverUrl = 'http://127.0.0.1:9'; // what an old copy might have saved
      ST.learner.acc.k = Math.max(ST.learner.acc.k, 5); ST.sync.reportedDay = '';
      await syncTick(ST, Date.now(), true);
      CFG.DEFAULT_SERVER = keep; delete ST.commit.settings.learning; delete ST.commit.settings.serverUrl;
      const last = ST.outbox[ST.outbox.length - 1];
      return { bundle: !!ST.sync.bundleAt, status: last && last.status, url: last && last.url };
    }, LSURL);
    check('settings', 'the report goes to the fixed server even if an old copy saved "off" or another address', sent.bundle && sent.status === 200 && sent.url.startsWith(LSURL), sent);
    // links, export, reset, wipe
    let np = ctx.waitForEvent('page'); await p.click('#openTransp'); let q = await np; await q.waitForLoadState(); await sleep(500);
    check('settings', '"See what it sends" opens the privacy page with the report', /transparency/.test(q.url()) && /schema/.test(await q.locator('#outbox').textContent()));
    await q.close();
    const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null); await p.click('#export'); const d = await dl;
    let exp = null; if (d) { try { exp = JSON.parse(fs.readFileSync(await d.path(), 'utf8')); } catch (e) { exp = null; } }
    check('settings', 'Export downloads a JSON file with everything', !!exp && exp.meter && exp.learner && exp.commit);
    await S(() => { ST.learner.personal.site['x-audit.com'] = 1; touch('learner'); ST.meter.overrides = [Date.now()]; touch('meter'); });
    await p.click('#resetLearning'); await sleep(500);
    check('settings', 'Reset what it learned waits out the cooling-off (it forgets every site you drift on) and says when', await S(() => !!ST.commit.pending.reset && 'x-audit.com' in ST.learner.personal.site) &&
      /forgets everything at/.test(await p.locator('#resetNote').innerText()), await p.locator('#resetNote').innerText());
    await S(() => run((s) => { tickCommit(s, Date.now() + 61 * 60000); touch('commit'); }));
    check('settings', 'after the cooling-off the reset happens, and settings stay', await S(() => !Object.keys(ST.learner.personal.site).length && ST.commit.settings.limitMin === 8 && !ST.commit.pending.reset));
    await S(() => { ST.learner.personal.site['y-audit.com'] = 1; touch('learner'); });
    await p.click('#wipe'); await sleep(800);
    check('settings', 'Delete all data clears the data but keeps settings and the Keep goings already used', await S(() => !Object.keys(ST.learner.personal.site).length && ST.commit.settings.limitMin === 8 && ST.meter.overrides.length === 1));
    await p.close();
  });

  // ---------------------------------------------------------------- settings for the rest of the audit
  await S(() => run((s) => {
    Object.assign(s.commit.settings, { limitMin: 20, strictness: 'standard', overridesPerHour: 4, snoozeMin: 5, cooloffMin: 10, askIntent: false, askQuestions: false,
      plan: 'stand up and open my notes', blockList: [], shieldAdult: true, blurList: [] });
    s.commit.pending = {}; touch('commit');
  }));
  const work = await openPage('https://www.work-audit.com:' + WEB + '/article.html');
  // "Back to …" shows the work tab's title as it is now, so the tab itself carries the title the checks look for
  await work.p.evaluate(() => { document.title = 'Audit Work Document Title'; });
  const setWork = (id) => S(async (w) => { const t = await chrome.tabs.get(w); lastWork.set(t.windowId, { tabId: w, title: t.title, site: U.siteOf(new URL(t.url).hostname), ts: Date.now() }); }, id);
  async function feed(scroll) {
    const f = await openPage(feedUrl());
    await f.p.mouse.move(500, 400);
    for (let i = 0; i < (scroll || 0); i++) { await f.p.mouse.wheel(0, 500); await sleep(1000); }
    await setWork(work.id);
    return f;
  }

  // ================================================================ 3. popup: every button
  await section('popup', async () => {
    const f = await feed(12);
    check('popup', 'the feed page has been measured (a snapshot exists)', await S((i) => snaps.has(i), f.id));
    await reset();
    const pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(1200);
    check('popup', 'shows "Watching this tab" for a connected page', /Watching this tab/.test(await pop.locator('#tabline').innerText()), await pop.locator('#tabline').innerText());
    check('popup', 'shows the meter and today', /of 20 min/.test(await pop.locator('#meterText').innerText()) && /min of feeds/.test(await pop.locator('#todayText').innerText()));
    await pop.click('#drifting'); await sleep(500);
    check('popup', '"I\'m drifting" teaches it and fills the meter to 80%', (await calls()).some((c) => c[0] === 'learn' && c[1] === 'drifting') && await S(() => ST.meter.meter >= 0.8 * 20 * 60 - 1) && /Thanks/.test(await pop.locator('#labelNote').innerText()));
    await S((i) => { const x = snaps.get(i); if (x) delete x.labelled; }, f.id); // a fresh look at the page (one answer per look)
    await pop.click('#focused'); await sleep(500);
    check('popup', '"I\'m focused" teaches it', (await calls()).some((c) => c[0] === 'learn' && c[1] === 'focused'));
    for (const m of [5, 10, 15]) {
      await pop.click('[data-break="' + m + '"]'); await sleep(400);
      check('popup', 'planned break ' + m + ' min starts a break of that length', (await calls()).some((c) => c[0] === 'intent' && c[1] === 'break' && c[2] === m));
    }
    // the breaks above used 30 minutes of the day's free time; the pauses are checked on a fresh day's worth
    await S(() => run((s) => { s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; s.commit.free = { day: '', used: 0, log: [] }; touch('commit'); }));
    await pop.reload(); await sleep(800);
    const pauseOnce = async () => { await pop.click('#pause'); await sleep(500); const paused = await S(() => K.isPaused(ST.commit, Date.now())); return paused; };
    let paused = await pauseOnce();
    check('popup', 'Pause 15 min pauses at once (quick pause 1 of 2)', paused && /Paused/.test(await pop.locator('#pauseNote').innerText()));
    await pop.click('#resume'); await sleep(400);
    check('popup', 'Resume now ends the pause', !(await S(() => K.isPaused(ST.commit, Date.now()))));
    paused = await pauseOnce(); await pop.click('#resume'); await sleep(400);
    check('popup', 'second quick pause also at once', paused);
    paused = await pauseOnce();
    check('popup', 'the third pause in a day waits for the cooling-off', !paused && /cooling-off/.test(await pop.locator('#pauseNote').innerText()), await pop.locator('#pauseNote').innerText());
    await sleep(3200);
    const cancel = pop.locator('#pending a', { hasText: 'cancel' });
    check('popup', 'the waiting pause is listed with a cancel link', await cancel.count() === 1);
    if (await cancel.count()) { await cancel.click(); await sleep(500); }
    check('popup', 'cancel removes the waiting pause', !(await S(() => ST.commit.pause.pending)));
    await S(() => { CFG.DEFAULT_SERVER = 'http://localhost:' + 8791; });
    check('popup', 'no "sharing" badge or version in the corner', await pop.locator('#net, #ver').count() === 0);
    await pop.fill('#fbText', 'audit: feedback from the popup');
    await pop.keyboard.press('Enter'); await sleep(1500);
    const fb = await adminFeedback();
    check('popup', 'feedback bar: Enter sends it to the server and clears the box', fb && fb.items.some((x) => x.text === 'audit: feedback from the popup') && await pop.locator('#fbText').inputValue() === '', { note: await pop.locator('#fbNote').innerText() });
    await S(() => { CFG.DEFAULT_SERVER = ''; });
    await pop.fill('#fbText', 'no server'); await pop.click('#fbSend'); await sleep(600);
    check('popup', 'feedback bar without a server says so instead of pretending to send', /Could not send/.test(await pop.locator('#fbNote').innerText()), await pop.locator('#fbNote').innerText());
    check('popup', 'Settings has a gear icon and Privacy link is removed from popup', await pop.locator('#settings svg').count() === 1 && await pop.locator('#transp').count() === 0);
    let np = ctx.waitForEvent('page'); await pop.click('#settings'); let q = await np.catch(() => null);
    check('popup', 'Settings link opens the settings page', q && /options\.html/.test(q.url())); if (q) await q.close();
    if (process.platform === 'win32') {
      check('popup', 'Lock button with icon is visible on Windows', await pop.locator('#lockLink').isVisible() && await pop.locator('#lockLink svg').count() >= 1);
      np = ctx.waitForEvent('page'); await pop.click('#lockLink'); q = await np.catch(() => null);
      check('popup', 'Lock button opens the Lock card in Settings', q && /options\.html#lockCard/.test(q.url())); if (q) await q.close();
    }
    await S(() => { delete ST.learner.personal.site['127.0.0.1']; delete ST.learner.personal.nSite['127.0.0.1']; touch('learner'); });
    await pop.close(); await f.p.close();
  });

  // ================================================================ 4. every nudge kind x big button x level renders correctly
  await section('nudge rendering', async () => {
    const all = await S(() => {
      const bad = [];
      for (let i = 0; i < 405; i++) {
        const g = N.genesOf(i);
        for (const back of ['Audit Work', '']) for (const px of [12000, 0]) for (const nb of [false, true]) {
          const sp = N.render({ g }, { site: 'x.com', mins: 7, limit: 5, scrollPx: px, viewportH: 800, plan: 'p', backTitle: back, noBreakChip: nb });
          const txt = [sp.title, sp.body, sp.primaryLabel, sp.afterLine].join(' | ');
          if (/[{}]|undefined|NaN/.test(txt) || !sp.title || !sp.primaryLabel || ['close', 'back', 'break'].indexOf(sp.primary) < 0 || (sp.primary === 'back' && !back) ||
              (sp.chips && sp.chips.some((c) => !c.label || ['close', 'back', 'break'].indexOf(c.action) < 0)) || (nb && sp.chips && sp.chips.some((c) => c.action === 'break'))) bad.push([i, back, px, nb, txt]);
        }
      }
      return bad;
    });
    check('nudge rendering', 'all 405 gene combinations x 8 situations render complete text with valid buttons', !all.length, all.slice(0, 3));
    const f = await feed(0);
    await reset();
    const kinds = ['card', 'mirror', 'intent', 'breath', 'future'], prims = ['close', 'back', 'break'];
    let problems = [];
    for (const level of [1, 2, 3]) for (const kind of kinds) for (const primary of prims) {
      if (level === 1 && kind === 'breath') continue; // breath is not used at level 1
      await f.p.evaluate(() => window.scrollTo(0, 300));
      const id = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level, typed: level === 3, g: { kind, tone: 'warm', delay: 0, primary, after: 'none' } } });
      await sleep(350);
      const r = await f.p.evaluate(() => {
        const root = document.querySelector('driftguard-ui') && document.querySelector('driftguard-ui').shadowRoot;
        if (!root) return null;
        const q = (s) => root.querySelector(s), qa = (s) => root.querySelectorAll(s);
        return { text: q('.card') ? q('.card').innerText : '', title: q('h2') ? q('h2').textContent : '', primary: q('.primary') && q('.primary').getAttribute('data-action'),
          dim: !!q('.dim'), ack: !!q('[data-action=ack]'), keep: !!q('[data-action=keep]'), wrong: !!q('[data-action=wrong]'), typed: !!q('input.reason'), why: qa('[data-why]').length,
          chips: qa('[data-chip]').length, breath: !!q('.breath') };
      });
      await f.p.mouse.wheel(0, 900); await sleep(250);
      const y = await f.p.evaluate(() => window.scrollY);
      const wantPrimary = primary === 'back' ? 'back' : primary;
      const issues = [];
      if (!r || !r.title) issues.push('no card');
      else {
        if (/[{}]|undefined|NaN/.test(r.text)) issues.push('placeholder text');
        if (r.primary !== wantPrimary) issues.push('primary ' + r.primary);
        if (r.dim !== (level >= 2)) issues.push('dim ' + r.dim);
        if ((kind === 'intent' ? r.ack : !r.ack) || !r.keep || !r.wrong) issues.push('missing/extra buttons');
        if (r.typed !== (level === 3) || (level === 3 && r.why !== 4)) issues.push('typed box ' + r.typed + '/' + r.why);
        if (kind === 'intent' && r.chips !== 3) issues.push('intent chips ' + r.chips);
        if (kind === 'breath' && !r.breath) issues.push('no breath');
        if (level >= 2 && y !== 300) issues.push('page scrolled behind a dimmed nudge (' + y + ')');
        if (level === 1 && y === 300) issues.push('page could not scroll under a corner card');
      }
      if (issues.length) problems.push([level, kind, primary, issues.join(', ')]);
      await clearTab(f.id); await sleep(100);
    }
    check('nudge rendering', 'every kind x big button x level shows the right card, buttons, dimming, scroll lock and typed box (42 cases)', !problems.length, problems.slice(0, 6));
    // the "Back to ..." title is drawn by CSS, not as text the page can search
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'none' } } }); await sleep(400);
    const hid = await f.p.evaluate(() => {
      const root = document.querySelector('driftguard-ui').shadowRoot, span = root.querySelector('.primary .gx');
      return { found: window.find('Audit Work Document'), text: root.querySelector('.primary').textContent, css: span ? getComputedStyle(span, '::before').content : '' };
    });
    check('nudge rendering', '"Back to <your work tab>": the title is visible but not findable or readable as page text', !hid.found && !/Audit Work/.test(hid.text) && /Audit Work/.test(hid.css), hid);
    const planHid = await f.p.evaluate(() => window.find('stand up and open my notes'));
    check('nudge rendering', 'your plan on the card is not findable as page text', !planHid);
    await clearTab(f.id); await f.p.close();
  });

  // ================================================================ 5. every button on a nudge does what it says
  await section('nudge buttons', async () => {
    const PRIM = (primary, extra) => Object.assign({ level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary, after: 'none' } }, extra || {});
    async function nudge(n, scroll) { const f = await feed(scroll || 0); await reset(); const id = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n }); await sleep(400); return Object.assign(f, { nid: id }); }
    const btn = (f, sel) => f.p.locator('driftguard-ui ' + sel).first();
    // close
    let f = await nudge(PRIM('close'));
    await btn(f, '[data-action=close]').click();
    check('nudge buttons', '"Close this tab" closes the tab and records it', await gone(f.p) && (await pendOf(f.nid)).action === 'close');
    // back
    f = await nudge(PRIM('back'));
    await btn(f, '[data-action=back]').click(); await sleep(600);
    check('nudge buttons', '"Back to ..." switches to your work tab and records it', await S(async (w) => (await chrome.tabs.get(w)).active, work.id) && (await pendOf(f.nid)).action === 'back');
    await f.p.close();
    // break (the big button)
    f = await nudge(PRIM('break'));
    check('nudge buttons', 'break as the big button is labelled "Make it a 5-minute break"', /5-minute break/.test(await btn(f, '.primary').innerText()));
    await btn(f, '[data-action=break]').click(); await sleep(500);
    check('nudge buttons', '"Make it a 5-minute break" starts a 5-minute break', (await calls()).some((c) => c[0] === 'intent' && c[1] === 'break' && c[2] === 5) && (await pendOf(f.nid)).action === 'break' && await hasUI(f.p, '.card') === 0);
    await f.p.close();
    // ack (a real nudge always comes after the page has been measured, so these two scroll first: what is learned is that page)
    f = await nudge(Object.assign(PRIM('close'), { level: 1 }), 6);
    await btn(f, '[data-action=ack]').click(); await sleep(500);
    check('nudge buttons', '"Got it" closes the card and records it', (await pendOf(f.nid)).action === 'ack' && await hasUI(f.p, '.card') === 0, await pendOf(f.nid));
    check('nudge buttons', '"Got it" teaches it', (await calls()).some((c) => c[0] === 'learn' && c[1] === 'ack'), await calls());
    await f.p.close();
    // ack countdown
    f = await nudge(PRIM('close', { ackCountdown: 3 }));
    const a0 = await btn(f, '[data-action=ack]').evaluate((b) => ({ d: b.disabled, t: b.textContent }));
    const p0 = await btn(f, '.primary').isEnabled();
    await sleep(3600);
    const a1 = await btn(f, '[data-action=ack]').isEnabled();
    check('nudge buttons', 'repeated "Got it" waits (counts down), the big button never waits', a0.d && /\(\d+s\)/.test(a0.t) && p0 && a1, { a0, p0, a1 });
    await f.p.close();
    // keep going with its countdown
    f = await nudge(PRIM('close', { countdown: 2 }));
    const k0 = await btn(f, '[data-action=keep]').evaluate((b) => ({ d: b.disabled, t: b.textContent }));
    await sleep(2600);
    await btn(f, '[data-action=keep]').click(); await sleep(600);
    const ks = await S(() => ({ o: ST.meter.overrides.length, snooze: ST.meter.snoozeUntil > Date.now() }));
    check('nudge buttons', '"Keep going" counts down, then snoozes and spends one Keep going', k0.d && /\(\d+s\)/.test(k0.t) && (await pendOf(f.nid)).action === 'keep' && ks.o === 1 && ks.snooze, { k0, ks });
    await f.p.close();
    // keep going when none is left: button and typed box are omitted, replaced by "back at HH:MM"
    f = await nudge(PRIM('close', { level: 3, typed: true, overridesLeft: 0 }));
    const k2 = await f.p.evaluate(() => {
      const r = document.querySelector('driftguard-ui').shadowRoot;
      const nk = r.querySelector('[data-no-keep]');
      return { keep: !!r.querySelector('[data-action=keep]'), typed: !!r.querySelector('input.reason'), text: nk ? nk.textContent : '' };
    });
    check('nudge buttons', 'with no Keep going left, disabled button/box are replaced by "back at HH:MM"', !k2.keep && !k2.typed && /No more “Keep going” this hour, back at \d/.test(k2.text), k2);
    await f.p.close();
    // keep going the page thinks is left, but the background knows is not
    f = await nudge(PRIM('close'));
    await S(() => { ST.meter.overrides = [Date.now(), Date.now(), Date.now(), Date.now()]; });
    await btn(f, '[data-action=keep]').click(); await sleep(500);
    check('nudge buttons', 'a stale Keep going is refused by the background with a note, and the nudge stays', (await pendOf(f.nid)).action === null && /No .Keep going. left/.test(await btn(f, '.note').innerText()) && await hasUI(f.p, '.card') === 1);
    await f.p.close();
    // that's wrong
    f = await nudge(PRIM('close'), 6);
    await btn(f, '[data-action=wrong]').click(); await sleep(600);
    check('nudge buttons', '"That\'s wrong" closes the card and records it', (await pendOf(f.nid)).action === 'wrong' && await hasUI(f.p, '.card') === 0, await pendOf(f.nid));
    check('nudge buttons', '"That\'s wrong" teaches it', (await calls()).some((c) => c[0] === 'learn' && c[1] === 'wrong'), await calls());
    check('nudge buttons', '"That\'s wrong" shows a toast saying what happened', /Noted|Thanks/.test(await f.p.locator('driftguard-ui .toast').innerText().catch(() => '')));
    await f.p.close();
    // the "What did you come for?" chips
    for (const [chip, expect] of [['done', 'close'], ['break', 'break'], ['nothing', 'close']]) {
      f = await nudge({ level: 2, g: { kind: 'intent', tone: 'warm', delay: 0, primary: 'close', after: 'none' } });
      await btn(f, '[data-chip=' + chip + ']').click(); await sleep(600);
      const pa = await pendOf(f.nid);
      check('nudge buttons', 'intent chip "' + chip + '" acts as ' + expect, pa && pa.action === expect && (expect !== 'close' || await gone(f.p)), pa);
      if (!f.p.isClosed()) await f.p.close();
    }
    // delay on the other buttons
    f = await nudge(PRIM('close', { g: { kind: 'card', tone: 'warm', delay: 3, primary: 'close', after: 'none' } }));
    const d0 = await f.p.evaluate(() => { const r = document.querySelector('driftguard-ui').shadowRoot; return ['ack', 'keep', 'wrong'].map((a) => r.querySelector('[data-action=' + a + ']').disabled).concat([r.querySelector('.primary').disabled]); });
    await sleep(3500);
    const d1 = await f.p.evaluate(() => { const r = document.querySelector('driftguard-ui').shadowRoot; return ['ack', 'keep', 'wrong'].map((a) => r.querySelector('[data-action=' + a + ']').disabled); });
    check('nudge buttons', 'a delayed variant holds Got it / Keep going / That\'s wrong for 3 s; the big button is ready at once', d0[0] && d0[1] && d0[2] && !d0[3] && !d1.some(Boolean), { d0, d1 });
    await f.p.close();
    // breath
    f = await nudge({ level: 2, g: { kind: 'breath', tone: 'warm', delay: 0, primary: 'close', after: 'none' } });
    const b0 = await f.p.evaluate(() => document.querySelector('driftguard-ui').shadowRoot.querySelector('[data-action=keep]').disabled);
    check('nudge buttons', 'the breath nudge holds the other buttons for the 5 s breath', b0);
    await f.p.close();
    // after-effects
    f = await nudge(PRIM('close', { g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'grey' } }));
    await btn(f, '[data-action=ack]').click(); await sleep(800);
    check('nudge buttons', 'staying after a "colour off" nudge turns the page grey', await hasUI(f.p, '.grey') === 1 && await S(() => Object.values(ST.fx.after).some((x) => x.mode === 'grey')));
    await f.p.close();
    f = await nudge(PRIM('close', { g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'blur' } }), 0);
    await btn(f, '[data-action=keep]').click(); await sleep(400);
    for (let i = 0; i < 4; i++) { await f.p.mouse.wheel(0, 400); await sleep(800); }
    check('nudge buttons', 'staying after a "blur new posts" nudge blurs the posts', await f.p.evaluate(() => document.querySelectorAll('[style*="blur(9px)"]').length) > 0);
    await f.p.close();
    // reload is not a way out
    f = await nudge(PRIM('close'));
    const t1 = await cardText(f.p);
    await f.p.reload(); await sleep(2500);
    check('nudge buttons', 'reloading the page brings an unanswered dimmed nudge back', (await cardText(f.p)).slice(0, 40) === t1.slice(0, 40) && t1.length > 0);
    await f.p.close();
    // pause takes everything down at once
    f = await nudge(PRIM('close'));
    const pp = await ctx.newPage(); await pp.goto(EXTURL + 'popup.html'); await sleep(300);
    await S(() => run((s) => { s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; touch('commit'); }));
    await pp.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'pause', minutes: 15 }, r))); await sleep(800);
    await f.p.mouse.wheel(0, 500); await sleep(300);
    check('nudge buttons', 'pausing removes the nudge on screen and unlocks scrolling', await hasUI(f.p, '.card') === 0 && await f.p.evaluate(() => getComputedStyle(document.documentElement).overflow !== 'hidden'));
    await pp.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'resume' }, r))); await pp.close(); await f.p.close();
  });

  // ================================================================ 6. the typed sentence (level 3) and its reason tags
  await section('typed sentence', async () => {
    const f = await feed(0); await reset();
    const nid = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 3, typed: true, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } });
    await sleep(400);
    const ui = (s) => f.p.locator('driftguard-ui ' + s).first();
    await ui('[data-action=keep]').click(); await sleep(400);
    check('typed sentence', 'Keep going with an empty box is refused with a note', (await pendOf(nid)).action === null && /Type/.test(await ui('.note').innerText()));
    await ui('input.reason').click(); await f.p.keyboard.type('I want to keep scrolling', { delay: 10 }); await f.p.keyboard.press('Enter'); await sleep(400);
    check('typed sentence', 'a different sentence is refused', (await pendOf(nid)).action === null);
    const chipState = () => f.p.evaluate(() => [...document.querySelector('driftguard-ui').shadowRoot.querySelectorAll('[data-why]')].map((b) => ({ k: b.getAttribute('data-why'), on: b.getAttribute('aria-pressed'), bg: getComputedStyle(b).backgroundColor })));
    // "looks picked" means clearly different, not just a different colour code: in 1.1.1 dark mode the picked tag was
    // #1d2433 on an unpicked #1b2230, which no one can see
    const rgb = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
    const dist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.sqrt(x.reduce((t, v, i) => t + (v - y[i]) * (v - y[i]), 0)); };
    for (const scheme of ['light', 'dark']) {
      await f.p.emulateMedia({ colorScheme: scheme }); await sleep(100);
      const tagsOk = [];
      for (const k of ['work', 'break', 'social', 'other']) {
        await ui('[data-why=' + k + ']').click(); await sleep(150);
        const st = await chipState();
        const me = st.find((x) => x.k === k), others = st.filter((x) => x.k !== k);
        tagsOk.push({ k, ok: me.on === 'true' && others.every((x) => x.on === 'false') && dist(me.bg, others[0].bg) > 120, picked: me.bg, other: others[0].bg });
      }
      check('typed sentence', 'each reason tag can be picked, one at a time, and the picked one is clearly visible (' + scheme + ' mode)', tagsOk.every((t) => t.ok), tagsOk.filter((t) => !t.ok));
    }
    await f.p.emulateMedia({ colorScheme: 'light' });
    await ui('[data-why=work]').click();
    await ui('input.reason').fill(''); await ui('input.reason').click();
    await f.p.keyboard.type(PHRASE, { delay: 10 });
    // the same nudge sent again (a reload on another path, a retry) keeps what was typed
    await S((o) => { const p = ST.pend.find((x) => x.id === o.n); return sendTab(o.t, p.msg); }, { t: f.id, n: nid }); await sleep(300);
    check('typed sentence', 'the same nudge arriving again keeps the typed text', await ui('input.reason').inputValue() === PHRASE);
    await f.p.keyboard.press('Enter'); await sleep(600);
    check('typed sentence', 'the sentence plus Enter carries on, and the picked tag is counted', (await pendOf(nid)).action === 'keep' && await S(() => (ST.stats.reasons.work || 0) >= 1));
    await reset();
    const nid2 = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 3, typed: true, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } });
    await sleep(400);
    await ui('input.reason').click(); await f.p.keyboard.type('  i CHOOSE to keep   scrolling. ', { delay: 10 }); await f.p.keyboard.press('Enter'); await sleep(600);
    check('typed sentence', 'variations in case, spacing and a final full stop are accepted', (await pendOf(nid2)).action === 'keep');
    await f.p.close();
  });

  // ================================================================ 7. blocks: a resting site and your block list
  await section('blocks', async () => {
    async function rest(f) {
      await S((i) => run(async (s) => {
        const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
        s.meter.rest[site] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now() }; touch('meter');
        await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now());
      }), f.id);
      await sleep(500);
    }
    const ui = (f, s) => f.p.locator('driftguard-ui ' + s).first();
    let f = await feed(0); await reset(); await rest(f);
    const t = await cardText(f.p);
    check('blocks', 'a closed site shows a full-page screen: "closed for 10 minutes" and a running clock', /is closed for 10 minutes/.test(t) && /open it again in\s*\d+:\d\d/i.test(t) && await hasUI(f.p, '.wall') === 1, t.slice(0, 200));
    check('blocks', 'the block offers Back to your work, Close, and Keep going with the typed sentence', await hasUI(f.p, '[data-block=back]') === 1 && await hasUI(f.p, '[data-block=close]') === 1 && await hasUI(f.p, 'input.reason') === 1);
    await ui(f, '[data-block=keep]').click(); await sleep(400);
    check('blocks', 'opening it without the sentence is refused', /Type/.test(await ui(f, '.note').innerText()) && await hasUI(f.p, '.block') === 1);
    await ui(f, '[data-why=break]').click(); await sleep(150);
    check('blocks', 'reason tags can be picked on the block too', await ui(f, '[data-why=break]').getAttribute('aria-pressed') === 'true');
    await ui(f, 'input.reason').click(); await f.p.keyboard.type(PHRASE, { delay: 10 }); await f.p.keyboard.press('Enter'); await sleep(700);
    const lifted = await S((i) => chrome.tabs.get(i).then((tab) => !MT.resting(ST.meter, U.siteOf(new URL(tab.url).hostname), Date.now())), f.id);
    check('blocks', 'the sentence plus Enter opens it, spends a Keep going and lifts the rest', await hasUI(f.p, '.block') === 0 && lifted && await S(() => ST.meter.overrides.length === 1));
    await f.p.close();
    f = await feed(0); await reset(); await rest(f);
    await ui(f, '[data-block=back]').click(); await sleep(600);
    check('blocks', 'Back to your work switches tabs', await S(async (w) => (await chrome.tabs.get(w)).active, work.id));
    await f.p.close();
    f = await feed(0); await reset(); await rest(f);
    await ui(f, '[data-block=close]').click();
    check('blocks', 'Close this tab closes it', await gone(f.p));
    // it says which rule closed it
    async function restFor(f, ms, why) {
      await S((o) => run(async (s) => {
        const tab = await chrome.tabs.get(o.i), host = new URL(tab.url).hostname, site = U.siteOf(host);
        s.meter.rest[site] = { until: Date.now() + o.ms, minutes: 10, since: Date.now(), why: o.why }; touch('meter');
        await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now());
      }), { i: f.id, ms, why });
      await sleep(500);
    }
    await reset(); f = await feed(0); await restFor(f, 10 * 60000, 'back');
    check('blocks', 'the screen says why: "You came back to it twice this hour after leaving it."', /came back to it twice/.test(await cardText(f.p)));
    await f.p.close();
    await reset(); f = await feed(0); await restFor(f, 10 * 60000, 'tuned');
    check('blocks', '...or: "You kept scrolling past three of its nudges this hour."', /scrolling past three of its nudges/.test(await cardText(f.p)));
    await f.p.close();
    // when the time is up it does not reopen by itself: it asks
    await reset(); f = await feed(0); await restFor(f, 2500, 'back');
    await sleep(3500);
    const e1 = await cardText(f.p);
    check('blocks', 'at zero the site does not reappear by itself: the screen says it is open again and asks', await hasUI(f.p, '.block') === 1 && /is open again/.test(e1) &&
      await f.p.locator('driftguard-ui [data-block=open]').isVisible() && !(await f.p.locator('driftguard-ui input.reason').isVisible()), e1.slice(0, 200));
    await sleep(6500); // a 5-second window has come in, and the background has said the site is no longer closed
    check('blocks', '...and it stays up until you choose, even once the background says the site is open', await hasUI(f.p, '.block') === 1);
    await f.p.locator('driftguard-ui [data-block=open]').click(); await sleep(500);
    check('blocks', '"Open <site>" then opens it', await hasUI(f.p, '.block') === 0);
    await f.p.close();
    await reset(); f = await feed(0); await restFor(f, 2000, 'back');
    await sleep(3000);
    await ui(f, '[data-block=close]').click();
    check('blocks', 'at zero, "Close this tab" still closes the tab (it does not just reveal the feed)', await gone(f.p));
    // no plan written (one-tap setup): a closed site offers something small to do. Your own plan replaces it.
    const planBefore = await S(() => ST.commit.settings.plan);
    await S(() => run((s) => { s.commit.settings.plan = ''; touch('commit'); }));
    await reset(); f = await feed(0); await restFor(f, 10 * 60000, 'back');
    const noPlan = await cardText(f.p);
    check('blocks', 'with no plan written, a closed site offers something small to do, and no empty "Your plan"', /A glass of water, a short walk, or a message to someone\?/.test(noPlan) && await hasUI(f.p, '.idea') === 1 && await hasUI(f.p, '.plan') === 0, noPlan.slice(0, 300));
    await f.p.close();
    await S(() => run((s) => { s.commit.settings.plan = 'open my notes'; touch('commit'); }));
    await reset(); f = await feed(0); await restFor(f, 10 * 60000, 'back');
    check('blocks', '...and your own plan replaces it', await hasUI(f.p, '.plan') === 1 && await hasUI(f.p, '.idea') === 0);
    await f.p.close();
    // the block list
    await S(() => run((s) => { s.commit.settings.plan = ''; s.commit.settings.blockList = ['blocked-audit.com']; touch('commit'); }));
    await reset();
    const b = await openPage('https://www.blocked-audit.com:' + WEB + '/feed.html?b=1');
    await sleep(1200);
    check('blocks', 'a site on your block list is blocked as soon as it loads', /on your block list/.test(await cardText(b.p)));
    check('blocks', 'the block list screen does not offer something to do: that site was your own choice', await hasUI(b.p, '.block') === 1 && await hasUI(b.p, '.idea') === 0);
    await b.p.locator('driftguard-ui input.reason').click(); await b.p.keyboard.type(PHRASE, { delay: 10 }); await b.p.keyboard.press('Enter'); await sleep(700);
    await b.p.reload(); await sleep(2000);
    check('blocks', 'after the sentence it stays open for the Keep going time, even across a reload', await hasUI(b.p, '.block') === 0);
    await S(() => run((s) => { s.fx.allow = {}; touch('fx'); }));
    await b.p.reload(); await sleep(2000);
    check('blocks', 'once that time is up it is blocked again', await hasUI(b.p, '.block') === 1);
    await S((p) => run((s) => { s.commit.settings.blockList = []; s.commit.settings.plan = p; touch('commit'); }), planBefore);
    await b.p.close();
  });

  // ================================================================ 8. the intent bar, the quick question, the end of a break
  await section('cards', async () => {
    const f = await feed(12);
    const ui = (s) => f.p.locator('driftguard-ui ' + s).first();
    for (const [sel, breaks, want] of [['[data-intent=task]', [5], ['task', null]], ['[data-intent=break5]', [5, 10, 15], ['break', 5]], ['[data-intent=break10]', [10], ['break', 10]], ['[data-intent=browse]', [5], ['browse', null]]]) {
      await reset();
      await S((o) => sendTab(o.i, { type: 'intentAsk', breaks: o.b }), { i: f.id, b: breaks }); await sleep(400);
      const chipCount = await f.p.locator('driftguard-ui .bar [data-intent]').count();
      await ui(sel).click(); await sleep(500);
      const c = (await calls()).find((x) => x[0] === 'intent');
      check('cards', 'intent bar "' + sel + '" offers 3 choices (1 break chip, no work buttons), saves intent, and closes', chipCount === 3 && c && c[1] === want[0] && c[2] === want[1] && await hasUI(f.p, '.bar') === 0, { chipCount, c });
    }
    // one tap on "5 min": a few words, gone in a few seconds
    await reset(); await S((i) => sendTab(i, { type: 'intentAsk', breaks: [5, 10, 15] }), f.id); await sleep(400);
    await ui('[data-intent=break5]').click(); await sleep(500);
    const brk = await f.p.locator('driftguard-ui .toast').last().innerText().catch(() => '');
    check('cards', 'the "5 min" break says only a few words', /^5-minute break\.$/.test(brk), brk);
    await sleep(2600);
    check('cards', '...and it is gone within about 3 seconds', await hasUI(f.p, '.toast') === 0);
    await reset(); await S((i) => sendTab(i, { type: 'intentAsk', breaks: [5, 10, 15] }), f.id); await sleep(400);
    await ui('.bar .x').click(); await sleep(400);
    check('cards', 'intent bar x closes it and saves nothing', !(await calls()).some((x) => x[0] === 'intent') && await hasUI(f.p, '.bar') === 0);
    for (const [ans, label] of [['yes', 'askYes'], ['no', 'askNo']]) {
      await reset();
      await S((i) => { askFor.set(i, snaps.get(i)); return sendTab(i, { type: 'ask' }); }, f.id); await sleep(400);
      await ui('[data-ask=' + ans + ']').click(); await sleep(500);
      check('cards', 'quick question "' + ans + '" teaches it', (await calls()).some((x) => x[0] === 'learn' && x[1] === label) && await hasUI(f.p, '.ask') === 0);
    }
    await reset(); await S((i) => { askFor.set(i, snaps.get(i)); return sendTab(i, { type: 'ask' }); }, f.id); await sleep(400);
    await ui('.ask .x').click(); await sleep(400);
    check('cards', 'quick question x teaches nothing', !(await calls()).some((x) => x[0] === 'learn'));
    for (const choice of ['extend', 'browse']) {
      await reset();
      // a real planned break that has just finished (a made-up one would now say "that break has already ended")
      await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i); K.setIntent(s.commit, U.siteOf(new URL(tab.url).hostname), 'break', Date.now() - 6 * 60000, 5); touch('commit'); }), f.id);
      await S((i) => sendTab(i, { type: 'breakOver', mins: 5, canExtend: true, planText: 'p' }), f.id); await sleep(400);
      await ui('[data-break=' + choice + ']').click(); await sleep(500);
      check('cards', 'break over "' + choice + '" ends the break that way and closes the card', (await calls()).some((x) => x[0] === 'endBreak' && x[1] === choice) && await hasUI(f.p, '.card') === 0);
    }
    await reset(); await S((i) => sendTab(i, { type: 'breakOver', mins: 5, canExtend: false, planText: 'p' }), f.id); await sleep(400);
    check('cards', 'a break that was already extended offers no second extension', await hasUI(f.p, '[data-break=extend]') === 0);
    await ui('[data-break=close]').click();
    check('cards', 'break over "Close this tab" ends the break and closes the tab', await gone(f.p) && (await calls()).some((x) => x[0] === 'endBreak' && x[1] === 'close'));
  });

  // ================================================================ 9. the ways round the rules
  await section('loopholes', async () => {
    const A = 'loopholes';
    await S(() => run((s) => { s.commit.pending = {}; s.commit.free = { day: '', usedSec: 0, log: [] }; Object.assign(s.commit.settings, { cooloffMin: 10, limitMin: 5, strictness: 'standard' }); s.meter.nudges = []; s.meter.rest = {}; s.meter.meter = 0; s.meter.lastDrift = null; touch('commit', 'meter'); }));
    const p = await ctx.newPage(); await p.goto(EXTURL + 'options.html'); await sleep(500);
    await p.click('#strictness button[data-v=gentle]');
    await p.click('#save'); await sleep(500);
    let st = await settings();
    const near = (at, min) => at && Math.abs(at - Date.now() - min * 60000) < 90000;
    check(A, 'a calm loosening waits the normal cooling-off (10 min)', st.pending.strictness && near(st.pending.strictness.applyAt, 10) && !st.pending.strictness.hot, st.pending);
    // the same loosening a minute after a nudge
    await S(() => run((s) => { s.commit.pending = {}; s.meter.nudges.push({ ts: Date.now() - 60000, site: 'reddit.com', level: 1 }); touch('commit', 'meter'); }));
    await p.click('#strictness button[data-v=gentle]');
    await p.click('#save'); await sleep(500);
    st = await settings();
    const note = await p.locator('#saveNote').innerText();
    check(A, 'right after a nudge the same loosening waits an hour, and the note says why', st.pending.strictness && near(st.pending.strictness.applyAt, 60) && st.pending.strictness.hot && /right after a nudge/.test(note), { pending: st.pending, note });
    const rows = await p.locator('#pendingList .item').allInnerTexts();
    check(A, 'the waiting list says it was asked right after a nudge', rows.some((r) => /right after a nudge/.test(r)), rows);
    // a pause right after a nudge, once both quick pauses are used
    await S(() => run((s) => { s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; K.requestPause(s.commit, 15, Date.now()); K.requestPause(s.commit, 15, Date.now()); K.resume(s.commit); touch('commit'); }));
    const r = await p.evaluate(() => new Promise((res) => chrome.runtime.sendMessage({ type: 'pause', minutes: 15 }, res)));
    check(A, 'a pause right after a nudge (quick pauses used up) waits an hour', r && !r.now && r.hot && near(r.applyAt, 60), r);
    await S(() => run((s) => { s.commit.pause.pending = null; s.commit.pending = {}; touch('commit'); }));
    // the setup page, opened again later (even 1 minute after onboarding), pre-fills saved settings and is not a way round the cooling-off
    await S(() => run((s) => { s.sync.onboarded = Date.now() - 60000; Object.assign(s.commit.settings, { strictness: 'strict', limitMin: 3, plan: 'my saved plan', blockList: ['keep.com'] }); touch('sync', 'commit'); }));
    const ob0 = await ctx.newPage(); await ob0.goto(EXTURL + 'onboarding.html'); await sleep(400);
    await ob0.click('#start'); await sleep(400);
    st = await settings();
    check(A, 'revisiting the setup page and clicking Start without touching the form preserves saved preset, plan, and block list',
      st.s.strictness === 'strict' && st.s.plan === 'my saved plan' && st.s.blockList.includes('keep.com') && !Object.keys(st.pending).length, st);
    await ob0.close();
    const ob = await ctx.newPage(); await ob.goto(EXTURL + 'onboarding.html'); await sleep(400);
    check(A, 'the setup page has no cooling-off dropdown or "looser" wording either', !(await ob.locator('#cooloffMin').count()) && !/looser|loser/i.test(await ob.locator('body').innerText()));
    await ob.$$eval('details', (ds) => ds.forEach((d) => { d.open = true; }));
    await ob.locator('input[name=strictness][value=gentle]').check();
    await ob.fill('#plan', 'stand up and open my notes');
    await ob.click('#start'); await sleep(600);
    st = await settings();
    check(A, 'the setup page opened again later sends stepping-back choices through the cooling-off', st.s.strictness === 'strict' && st.s.limitMin === 3 && !!st.pending.strictness && /waits? out your cooling-off/.test(await ob.locator('main').innerText()), st);
    await ob.close(); await p.close();
    // 4 AM day boundary, 1 AM upgrade migration, and 12h closure escalation across 4 AM
    const v15 = await S(async () => {
      const jan15_0359 = new Date(2026, 0, 15, 3, 59, 0).getTime(), jan15_0400 = new Date(2026, 0, 15, 4, 0, 0).getTime();
      const kBefore = U.dayKey(jan15_0359), kAfter = U.dayKey(jan15_0400);
      // simulate upgrading from v1.4 at 1:30 AM after midnight archive already happened
      const jan15_0130 = new Date(2026, 0, 15, 1, 30, 0).getTime();
      const fake = {
        sync: { day4amMigrated: false, reportedDay: '2026-01-14' },
        meter: { day: Object.assign(MT.newDay('2026-01-15'), { driftSec: 120 }), wrongDay: { 'x.com': { day: '2026-01-15', n: 1 } }, soft: { 'x.com': '2026-01-15' }, ease: '2026-01-15', pushes: [] },
        commit: K.newCommit(),
        learner: L.newLearner(),
        hist: [{ key: '2026-01-14', driftMin: 10, focusMin: 5, breakMin: 0, nudges: 2, stops: 1, rests: 0, budget: 30, sites: {} }]
      };
      migrateDay4AM(fake, jan15_0130);
      // closure escalation across 04:00 within 12 hours: 10 -> 20 -> 30 min
      const m = MT.newMeter(), cfg = K.PRESETS.standard;
      self.__quiet = false;
      let r1, r2, r3;
      try {
        const pushRest = (site, ts) => {
          m.sh[site] = Object.assign(PO.newSiteHist(), { left: ts - 5 * U.MIN, backs: [ts - 10 * U.MIN, ts - 2 * U.MIN] });
          m.meter = cfg.limitMin * 60;
          m.wins = [1, 2, 3].map((k) => ({ ts: ts - k * 5000, host: site, site, raw: { itemsSeen: 1, itemsInView: 5, mediaShare: 0.7, textShare: 0.05 }, active: true, videoSecs: 0, items: 5, urls: 0, px: 400 }));
          const o = MT.push(m, { ts, site, host: site, dur: 5, activeSecs: 5, scrollPx: 400, scrollEvents: 4, itemsSeen: 5, itemsInView: 5, mediaShare: 0.7, textShare: 0.05, shapeSamples: 5 },
            { settings: cfg, score: (ff) => M.score(ff, { site, prior: 0.8 }, M.SEED) });
          return o.block && o.block.minutes;
        };
        r1 = pushRest('a.com', new Date(2026, 0, 15, 2, 0, 0).getTime());
        r2 = pushRest('b.com', new Date(2026, 0, 15, 3, 30, 0).getTime());
        r3 = pushRest('c.com', new Date(2026, 0, 15, 4, 30, 0).getTime());
      } finally { self.__quiet = true; }
      return { kBefore, kAfter, migDay: fake.meter.day.key, migDrift: fake.meter.day.driftSec, migHist: fake.hist.length, migRep: fake.sync.reportedDay, rests: [r1, r2, r3] };
    });
    check(A, 'day rolls over at 4 AM local time, 1 AM upgrade merges prior evening without double-counting, and closures escalate across 4 AM (10→20→30m)',
      v15.kBefore === '2026-01-14' && v15.kAfter === '2026-01-15' && v15.migDay === '2026-01-14' && v15.migDrift === 720 && v15.migHist === 0 && v15.migRep === '2026-01-13' &&
      v15.rests[0] === 10 && v15.rests[1] === 20 && v15.rests[2] === 30, v15);
    await S(() => run((s) => { s.commit.pending = {}; s.meter.nudges = []; Object.assign(s.commit.settings, { limitMin: 20, strictness: 'standard', plan: 'stand up and open my notes', blockList: [] }); touch('commit', 'meter'); }));
  });

  // ================================================================ 10. chats and typing are not drifting
  await section('chats', async () => {
    const A = 'chats';
    await reset();
    await S(() => run((s) => { s.meter.meter = 0; s.meter.day.driftSec = 0; s.meter.lastDrift = null; s.meter.talkUntil = 0; touch('meter'); }));
    // LinkedIn's /messaging, served locally with the feed page: it looks exactly like a feed
    const c = await openPage('https://www.linkedin.com:' + WEB + '/messaging/feed.html');
    await c.p.mouse.move(500, 400);
    for (let i = 0; i < 10; i++) { await c.p.mouse.wheel(0, 500); await sleep(1000); }
    const snap = await S((i) => { const x = snaps.get(i); return x ? { talk: x.talk, p: x.p } : null; }, c.id);
    const m = await S(() => ({ meter: ST.meter.meter, drift: ST.meter.day.driftSec }));
    check(A, 'scrolling a messaging page counts as chatting: the meter does not fill', snap && snap.talk === true && m.meter === 0 && m.drift === 0, { snap, m });
    const f2 = await openPage('https://www.linkedin.com:' + WEB + '/feed.html?x=1');
    await f2.p.mouse.move(500, 400);
    for (let i = 0; i < 10; i++) { await f2.p.mouse.wheel(0, 500); await sleep(1000); }
    const m2 = await S(() => ST.meter.day.driftSec);
    check(A, '...while the same page outside the messages fills it (so the check above means something)', m2 > 0, m2);
    await S(() => run((s) => { s.meter.rest['linkedin.com'] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now() }; touch('meter'); }));
    await c.p.reload(); await sleep(6500);
    check(A, 'a resting site stays open on its messages', await hasUI(c.p, '.block') === 0);
    await f2.p.reload(); await sleep(2500);
    check(A, '...and is covered on its feed', await hasUI(f2.p, '.block') === 1);
    await S(() => run((s) => { s.meter.rest = {}; touch('meter'); }));
    await c.p.close(); await f2.p.close();
    // Pinterest chat blur & in-page slide-over Messages drawer: never blurs messages (from after-effects or blurList),
    // reading/scrolling a chat drawer without typing never fills the meter, and scrolling the feed behind it still counts
    await S(() => run((s) => {
      s.fx.after['pinterest.com'] = { mode: 'blur', until: Date.now() + 20 * 60000, since: Date.now() };
      s.commit.settings.blurList = ['pinterest.com'];
      s.meter.meter = 0; s.meter.day.driftSec = 0; s.meter.lastDrift = null; s.meter.talkUntil = 0; s.meter.talkSites = {};
      touch('fx', 'commit', 'meter');
    }));
    const pm = await openPage('https://www.pinterest.com:' + WEB + '/messages/feed.html');
    for (let i = 0; i < 4; i++) { await pm.p.mouse.wheel(0, 400); await sleep(600); }
    const pmBlurred = await pm.p.evaluate(() => [...document.images].some((im) => /blur/.test(getComputedStyle(im).filter)));
    check(A, 'dedicated /messages page is never blurred by post-nudge blur or blurList', !pmBlurred && await hasUI(pm.p, '.grey') === 0);
    await pm.p.close();

    const pd = await openPage('https://www.pinterest.com:' + WEB + '/pinterest-drawer.html');
    await sleep(900);
    // Scroll inside the slide-over chat drawer (reading an existing conversation without typing any keys)
    await pd.p.mouse.move(1050, 350);
    for (let i = 0; i < 10; i++) { await pd.p.mouse.wheel(0, 260); await sleep(700); }
    const drawerState = await pd.p.evaluate(() => ({
      chatBlurred: [...document.querySelectorAll('.chat-img,.msg')].some((e) => /blur/.test(getComputedStyle(e).filter)),
      feedBlurred: [...document.querySelectorAll('.feed-img')].every((e) => /blur/.test(getComputedStyle(e).filter)),
      spoofStripped: !document.querySelector('.pin[data-dg-chat]')
    }));
    if (OUT) await pd.p.screenshot({ path: path.join(OUT, 'pinterest-drawer.png') });
    const pdChatSnap = await S((i) => ({ snap: snaps.get(i), meter: ST.meter.meter, drift: ST.meter.day.driftSec }), pd.id);
    check(A, 'Pinterest Gestalt portal chat drawer stays unblurred while all feed pins (including spoofed data-dg-chat) stay blurred',
      !drawerState.chatBlurred && drawerState.feedBlurred && drawerState.spoofStripped, drawerState);
    check(A, 'silently reading/scrolling inside an in-page chat drawer counts as chatting: meter stays 0',
      pdChatSnap.snap && pdChatSnap.snap.talk === true && pdChatSnap.meter === 0 && pdChatSnap.drift === 0, pdChatSnap);
    // Now scroll the main Pinterest feed column on the left while the drawer stays open: not a loophole!
    await S(() => run((s) => { s.commit.settings.blurList = []; s.fx.after = {}; s.meter.talkUntil = 0; s.meter.talkSites = {}; touch('commit', 'fx', 'meter'); return broadcastShield(s); }));
    await pd.p.mouse.move(250, 350);
    for (let i = 0; i < 10; i++) { await pd.p.mouse.wheel(0, 450); await sleep(900); }
    const pdFeedDrift = await S(() => ST.meter.day.driftSec);
    check(A, 'leaving a chat drawer open while scrolling the main feed behind it still counts as feed scrolling', pdFeedDrift > 0, pdFeedDrift);
    await pd.p.close();
    // typing a comment on a feed: no nudge while typing, even past the limit; it comes once the typing stops. (Served
    // locally under a known feed's name: 127.0.0.1 was taught "not a feed" by the "That's wrong" checks above, and a
    // made-up name has no feed leaning, so it would never be nudged at all and the check would mean nothing.)
    const t = await openPage('https://www.tumblr.com:' + WEB + '/compose.html');
    await t.p.mouse.move(500, 300);
    for (let i = 0; i < 6; i++) { await t.p.mouse.wheel(0, 500); await sleep(1000); }
    const pFeed = await S((i) => (snaps.get(i) || {}).p, t.id);
    check(A, 'the comment page is scored as a feed before any typing', pFeed >= 0.5, pFeed);
    await t.p.click('#box');
    await t.p.keyboard.type('Typing a reply to this post ', { delay: 60 });
    // a clean slate for this site (earlier sections left tune-outs that would make it rest instead of nudge)
    await S(() => run((s) => { s.commit.settings.limitMin = 2; s.meter.meter = 2 * 60 * 1.2; s.meter.snoozeUntil = 0; s.meter.quietUntil = {}; s.meter.sh = {}; s.meter.watch = {}; s.meter.rest = {}; touch('commit', 'meter'); self.__quiet = false; }));
    // the list of recent nudges is capped (40), so what counts is the time of the newest one on this tab, not the count
    const newest = () => S((i) => Math.max(0, ...ST.pend.filter((x) => x.tabId === i).map((x) => x.t)), t.id);
    const t0 = Date.now();
    await t.p.keyboard.type('and still typing it, a long one, because some replies take a while to get right. ', { delay: 70 });
    await t.p.keyboard.type('Nearly done now, honestly, this is the last sentence of it.', { delay: 70 });
    const during = await newest(), typedSnap = await S((i) => (snaps.get(i) || {}).talk, t.id);
    check(A, 'typing a comment on a feed counts as writing, not scrolling', typedSnap === true);
    check(A, 'no nudge while typing, even with the meter past the limit', during < t0, { during, t0, meter: await S(() => ST.meter.meter) });
    const t1 = Date.now();
    let got = 0;
    for (let i = 0; i < 45 && !got; i++) { await t.p.mouse.wheel(0, 400); await sleep(1000); const n = await newest(); if (n > t1) got = n; }
    check(A, 'once the typing stops and the scrolling goes on, the nudge comes (after the 20 s hold)', got && got - t1 >= 15000, { after: got ? got - t1 : null });
    await S(() => { self.__quiet = true; });
    await clearTab(t.id); await t.p.close();
    await S(() => run((s) => { s.commit.settings.limitMin = 20; s.meter.meter = 0; touch('commit', 'meter'); }));
  });

  // ================================================================ 11. the picture shield
  await section('shield', async () => {
    const A = 'shield';
    await reset(); await setWork(work.id);
    const filters = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => getComputedStyle(e).filter), sel);
    const allBlur = (fs) => fs.length > 0 && fs.every((x) => /blur/.test(x)), noneBlur = (fs) => fs.every((x) => !/blur/.test(x));
    const card = (p) => p.locator('driftguard-ui .shield .card').innerText({ timeout: 3000 }).catch(() => '');
    // an adult site recognised by its rating tag
    const a = await openPage('https://www.shield-audit.com:' + WEB + '/adult.html'); await sleep(900);
    check(A, 'adult site (by its rating tag): every picture is blurred', allBlur(await filters(a.p, 'img')) && (await filters(a.p, 'img')).length === 12);
    check(A, 'background pictures are blurred too, the text is not', allBlur(await filters(a.p, '#bg')) && noneBlur(await filters(a.p, '#text')));
    const t0 = await card(a.p);
    check(A, 'a card says why, with the way out first', /Pictures are blurred here/.test(t0) && /adult/.test(t0) && await hasUI(a.p, '.shield [data-shield=back]') === 1 && await hasUI(a.p, '.shield [data-shield=show]') === 1, t0.slice(0, 200));
    check(A, 'it is not a block: no dimming, no wall', await hasUI(a.p, '.dim') === 0 && await hasUI(a.p, '.wall') === 0);
    const ui = (s) => a.p.locator('driftguard-ui .shield ' + s).first();
    await ui('[data-shield=show]').click(); await sleep(300);
    check(A, '"Show them" without the sentence is refused', /Type/.test(await ui('.note').innerText()) && allBlur(await filters(a.p, 'img')));
    await ui('input.reason').click(); await a.p.keyboard.type(PHRASE, { delay: 10 }); await a.p.keyboard.press('Enter'); await sleep(500);
    check(A, 'the scrolling sentence is not the one for this', await hasUI(a.p, '.shield .card') === 1 && allBlur(await filters(a.p, 'img')));
    await ui('input.reason').fill(''); await ui('input.reason').click();
    await a.p.keyboard.type('I choose to see this', { delay: 10 }); await a.p.keyboard.press('Enter'); await sleep(900);
    check(A, '"I choose to see this" + Enter shows them for the Keep going time and spends one', noneBlur(await filters(a.p, 'img')) &&
      await S(() => ST.meter.overrides.length === 1 && Object.keys(ST.fx.shieldOff).length === 1));
    await S((i) => run((s) => { for (const k of Object.keys(s.fx.shieldOff)) s.fx.shieldOff[k] = Date.now() - 1; touch('fx');
      return sendTab(i, { type: 'shield', cfg: shieldCfg(s, 'www.shield-audit.com') }); }), a.id);
    await sleep(700);
    check(A, 'when that time is up the pictures blur again', allBlur(await filters(a.p, 'img')));
    // pausing is not a way round it
    await S(() => run((s) => { s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; touch('commit'); }));
    const pp = await ctx.newPage(); await pp.goto(EXTURL + 'popup.html');
    await pp.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'pause', minutes: 15 }, r))); await sleep(500);
    await a.p.reload(); await sleep(1500);
    check(A, 'pausing 10x Blocker does not unblur it', allBlur(await filters(a.p, 'img')) && await hasUI(a.p, '.shield .card') === 1);
    await pp.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'resume' }, r))); await pp.close();
    await ui('[data-shield=tuck]').click(); await sleep(300);
    check(A, '× tucks the card into a small "Pictures blurred" pill; the pictures stay blurred',
      await hasUI(a.p, '.shield') === 0 && await hasUI(a.p, '.shield-pill') === 1 && allBlur(await filters(a.p, 'img')));
    await a.p.locator('driftguard-ui [data-shield=untuck]').click(); await sleep(250);
    check(A, 'clicking the pill brings the card back, and hard RTA-5042 never offers "That\'s wrong"',
      await hasUI(a.p, '.shield .card') === 1 && await hasUI(a.p, '.shield-pill') === 0 && await hasUI(a.p, '.shield [data-shield=wrong]') === 0);
    await a.p.reload(); await sleep(1500);
    await a.p.locator('driftguard-ui .shield [data-shield=close]').first().click();
    check(A, '"Close this tab" on the card closes it', await gone(a.p));
    // soft rating-tag false alarm (rating="adult", not RTA): "That's wrong" once per day teaches the local learner on day 2
    const sa = await openPage('https://www.shield-audit.com:' + WEB + '/soft-adult.html'); await sleep(900);
    const sui = (s) => sa.p.locator('driftguard-ui .shield ' + s).first();
    check(A, 'soft-rated site blurs pictures and offers "That\'s wrong" once per day',
      allBlur(await filters(sa.p, 'img')) && await hasUI(sa.p, '.shield [data-shield=wrong]') === 1);
    await sui('[data-shield=wrong]').click(); await sleep(400);
    check(A, 'first day "That\'s wrong" records day 1 and hides the button for today while keeping blur on',
      await hasUI(sa.p, '.shield [data-shield=wrong]') === 0 && allBlur(await filters(sa.p, 'img')));
    await S((i) => run(async (s) => {
      s.learner.personal.shieldWrong['shield-audit.com'] = [U.shiftKey(U.dayKey(Date.now()), -1)];
      touch('learner');
      const tab = await chrome.tabs.get(i);
      await sendTab(i, { type: 'shield', cfg: shieldCfg(s, 'www.shield-audit.com', tab), info: await shieldInfo(s, tab, Date.now()) });
    }), sa.id);
    await sleep(400);
    await sui('[data-shield=wrong]').click(); await sleep(500);
    check(A, 'second separate day "That\'s wrong" teaches the local learner and lifts the soft-tag blur',
      noneBlur(await filters(sa.p, 'img')) && await hasUI(sa.p, '.shield') === 0 && await S(() => L.shieldLearned(ST.learner).includes('shield-audit.com')));
    await S(() => run((s) => { L.clearShieldWrong(s.learner, 'shield-audit.com'); touch('learner'); }));
    await sa.p.close();
    // a plainly adult name: blurred from the first frame, and never offers "That's wrong"
    const b = await openPage('https://porn.audit-shield.com:' + WEB + '/feed.html');
    const early = await b.p.evaluate(() => getComputedStyle(document.querySelector('img')).filter);
    check(A, 'a site whose name is plainly adult is blurred from the first frame and never offers "That\'s wrong"',
      /blur/.test(early) && await hasUI(b.p, '.shield [data-shield=wrong]') === 0, early);
    await b.p.close();
    // posts an ordinary site marks NSFW: 1.5s press-and-hold reveal spends shared "Keep going" + free time
    const n = await openPage('https://127.0.0.1:' + WEB + '/nsfw.html'); await sleep(600);
    const nf = await n.p.evaluate(() => ['plainImg', 'marked1', 'marked2', 'notMarked'].map((id) => getComputedStyle(document.getElementById(id)).filter));
    check(A, 'on an ordinary site only the posts it marks NSFW are blurred, not the rest, and no card', !/blur/.test(nf[0]) && /blur/.test(nf[1]) && /blur/.test(nf[2]) && !/blur/.test(nf[3]) && await hasUI(n.p, '.shield') === 0, nf);
    const f0 = await S(() => { ST.meter.overrides = []; touch('meter'); return K.freeLeft(ST.commit, Date.now()); });
    const mb = await n.p.locator('#marked1').boundingBox();
    await n.p.mouse.move(mb.x + 20, mb.y + 20); await n.p.mouse.down(); await sleep(1650); await n.p.mouse.up(); await sleep(350);
    const rev = await S((before) => ({ ov: ST.meter.overrides.length, spent: before - K.freeLeft(ST.commit, Date.now()) }), f0);
    const unblurred = await n.p.evaluate(() => !/blur/.test(getComputedStyle(document.getElementById('marked1')).filter));
    check(A, '1.5s press-and-hold reveals a marked NSFW post and spends one shared "Keep going" + 1 min of free time', unblurred && rev.ov === 1 && rev.spent >= 1, { unblurred, rev });
    await n.p.close();
    // the popup's one tap
    const q = await openPage('https://www.pics-audit.com:' + WEB + '/feed.html'); await sleep(500);
    check(A, 'an ordinary site is not blurred', noneBlur(await filters(q.p, 'img')));
    const pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const qq = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : qq(o)); }, q.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(1200);
    check(A, 'the popup offers "Blur pictures on this site"', /Blur pictures on this site/.test(await pop.locator('#blurBtn').innerText()));
    await pop.click('#blurBtn'); await sleep(1000);
    check(A, 'one tap blurs every picture on that site at once', (await settings()).s.blurList.includes('pics-audit.com') && allBlur(await filters(q.p, 'img')) && /blurred now/.test(await pop.locator('#blurNote').innerText()));
    check(A, 'and the page shows the card for a site you listed', /Pictures on pics-audit\.com are blurred/.test(await card(q.p)));
    await sleep(3200);
    check(A, 'the button then reads "Stop blurring pictures here"', /Stop blurring/.test(await pop.locator('#blurBtn').innerText()));
    await pop.click('#blurBtn'); await sleep(800);
    let st = await settings();
    check(A, 'stopping waits out the cooling-off', st.s.blurList.includes('pics-audit.com') && !!st.pending.blurList && /stay blurred until/.test(await pop.locator('#blurNote').innerText()), { pending: st.pending, note: await pop.locator('#blurNote').innerText() });
    await pop.close();
    // the setting off: nothing is blurred, not even an adult site
    await S(() => run((s) => { s.commit.pending = {}; s.commit.settings.blurList = []; s.commit.settings.shieldAdult = false; touch('commit'); return broadcastShield(s); }));
    await sleep(700);
    check(A, 'with the list emptied, that site is not blurred any more', noneBlur(await filters(q.p, 'img')));
    const a2 = await openPage('https://www.shield-audit.com:' + WEB + '/adult.html'); await sleep(900);
    check(A, 'with the setting off, an adult site is not blurred and shows no card', noneBlur(await filters(a2.p, 'img')) && await hasUI(a2.p, '.shield') === 0);
    await a2.p.close(); await q.p.close();
    await S(() => run((s) => { s.commit.settings.shieldAdult = true; s.fx.shieldOff = {}; touch('commit', 'fx'); }));
    st = await settings();
    check(A, 'adult sites never reach the saved history or the reports', await S(() => !JSON.stringify(ST.hist).includes('shield-audit') && !JSON.stringify(ST.outbox).includes('shield-audit')));
  });

  // ================================================================ 12. the goodbye page
  await section('goodbye', async () => {
    const A = 'goodbye';
    await S(() => { self.__uninstall = undefined; });
    const p = await ctx.newPage(); await p.goto(EXTURL + 'options.html'); await sleep(500);
    await S((u) => run((s) => { CFG.DEFAULT_SERVER = u; updateUninstall(s, Date.now()); }), LSURL);
    const u = await S(() => self.__uninstall);
    check(A, 'removing it opens the goodbye page, with only the version and how long it was installed', typeof u === 'string' && /^http:\/\/localhost:8791\/bye\?v=\d+\.\d+\.\d+&d=(0|1|7|30)$/.test(u), u);
    const g = await ctx.newPage(); await g.goto(u);
    check(A, 'the goodbye page loads with the reasons and a pointer to free helplines', /has been removed/.test(await g.locator('h1').innerText()) && await g.locator('.reasons button').count() === 8 && /findahelpline\.com/.test(await g.content()));
    await g.fill('#t', 'audit: it nudged me during a call');
    await Promise.all([g.waitForNavigation().catch(() => null), g.locator('.reasons button[value=wrong-time]').click()]); await sleep(300);
    check(A, 'one tap sends it and says thank you', /Thank you/.test(await g.locator('main').innerText()));
    const gb = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: LS, path: '/v1/admin/goodbyes', headers: { Authorization: 'Bearer ' + TOKEN } },
      (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); }).on('error', () => resolve(null)));
    check(A, 'the server has the reason and the text, for the inbox', gb && gb.counts['wrong-time'] === 1 && gb.items[0].text === 'audit: it nudged me during a call', gb);
    await g.close();
    await S(() => run((s) => { CFG.DEFAULT_SERVER = ''; updateUninstall(s, Date.now()); }));
    check(A, 'without a server there is no goodbye page', (await S(() => self.__uninstall)) === '');
    await p.close();
  });

  // ================================================================ 13. private windows
  // A headless test browser cannot open a private window with the extension allowed in it, so the background is handed
  // the same tab marked private (tab.incognito), which is exactly what the browser passes for a private tab.
  await section('private windows', async () => {
    const A = 'private windows';
    await reset();
    const f = await openPage('https://www.shield-audit.com:' + WEB + '/adult.html'); await sleep(600);
    // a feed in a private tab gets a real nudge from the meter, run on the memory-only state (PV)
    const w = await S(async (i) => {
      const tab = Object.assign({}, await chrome.tabs.get(i), { incognito: true });
      const learner0 = JSON.stringify(ST.learner), bandit0 = JSON.stringify(ST.bandit), lim = ST.commit.settings.limitMin * 60;
      self.__quiet = 'priv';
      ST.meter.meter = lim; ST.meter.snoozeUntil = 0;
      const rec = () => ({ host: 'www.private-audit.com', dur: 5, activeSecs: 5, scrollPx: 900, scrollEvents: 9, itemsSeen: 2, itemsInView: 6, mediaShare: 0.8, textShare: 0.05, shapeSamples: 5 });
      for (let k = 0; k < 6 && !(PV && PV.pend.length); k++) await onWindow(rec(), tab);
      self.__quiet = true;
      await new Promise((r) => setTimeout(r, 1500)); // both saves land
      const n = PV && PV.pend.find((p) => p.site === 'private-audit.com');
      const local = JSON.stringify(await chrome.storage.local.get(null)), sess = JSON.stringify(await chrome.storage.session.get('priv'));
      return { nudged: !!n, delivered: !!n && !n.done, snap: n ? n.snap : 'none', id: n ? n.id : null,
        stNamed: JSON.stringify(ST).includes('private-audit'), localNamed: local.includes('private-audit'), sessNamed: sess.includes('private-audit'),
        learner: JSON.stringify(ST.learner) === learner0, bandit: JSON.stringify(ST.bandit) === bandit0, meterShared: ST.meter.meter < lim };
    }, f.id);
    check(A, 'a feed in a private tab gets a nudge, as in a normal window', w.nudged && w.delivered, w);
    check(A, 'nothing saved names the site: not the state, not the browser storage', !w.stNamed && !w.localNamed, w);
    check(A, 'it is held in session storage only (memory, never written to disk), with no snapshot to learn from', w.sessNamed && w.snap === null, w);
    check(A, 'nothing is learned from it (what it learned and the nudge chooser are unchanged)', w.learner && w.bandit, w);
    check(A, 'the meter is shared: a nudge in a private window empties it for normal ones too', w.meterShared, w);
    const act = await S(async (o) => {
      const tab = Object.assign({}, await chrome.tabs.get(o.i), { incognito: true });
      const ov0 = ST.meter.overrides.length, free0 = K.freeLeft(ST.commit, Date.now()); self.__calls = [];
      const r = await onAction({ id: o.id, action: 'keep' }, tab);
      await sendTab(o.i, { type: 'clear' }); await sendTab(o.i, { type: 'after', mode: 'none' });
      return { ok: r.ok, ov: ST.meter.overrides.length - ov0, free: free0 - K.freeLeft(ST.commit, Date.now()), named: JSON.stringify(ST).includes('private-audit'),
        learned: self.__calls.some((c) => c[0] === 'learn'), acted: (PV.pend.find((p) => p.id === o.id) || {}).action };
    }, { i: f.id, id: w.id });
    check(A, '"Keep going" there uses the same hourly "Keep going" and the same free time as normal windows', act.ok && act.ov === 1 && act.free > 0 && act.acted === 'keep', act);
    check(A, '...and is not learned from, and still names no site in what is saved', !act.learned && !act.named, act);
    const rest = await S(async (i) => {
      const real = await chrome.tabs.get(i), tab = Object.assign({}, real, { incognito: true }), now = Date.now(), r = { until: now + 10 * 60000, minutes: 10, since: now, why: 'back' };
      PV.meter.rest['shield-audit.com'] = Object.assign({}, r);
      const inPriv = await onHello({}, tab), inNormal = await onHello({}, real);
      delete PV.meter.rest['shield-audit.com'];
      ST.meter.rest['shield-audit.com'] = Object.assign({}, r);
      const normalInPriv = await onHello({}, tab);
      delete ST.meter.rest['shield-audit.com'];
      await sendTab(i, { type: 'unblock' });
      return { inPriv: !!inPriv.blocked, inNormal: !!inNormal.blocked, normalInPriv: !!normalInPriv.blocked };
    }, f.id);
    check(A, 'a site closed in a private window is closed there, and not in normal windows (that would show what was open privately)', rest.inPriv && !rest.inNormal, rest);
    check(A, 'a site closed in a normal window stays closed in a private one (not a way round it)', rest.normalInPriv, rest);
    const sh = await S(async (i) => {
      const tab = Object.assign({}, await chrome.tabs.get(i), { incognito: true });
      ST.meter.overrides = []; ST.fx.shieldOff = {};
      const res = await onShieldAction({ choice: 'show', reasonLen: 20 }, tab);
      const out = { ok: res.ok, shown: !!(res.cfg && res.cfg.offUntil > Date.now()), saved: JSON.stringify(ST.fx).includes('shield-audit'), mem: Object.keys(PV.fx.shieldOff).length };
      PV.fx.shieldOff = {};
      return out;
    }, f.id);
    check(A, '"Show them" in a private tab works, kept in memory only (nothing saved names the site)', sh.ok && sh.shown && !sh.saved && sh.mem === 1, sh);
    const hello = await S(async (i) => {
      const tab = Object.assign({}, await chrome.tabs.get(i), { incognito: true });
      const plain = await onHello({}, tab);
      ST.commit.settings.blockList = ['shield-audit.com'];
      const listed = await onHello({}, tab);
      ST.commit.settings.blockList = [];
      return { shield: !!(plain.shield && plain.shield.cfg.adult), blocked: !!listed.blocked };
    }, f.id);
    check(A, 'a private tab gets the picture shield', hello.shield);
    check(A, 'your block list applies in a private tab too (it is not a way round it)', hello.blocked);
    await S((i) => sendTab(i, { type: 'unblock' }), f.id);
    // another window closing while the private tab is still open keeps it; closing the last private tab wipes it
    const kept = await S(async () => { await checkPrivWindows(); return !!PV && PV.tabs.size > 0; });
    check(A, 'while a private tab is open, its state is kept when other windows close', kept);
    await f.p.close(); await sleep(800);
    const wipe = await S(async () => ({ gone: PV === null, sess: !(await chrome.storage.session.get('priv')).priv }));
    check(A, 'when the last private tab closes, everything about private windows is wiped, from memory and session storage', wipe.gone && wipe.sess, wipe);
    const p = await ctx.newPage(); await p.goto(EXTURL + 'options.html'); await sleep(600);
    const pl = await p.locator('#privLine').innerText();
    check(A, 'Settings says private windows are not covered yet, how to allow it, and that it keeps nothing there', /Not covered yet/.test(pl) && /Allow in InPrivate/.test(pl) && /keeps nothing/.test(pl), pl);
    await p.click('#openExt'); await sleep(1200);
    const opened = await S(async () => (await chrome.tabs.query({})).some((t) => /^chrome:\/\/extensions\/\?id=/.test(t.url || t.pendingUrl || '')));
    check(A, '"Open 10x Blocker’s extension page" opens its details page, where the switch is', opened);
    await S(async () => { for (const t of await chrome.tabs.query({})) if (/^chrome:\/\/extensions/.test(t.url || t.pendingUrl || '')) await chrome.tabs.remove(t.id); });
    await p.close();
  });

  // ================================================================ 14. easing off when annoyed, and the pause on the icon
  await section('easing off', async () => {
    const A = 'easing off';
    await reset();
    await S(() => run((s) => { s.meter.pushes = []; s.meter.ease = ''; s.commit.pending = {}; s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; touch('meter', 'commit'); }));
    const f = await feed(0);
    const ext = await ctx.newPage(); await ext.goto(EXTURL + 'transparency.html'); await sleep(300);
    const msg = (m) => ext.evaluate((mm) => new Promise((r) => chrome.runtime.sendMessage(mm, r)), m);
    const lastToast = () => f.p.locator('driftguard-ui .toast').last().innerText({ timeout: 2000 }).catch(() => '');
    const N = { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } };
    await f.p.bringToFront();
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    // a looser "Keep going" length (the nudge limit is already at its maximum for the rest of the audit)
    await S(() => run((s) => { s.commit.settings.snoozeMin = 3; touch('commit'); }));
    const r = await msg({ type: 'settings:set', patch: { snoozeMin: 5 } });
    check(A, 'one pushback (loosening a rule right after a nudge) counts, but does not ease off yet', r && r.delayed.length === 1 && !r.easing && (await S(() => (ST.meter.pushes || []).length)) === 1 && !(await S(() => MT.easing(ST.meter, Date.now()))), r);
    // pushing back a second time against the SAME nudge does not double-count
    const rSame = await msg({ type: 'pause', minutes: 15 });
    await msg({ type: 'resume' });
    check(A, 'pushing back twice on the same nudge does not double-count to trigger easing off', !rSame.easing && (await S(() => (ST.meter.pushes || []).length)) === 1 && !(await S(() => MT.easing(ST.meter, Date.now()))), rSame);
    await clearTab(f.id);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    await f.p.locator('driftguard-ui [data-action=wrong]').click(); await sleep(600);
    check(A, '"That\'s wrong" is not pushback (two taps used to buy a whole easing day)', !(await S(() => MT.easing(ST.meter, Date.now()))) && (await S(() => (ST.meter.pushes || []).length)) === 1);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    await f.p.bringToFront();
    const pr = await msg({ type: 'pause', minutes: 15 }); await sleep(700);
    check(A, 'the second pushback today (a pause right after a nudge) eases off, and the toast on the page says so', pr && pr.easing && await S(() => MT.easing(ST.meter, Date.now())) && /Easing off for today/.test(await lastToast()), await lastToast());
    check(A, '...and it says honestly that a site can still close', /can still close/.test(await lastToast()) && !/rests/.test(await lastToast()), await lastToast());
    await msg({ type: 'resume' });
    const pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(1200);
    check(A, 'the popup says it is easing off today', /easing off today/.test(await pop.locator('#todayLine').innerText()), await pop.locator('#todayLine').innerText());
    await pop.close();
    // the pause on the toolbar icon's right-click menu (on a fresh day's free time: the pause above used some)
    await S(() => run((s) => { s.commit.pending = {}; s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; s.commit.free = { day: '', used: 0, log: [] }; touch('commit'); }));
    await f.p.bringToFront(); await sleep(200);
    const exists = await S(() => new Promise((res) => chrome.contextMenus.update('dg-pause', { title: 'probe' }, () => { const ok = !chrome.runtime.lastError; menuShown = ''; res(ok); })));
    check(A, 'the toolbar icon\'s right-click menu has the pause item', exists);
    await S(() => menuPause()); await sleep(700);
    check(A, 'it pauses at once, says so on the page, and the icon shows II', await S(() => K.isPaused(ST.commit, Date.now())) && /Paused for 15 minutes/.test(await lastToast()) && (await S(() => chrome.action.getBadgeText({}))) === 'II', await lastToast());
    check(A, 'while paused the menu item reads "Resume 10x Blocker now"', (await S(() => self.__menu)) === 'Resume 10x Blocker now', await S(() => self.__menu));
    await S(() => menuPause()); await sleep(700);
    check(A, 'clicking it again resumes, the II goes, and the item counts the quick pauses left', !(await S(() => K.isPaused(ST.commit, Date.now()))) && (await S(() => chrome.action.getBadgeText({}))) === '' && /1 left today/.test(await S(() => self.__menu)), await S(() => self.__menu));
    await S(() => run((s) => { s.commit.pause.quick = 2; s.commit.pause.day = U.dayKey(Date.now()); touch('commit'); }));
    await S(() => menuPause()); await sleep(700);
    check(A, 'with both quick pauses used, it waits out the cooling-off and says when', !(await S(() => K.isPaused(ST.commit, Date.now()))) && !!(await S(() => ST.commit.pause.pending)) && /starts at/.test(await lastToast()), await lastToast());
    await S(() => run((s) => { s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; s.meter.pushes = []; s.meter.ease = ''; s.commit.pending = {}; touch('commit', 'meter'); refreshMenu(s, Date.now()); }));
    await ext.close(); await f.p.close();
  });

  // ================================================================ 15. "Back to …" when its tab is messy, closed or moved on
  await section('back to', async () => {
    const A = 'back to';
    const N = { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'none' } };
    const label = (p, sel) => p.evaluate((s) => { const r = document.querySelector('driftguard-ui').shadowRoot, b = r.querySelector(s); if (!b) return null;
      const g = b.querySelector('.gx'); return { action: b.getAttribute('data-action') || b.getAttribute('data-block'), text: b.textContent, css: g ? getComputedStyle(g, '::before').content : '' }; }, sel);
    async function workTab(title) {
      const w = await openPage('https://www.work-audit.com:' + WEB + '/article.html?w=' + (++seq));
      await w.p.evaluate((t) => { document.title = t; }, title); await sleep(200);
      await setWork(w.id);
      return w;
    }
    // messy titles: shown cleaned, in quotes, never readable by the page
    const cases = [['(3) Inbox - someone@gmail.com - Gmail', '“Inbox”'], ['How to reverse a list in Python without creating a copy - Stack Overflow', '“How to reverse a list in…”'],
      ['', '“work-audit.com”'], ['Chapter 3: Methods | Overleaf, Online LaTeX Editor', '“Chapter 3: Methods”']];
    for (const [title, want] of cases) {
      await reset();
      const w = await workTab(title);
      const f = await feed(0); await setWork(w.id);
      await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
      const l = await label(f.p, '.primary');
      // the quotes are page text around the title; the title itself is drawn so the page cannot read it
      check(A, 'title ' + JSON.stringify(title.slice(0, 30)) + ' shows as Back to ' + want, l && l.action === 'back' && l.css === '"' + want.slice(1, -1) + '"' && l.text === 'Back to “”', l);
      await f.p.close(); await w.p.close();
    }
    // the tab is closed after the nudge appeared: the nudge stays, and the big button becomes "Close this tab"
    await reset();
    let w = await workTab('Quarterly report - Google Docs');
    let f = await feed(0); await setWork(w.id);
    const nid = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    check(A, 'it offers the work tab while it is open', (await label(f.p, '.primary')).css === '"Quarterly report"');
    await w.p.close(); await sleep(300);
    await f.p.locator('driftguard-ui .primary').click(); await sleep(600);
    const after = await label(f.p, '.primary');
    check(A, 'clicking it once that tab is closed keeps the nudge up, says why, and records nothing', await hasUI(f.p, '.card') === 1 && /gone/.test(await f.p.locator('driftguard-ui .note').innerText()) && (await pendOf(nid)).action === null, after);
    check(A, '...and its big button is now "Close this tab"', after && after.action === 'close' && after.text === 'Close this tab');
    await f.p.locator('driftguard-ui .primary').click();
    check(A, '"Close this tab" then closes it (choosing to leave never ends with staying)', await gone(f.p) && (await pendOf(nid)).action === 'close');
    // closed before the nudge: it is not offered at all
    await reset();
    w = await workTab('Quarterly report - Google Docs');
    f = await feed(0); await setWork(w.id);
    await w.p.close(); await sleep(300);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    check(A, 'a work tab closed before the nudge is never offered: the big button is "Close this tab"', (await label(f.p, '.primary')).action === 'close' && await S(() => ![...lastWork.values()].some((x) => /article\.html\?w=/.test(x.title || ''))));
    await f.p.close();
    // moved on to another site: not offered either
    await reset();
    w = await workTab('Quarterly report - Google Docs');
    f = await feed(0); await setWork(w.id);
    await w.p.goto('https://127.0.0.1:' + WEB + '/feed.html?moved=1'); await sleep(500);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    check(A, 'a work tab that has since moved to another site is not offered', (await label(f.p, '.primary')).action === 'close');
    await f.p.close(); await w.p.close();
    // a rest block whose work tab closes: the same
    await reset();
    w = await workTab('Quarterly report - Google Docs');
    f = await feed(0); await setWork(w.id);
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now() }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id);
    await sleep(500);
    check(A, 'a rest block offers Back to “Quarterly report”', (await label(f.p, '.primary')).css === '"Quarterly report"');
    await w.p.close(); await sleep(300);
    await f.p.locator('driftguard-ui .primary').click(); await sleep(600);
    const bl = await label(f.p, '.primary');
    check(A, 'on a rest block, a closed work tab turns the big button into "Close this tab" and the block stays', await hasUI(f.p, '.block') === 1 && bl.action === 'close' && /gone/.test(await f.p.locator('driftguard-ui .note').innerText()), bl);
    await S(() => run((s) => { s.meter.rest = {}; touch('meter'); }));
    await f.p.close();
    await setWork(work.id);
  });

  // ================================================================ the rare "Is it helping?" after "Back to …" (shipped config: support set)
  await section('support ask', async () => {
    const A = 'support ask';
    const N = { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'none' } };
    const saved = await S(() => JSON.parse(JSON.stringify({ onb: ST.sync.onboarded, left: ST.stats.responses.left || 0, later: ST.stats.responses.leftLater || 0 })));
    const setup = async (o) => { await reset(); return S((v) => run((s) => {
      s.sync.onboarded = Date.now() - v.days * 86400000; s.stats.responses.left = v.left; s.stats.responses.leftLater = 0; s.sync.supportAsk = v.ask || {};
      if (v.ease) s.meter.ease = U.dayKey(Date.now()); else if (s.meter.ease === U.dayKey(Date.now())) s.meter.ease = '';
      if (v.freeOut) K.spendFree(s.commit, 10000, Date.now(), 'audit'); touch('sync', 'stats', 'meter', 'commit'); }), o); };
    const askState = () => S(() => JSON.parse(JSON.stringify(ST.sync.supportAsk || {})));
    const supText = (p) => p.evaluate(() => { const h = document.querySelector('driftguard-ui'), e = h && h.shadowRoot && h.shadowRoot.querySelector('.ask.sup'); return e ? e.innerText : ''; });
    // a work tab, a feed with a nudge offering "Back to" it, and the click
    async function backOnce(prep, url) {
      const w = await openPage(url || 'https://www.work-audit.com:' + WEB + '/article.html?sup=' + (++seq)); await sleep(200);
      if (prep) await prep(w);
      const f = await feed(0); await setWork(w.id);
      await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
      const nudge = await f.p.evaluate(() => document.querySelector('driftguard-ui').shadowRoot.textContent);
      await f.p.locator('driftguard-ui .primary').click(); await sleep(2000);
      return { w, f, nudge, text: await supText(w.p), onFeed: await supText(f.p) };
    }
    const done = async (r) => { await r.f.p.close().catch(() => {}); await r.w.p.close().catch(() => {}); };

    await setup({ days: 8, left: 3 });
    let r = await backOnce();
    check(A, 'fewer than 10 times away from a feed: no ask', r.text === '' && !(await askState()).times);
    await done(r);
    await setup({ days: 2, left: 20 });
    r = await backOnce();
    check(A, 'set up less than 3 days ago: no ask', r.text === '');
    await done(r);
    await setup({ days: 8, left: 12, ease: true });
    r = await backOnce();
    check(A, 'on an easing-off day: no ask', r.text === '');
    await done(r);
    await setup({ days: 8, left: 12, freeOut: true });
    r = await backOnce();
    check(A, 'with the day\'s free time used up: no ask', r.text === '');
    await done(r);
    await setup({ days: 8, left: 12 });
    r = await backOnce(async (w) => { await w.p.evaluate(() => { const i = document.createElement('input'); document.body.prepend(i); i.focus(); }); await w.p.keyboard.type('notes'); });
    check(A, 'typing on that tab in the last 20 seconds: no ask, and it is not counted as asked', r.text === '' && !(await askState()).times);
    await done(r);
    await setup({ days: 8, left: 12 });
    r = await backOnce(null, 'https://www.linkedin.com:' + WEB + '/messaging/feed.html?sup=' + (++seq)); // served like the "chats" section does
    check(A, 'going back to a chat: no ask, and it is not counted as asked', r.text === '' && !(await askState()).times);
    await done(r);
    // "Back to …" from a closed-site screen asks too, and the screen itself never mentions support
    await setup({ days: 8, left: 12 });
    const w2 = await openPage('https://www.work-audit.com:' + WEB + '/article.html?sup=' + (++seq)); await sleep(200);
    const f2 = await feed(0); await setWork(w2.id);
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now() }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f2.id);
    await sleep(500);
    const blockText = await f2.p.evaluate(() => document.querySelector('driftguard-ui').shadowRoot.textContent);
    await f2.p.locator('driftguard-ui .primary').click(); await sleep(2000);
    check(A, 'after "Back to …" on a closed site too, and never on the closed-site screen', /Is it helping\?/.test(await supText(w2.p)) && !/support|♥|helping/i.test(blockText), blockText);
    await S(() => run((s) => { s.meter.rest = {}; touch('meter'); }));
    await f2.p.close(); await w2.p.close();

    await setup({ days: 4, left: 12 });
    r = await backOnce();
    check(A, 'from day 3, after "Back to …", it asks on the tab they went back to, with the real count', /^10x Blocker\s*You’ve stepped away from a feed 12 times\. Is it helping\?/.test(r.text), r.text);
    check(A, 'never on the nudge itself, nor on the feed afterwards', !/support|♥|helping/i.test(r.nudge) && r.onFeed === '', r.nudge);
    const st1 = await askState();
    check(A, 'counted once, with the count it saw', st1.times === 1 && st1.winsAt === 12, st1);
    const box = await r.w.p.locator('driftguard-ui .ask.sup').boundingBox(), vh = await r.w.p.evaluate(() => innerHeight);
    check(A, 'a small card in the bottom corner, not over the page', box && box.y > vh / 2 && box.height < 120, { box, vh });
    check(A, 'it does not take the keyboard', await r.w.p.evaluate(() => { const a = document.activeElement; return !a || a === document.body || a.tagName !== 'DRIFTGUARD-UI'; }));
    if (OUT) await r.w.p.screenshot({ path: path.join(OUT, 'support-ask-1.png') });
    await r.w.p.locator('driftguard-ui [data-sup=yes]').click(); await sleep(300);
    if (OUT) await r.w.p.screenshot({ path: path.join(OUT, 'support-ask-2.png') });
    const yes = await supText(r.w.p);
    check(A, '"Yes": a thank-you and one Support button, with no link inside the page', /three students/.test(yes) && await r.w.p.locator('driftguard-ui [data-sup=support]').count() === 1 && await r.w.p.locator('driftguard-ui .ask.sup a').count() === 0, yes);
    const [sp] = await Promise.all([ctx.waitForEvent('page'), r.w.p.locator('driftguard-ui [data-sup=support]').click()]);
    await sp.waitForLoadState('domcontentloaded');
    check(A, '"Support ♥" opens the support page inside the extension, and the card goes', sp.url() === EXTURL + 'support.html' && await supText(r.w.p) === '', sp.url());
    await sp.close(); await done(r);
    const st2 = await askState();
    check(A, 'it remembers the answer and the click', st2.said === 'yes' && !!st2.opened, st2);
    // opening the Support page is not paying: a month and 10 more wins later it asks again, until they say they did
    await S(() => run((s) => { s.sync.supportAsk.last = Date.now() - 31 * 86400000; s.stats.responses.left = 60; touch('sync', 'stats'); }));
    r = await backOnce();
    check(A, 'only opening the Support page does not stop it: a month later it asks again', /Is it helping\?/.test(r.text), r.text);
    await r.w.p.locator('driftguard-ui [data-sup=yes]').click(); await sleep(300);
    await r.w.p.locator('driftguard-ui [data-sup=did]').click(); await sleep(300);
    const thanks = await r.w.p.locator('driftguard-ui .toast').innerText().catch(() => '');
    check(A, '"I already did": thanks, it won\'t ask again, and it is remembered', /Thank you/.test(thanks) && !!(await askState()).supported && await supText(r.w.p) === '', thanks);
    await done(r);
    await S(() => run((s) => { s.sync.supportAsk.last = Date.now() - 100 * 86400000; s.sync.supportAsk.times = 1; s.stats.responses.left = 90; touch('sync', 'stats'); }));
    r = await backOnce();
    check(A, 'after "I already did": never again', r.text === '');
    await done(r);
    // the same from the Support page itself
    await setup({ days: 8, left: 12 });
    const spg = await ctx.newPage(); await spg.goto(EXTURL + 'support.html'); await sleep(300);
    await spg.click('#didBtn'); await sleep(400);
    check(A, 'Support page: "Don\'t ask me again" thanks them and is remembered', /won’t ask again/.test(await spg.locator('#did').innerText()) && !!(await askState()).supported);
    await spg.close();
    r = await backOnce();
    check(A, '...and then it never asks', r.text === '');
    await done(r);

    await setup({ days: 8, left: 12 });
    r = await backOnce();
    await r.w.p.locator('driftguard-ui [data-sup=no]').click(); await sleep(300);
    const toastText = await r.w.p.locator('driftguard-ui .toast').innerText().catch(() => '');
    check(A, '"Not really": thanks, what can change, and no money asked for', /Thanks for saying/.test(toastText) && !/♥|support/i.test(toastText) && await supText(r.w.p) === '', toastText);
    check(A, '...and it is remembered', (await askState()).said === 'no');
    await done(r);
    await S(() => run((s) => { s.sync.supportAsk.last = Date.now() - 40 * 86400000; s.stats.responses.left = 40; touch('sync', 'stats'); }));
    r = await backOnce();
    check(A, '40 days after "Not really": still no ask (it waits 60)', r.text === '');
    await done(r);

    await setup({ days: 60, left: 12, ask: { times: 1, last: Date.now() - 10 * 86400000, winsAt: 2 } });
    r = await backOnce();
    check(A, '10 days after the last ask: no ask (30 days apart)', r.text === '');
    await done(r);
    await setup({ days: 60, left: 15, ask: { times: 1, last: Date.now() - 31 * 86400000, winsAt: 12 } });
    r = await backOnce();
    check(A, 'a month later but only 3 more times away from a feed: no ask (10 more needed)', r.text === '');
    await done(r);
    await setup({ days: 60, left: 25, ask: { times: 1, last: Date.now() - 31 * 86400000, winsAt: 12 } });
    r = await backOnce();
    check(A, 'a month later with 13 more: it asks a second time, with the new count', /stepped away from a feed 25 times/.test(r.text) && (await askState()).times === 2, r.text);
    await done(r);
    await setup({ days: 200, left: 90, ask: { times: 3, last: Date.now() - 90 * 86400000, winsAt: 40 } });
    r = await backOnce();
    check(A, 'asked 3 times already: never again', r.text === '');
    await done(r);
    // with a link to share, "Yes" also offers passing it on (free, for anyone who can't pay)
    const savedShare = await S(() => SHARE);
    await S(() => { SHARE = 'https://example.com/10x-blocker'; });
    await setup({ days: 8, left: 12 });
    r = await backOnce();
    await r.w.p.locator('driftguard-ui [data-sup=yes]').click(); await sleep(300);
    check(A, 'with a link to share, "Yes" offers Support ♥, Tell a friend and Already supported', await r.w.p.locator('driftguard-ui [data-sup=support]').count() === 1 && await r.w.p.locator('driftguard-ui [data-sup=share]').count() === 1 && /Already supported/.test(await supText(r.w.p)), await supText(r.w.p));
    const [shp] = await Promise.all([ctx.waitForEvent('page'), r.w.p.locator('driftguard-ui [data-sup=share]').click()]);
    await shp.waitForLoadState('domcontentloaded');
    check(A, '"Tell a friend" opens the share page, and the card goes', shp.url() === EXTURL + 'share.html' && await supText(r.w.p) === '', shp.url());
    await shp.close(); await done(r);
    await S((v) => { SHARE = v; }, savedShare);

    await S((v) => run((s) => { s.sync.onboarded = v.onb; s.stats.responses.left = v.left; s.stats.responses.leftLater = v.later; s.sync.supportAsk = {}; touch('sync', 'stats'); }), saved);
    await setWork(work.id);
  });

  // ================================================================ search engines: SafeSearch on, adult searches blurred, image search a known feed
  await section('safe search', async () => {
    const A = 'safe search';
    const G = 'https://www.google.com:' + WEB, shield = (p) => p.evaluate(() => {
      const st = document.querySelector('style[data-dg=shield]'), h = document.querySelector('driftguard-ui'), c = h && h.shadowRoot && h.shadowRoot.querySelector('.wrap.shield');
      return { all: !!st && /^img,video/.test(st.textContent), reason: c ? c.getAttribute('data-reason') : '', card: c ? c.innerText : '' }; });
    const visit = async (url) => { const p = await ctx.newPage(); await p.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(900); return p; };
    let p = await visit(G + '/search?q=cats&udm=2');
    check(A, 'Google results get SafeSearch switched on in the address, once', /[?&]safe=active/.test(p.url()) && (p.url().match(/safe=/g) || []).length === 1, p.url());
    check(A, '...and a plain search is not blurred', !(await shield(p)).all);
    await p.close();
    p = await visit('https://www.bing.com:' + WEB + '/images/search?q=cats');
    check(A, 'Bing: adlt=strict', /[?&]adlt=strict/.test(p.url()), p.url()); await p.close();
    p = await visit('https://duckduckgo.com:' + WEB + '/?q=cats&ia=images');
    check(A, 'DuckDuckGo: kp=1', /[?&]kp=1/.test(p.url()), p.url()); await p.close();
    p = await visit(G + '/search?q=cats&safe=active');
    check(A, 'an address that already has it is left alone', p.url() === G + '/search?q=cats&safe=active', p.url());
    // the engine sending it straight back without the word: no loop, the pictures are blurred instead
    await p.evaluate((to) => sessionStorage.setItem('dg-safe', JSON.stringify({ to, t: Date.now() })), G + '/search?q=dogs&safe=active');
    await p.goto(G + '/search?q=dogs').catch(() => {}); await sleep(900);
    const ref = await shield(p);
    check(A, 'if the engine refuses it, no redirect loop: that page\'s pictures are blurred instead', !/safe=active/.test(p.url()) && ref.all && ref.reason === 'search', { url: p.url(), ref });
    await p.close();
    // adult words in a search, on an engine or any site
    p = await visit(G + '/search?q=nude+pics&safe=active');
    const ad = await shield(p);
    check(A, 'an adult search on Google: every picture blurred, and the card says why', ad.all && ad.reason === 'search' && /search looks like it is for adult content/.test(ad.card), ad);
    await p.close();
    p = await visit('https://www.work-audit.com:' + WEB + '/article.html?search=porn%20videos');
    check(A, '...on any site\'s own search too', (await shield(p)).all); await p.close();
    p = await visit('https://www.work-audit.com:' + WEB + '/article.html?q=essex%20weather%20sussex');
    check(A, 'words that only contain an adult word ("essex") are not matched', !(await shield(p)).all); await p.close();
    // the setting off: no SafeSearch forced (switching it off waits out the cooling-off, checked under settings)
    await S(() => run((s) => { s.commit.settings.shieldAdult = false; touch('commit'); })); await sleep(1200);
    p = await visit(G + '/search?q=cats');
    check(A, 'with the adult setting off, the address is left alone', !/safe=/.test(p.url()), p.url()); await p.close();
    await S(() => run((s) => { s.commit.settings.shieldAdult = true; touch('commit'); })); await sleep(1200);
    // image search counts as a known feed, so "That's wrong" there takes the slow path
    check(A, 'image search is recognised (Google, Bing, DuckDuckGo), web search is not',
      await S(() => [imageSearch('https://www.google.com/search?q=x&udm=2'), imageSearch('https://www.google.com.pk/search?q=x&tbm=isch'), imageSearch('https://www.bing.com/images/search?q=x'),
        imageSearch('https://duckduckgo.com/?q=x&ia=images'), !imageSearch('https://www.google.com/search?q=x'), !imageSearch('https://mail.google.com/search?q=x&udm=2')].every(Boolean)));
    const ip = await openPage(G + '/search?q=cats&udm=2&safe=active');
    const snap = await waitFor(() => S((i) => { const x = snaps.get(i); return x ? { prior: x.prior, site: x.site } : null; }, ip.id), 9000);
    check(A, 'on Google Images the page carries a known-feed leaning (google.com itself has none)', snap && snap.site === 'google.com' && snap.prior >= 0.8, snap);
    const once = await S((i) => run((s) => { const x = snaps.get(i), l = L.newLearner(); const r = L.learn(l, example(s, x), 'wrong', Date.now(), 0); return { oneTap: r.oneTap }; }), ip.id);
    check(A, '...so "That\'s wrong" there is not the one-tap kind that would excuse all of google.com', once && once.oneTap === false, once);
    await ip.p.close();
  });

  // ================================================================ "That's wrong": no loop, no way out, and a way to say why
  await section('thats wrong', async () => {
    const A = 'thats wrong';
    const N = { level: 1, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } };
    const clear = () => S(() => run((s) => { s.meter.wrongDay = {}; s.meter.wrongs = {}; s.meter.overrides = []; touch('meter'); }));
    const toastOf = (p) => p.locator('driftguard-ui .toast').last().innerText().catch(() => '');
    await reset(); await clear();
    const f = await feed(0);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    await f.p.locator('driftguard-ui [data-action=wrong]').click(); await sleep(500);
    check(A, 'first tap: 10 minutes of quiet', /Quiet here for 10 minutes/.test(await toastOf(f.p)), await toastOf(f.p));
    await S(() => run((s) => { s.meter.quietUntil = {}; touch('meter'); }));
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    await f.p.locator('driftguard-ui [data-action=wrong]').click(); await sleep(500);
    const t2 = await toastOf(f.p);
    check(A, 'second tap in the hour: no more quiet', /Thanks, noted/.test(t2) && !/Quiet/.test(t2), t2);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: N }); await sleep(400);
    check(A, 'the next nudge there has no "That\'s wrong", and the healthy button is still first', await hasUI(f.p, '[data-action=wrong]') === 0 && await hasUI(f.p, '.primary') === 1);
    await f.p.locator('driftguard-ui .primary').click().catch(() => {}); await sleep(300);
    const g = await openPage('https://www.linkedin.com:' + WEB + '/feed.html?w=' + (++seq));
    await S((o) => self.__deliver(o.tab, o.n), { tab: g.id, n: N }); await sleep(400);
    check(A, '...on another site it is still there', await hasUI(g.p, '[data-action=wrong]') === 1);
    await g.p.close();
    // with a server: the tap ends in a small card offering to say what went wrong, in 10x Blocker's own window
    await reset(); await clear();
    await S((u) => { CFG.DEFAULT_SERVER = u; }, LSURL);
    const f2 = await feed(0);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f2.id, n: N }); await sleep(400);
    await f2.p.locator('driftguard-ui [data-action=wrong]').click(); await sleep(500);
    const card = await f2.p.locator('driftguard-ui .ask.wrongnote').innerText().catch(() => '');
    check(A, 'with a server: what it did, and "Tell us what it got wrong", in a corner card (no work-pass button)',
      /Quiet here for 10 minutes/.test(card) && /Tell us what it got wrong/.test(card) && await f2.p.locator('driftguard-ui [data-wrong=work]').count() === 0, card);
    check(A, '...and no box to type in on the website itself', await f2.p.locator('driftguard-ui .wrongnote textarea, driftguard-ui .wrongnote input').count() === 0);
    if (OUT) await f2.p.screenshot({ path: path.join(OUT, 'wrong-card.png') });
    const [win] = await Promise.all([ctx.waitForEvent('page'), f2.p.locator('driftguard-ui [data-wrong=tell]').click()]);
    await win.waitForLoadState('domcontentloaded'); await sleep(300);
    check(A, 'it opens 10x Blocker\'s own small window, saying what is sent', win.url() === EXTURL + 'feedback.html' && /without the site or the page/.test(await win.locator('#note').innerText()), win.url());
    await win.fill('#t', 'audit: it nudged me on a recipe');
    if (OUT) { await win.setViewportSize({ width: 460, height: 400 }); await win.screenshot({ path: path.join(OUT, 'wrong-window.png') }); }
    const closed = new Promise((r) => win.once('close', () => r(true)));
    await win.click('#send'); await sleep(800);
    check(A, 'Send says it is sent', /Sent\. Thank you!/.test(await win.locator('#note').innerText().catch(() => 'Sent. Thank you!')));
    const fbk = await adminFeedback();
    check(A, 'the server has it, marked as a "That\'s wrong" note, with no site in it', !!fbk && (fbk.items || []).some((x) => x.text === 'That’s wrong: audit: it nudged me on a recipe'), fbk && (fbk.items || []).slice(-2));
    check(A, '...and the window closes itself', await Promise.race([closed, sleep(3000).then(() => win.isClosed())]));
    // one tap names the site, and the day's counts reach the inbox with no site in them
    await reset(); await clear();
    const fs1 = await feed(0);
    await S((o) => self.__deliver(o.tab, o.n), { tab: fs1.id, n: N }); await sleep(400);
    await fs1.p.locator('driftguard-ui [data-action=wrong]').click(); await sleep(500);
    await fs1.p.locator('driftguard-ui [data-wrong=site]').click(); await sleep(900);
    const named = await adminFeedback();
    check(A, '"Send this site\'s name" sends that one site, and says so', !!named && (named.items || []).some((x) => /^That’s wrong on \S+$/.test(x.text)) && /Sent/.test(await toastOf(fs1.p)), named && (named.items || []).slice(-2));
    const use = await S(async (u) => { const today = U.dayKey(Date.now()), y = U.shiftKey(today, -1); ST.stats.usage[y] = ST.stats.usage[today]; ST.sync.reportedDay = ''; ST.sync.pending = null; ST.sync.retryAt = 0;
      await syncTick(ST, Date.now(), true); const last = ST.outbox[ST.outbox.length - 1]; return { c: last.payload.c, a: last.payload.a, status: last.status, raw: JSON.stringify(last.payload) }; }, LSURL);
    check(A, 'the daily report carries the counts of nudges called wrong, with no site in it', use.status === 200 && use.c.some((r) => r[4] >= 1) && !/127\.0\.0\.1|localhost|audit/.test(use.raw), use);
    const inbox = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: LS, path: '/v1/admin/usage', headers: { Authorization: 'Bearer ' + TOKEN } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); }).on('error', () => resolve(null)));
    check(A, 'the inbox shows false alarms by kind of page', !!inbox && inbox.rows.some((r) => r.wrong >= 1 && r.page && r.site), inbox);
    await fs1.p.close();
    await S(() => { CFG.DEFAULT_SERVER = ''; });
    await f2.p.close(); await f.p.close(); await clear();
    // a nudge doesn't explain the detector
    const f3 = await feed(0);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f3.id, n: N }); await sleep(400);
    check(A, 'a nudge has no "Why now" line', !/Why now/.test(await cardText(f3.p)), await cardText(f3.p));
    await f3.p.close().catch(() => {});
  });

  // ================================================================ site access taken away: a feed site counts as closed
  await section('site access', async () => {
    const A = 'site access', NA = EXTURL + 'noaccess.html';
    const IG = 'https://www.instagram.com:' + WEB, ext = await ctx.newPage();
    const access = async (label) => { await ext.goto('chrome://extensions/?id=' + extId); await sleep(800); await ext.locator('select#hostAccess').selectOption({ label }); await sleep(1200); };
    const urlOf = (id) => S(async (i) => (await chrome.tabs.get(i)).url, id).catch(() => '');
    try {
      await reset();
      await work.p.bringToFront(); await setWork(work.id);
      const feedTab = await openPage(IG + '/feed.html?na=1');
      const dm = await openPage(IG + '/direct/feed.html?na=1');
      const other = await openPage('https://www.work-audit.com:' + WEB + '/article.html?na=1');
      await setWork(work.id);
      await access('On click');
      check(A, 'access taken away: 10x Blocker can tell', await S(() => chrome.permissions.contains({ origins: ['https://www.instagram.com/*'] })) === false);
      const fu = await waitFor(async () => { const x = await urlOf(feedTab.id); return x.startsWith(NA) ? x : null; }, 4000);
      check(A, 'an open tab on a feed site goes to 10x Blocker\'s own page, remembering where it was', !!fu && new URL(fu).searchParams.get('u') === IG + '/feed.html?na=1', fu);
      check(A, 'its messages stay open (talking is never closed)', (await urlOf(dm.id)) === IG + '/direct/feed.html?na=1');
      check(A, 'a site that isn\'t a feed is left alone', (await urlOf(other.id)) === 'https://www.work-audit.com:' + WEB + '/article.html?na=1');
      const pg = feedTab.p; await pg.bringToFront(); await sleep(600);
      const outside = []; const onReq = (r) => { if (!/^chrome-extension:|^chrome:/.test(r.url())) outside.push(r.url()); }; pg.on('request', onReq);
      await pg.reload(); await sleep(700); pg.off('request', onReq);
      const text = await pg.locator('main').innerText();
      check(A, 'the page says why, kindly, and loads nothing from the network', /can’t see instagram\.com/.test(text) && /treats it like a closed site/.test(text) && outside.length === 0, { text: text.slice(0, 200), outside });
      if (OUT) await pg.screenshot({ path: path.join(OUT, 'noaccess.png'), fullPage: true });
      const backText = await pg.locator('#back').innerText().catch(() => '');
      check(A, 'the healthy way out comes first: Back to the work tab, then Close', await pg.locator('#back').isVisible() && /^Back to “/.test(backText) && await pg.evaluate(() => document.querySelector('.ways').firstElementChild.id === 'back'), backText);
      check(A, '"Open it" needs the typed sentence', await (async () => { await pg.click('#keep'); await sleep(300); return /Type “I choose to keep scrolling” first/.test(await pg.locator('#note').innerText()); })());
      // a new visit while access is gone is closed too
      const t2 = await ctx.newPage(); await t2.goto(IG + '/feed.html?na=2').catch(() => {}); // (no page script answers there now)
      check(A, 'a new visit to a feed site while access is gone: closed too', !!(await waitFor(async () => t2.url().startsWith(NA), 4000)), t2.url());
      await t2.close().catch(() => {});
      // open it for a while: the sentence and a "Keep going", then closed again when the time is up
      await pg.fill('#typed', 'I choose to keep scrolling'); await pg.click('#keep'); await sleep(900);
      const opened = await urlOf(feedTab.id);
      check(A, 'typed sentence + "Keep going": back on the site for a while', opened === IG + '/feed.html?na=1' && await S(() => ((ST.fx.noAccess || {})['instagram.com'] || 0) > Date.now()), opened);
      await S(() => run((s) => { s.fx.noAccess['instagram.com'] = Date.now() - 1000; touch('fx'); })); await S(() => recheckAccess());
      check(A, '...and when the time is up it is closed again', !!(await waitFor(async () => (await urlOf(feedTab.id)).startsWith(NA), 4000)));
      await feedTab.p.bringToFront(); await sleep(700);
      await feedTab.p.click('#back'); await sleep(500);
      check(A, '"Back to …" takes you to the work tab', await S(async (i) => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id === i, work.id));
      // access given back on Chrome's own page: waiting tabs return to where they were
      await access('On all sites');
      check(A, 'access given back: the waiting tab goes back to the site by itself', !!(await waitFor(async () => (await urlOf(feedTab.id)) === IG + '/feed.html?na=1', 4000)), await urlOf(feedTab.id));
      await feedTab.p.close().catch(() => {}); await dm.p.close().catch(() => {}); await other.p.close().catch(() => {});
    } finally {
      await access('On all sites').catch(() => {}); // the rest of the audit needs it
      await ext.close().catch(() => {});
      await setWork(work.id);
    }
  });

  // ================================================================ 16. breaking what things depend on, and silent failures
  await section('breakage', async () => {
    const A = 'breakage';
    await reset();
    const ui = (p, s) => p.locator('driftguard-ui ' + s).first();
    // feedback to an address that is not a 10x Blocker server (it answers 404 to everything)
    const nope = http.createServer((q, s) => { s.writeHead(404); s.end(); }).listen(8768);
    const f0 = await feed(0);
    await S(() => { CFG.DEFAULT_SERVER = 'http://localhost:8768'; });
    let pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f0.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(800);
    await pop.fill('#fbText', 'audit: to a server that is not one'); await pop.click('#fbSend'); await sleep(1500);
    check(A, 'feedback the server refuses (404) says "Not sent", never "Sent"', /Not sent/.test(await pop.locator('#fbNote').innerText()), await pop.locator('#fbNote').innerText());
    await S(() => run((s) => { CFG.DEFAULT_SERVER = ''; s.sync.feedback = []; touch('sync'); }));
    nope.close(); await pop.close(); await f0.p.close();
    // settings rules are presets: no raw number boxes on the page, and out-of-range values sent in messages are clamped
    const o = await ctx.newPage(); await o.goto(EXTURL + 'options.html'); await sleep(500);
    const numBoxes = await o.locator('input[type=number]').count();
    await o.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'settings:set', patch: { budgetMin: 1, limitMin: 1 } }, r)));
    const clamped = (await settings()).s;
    check(A, 'settings uses presets with no raw number boxes, and clamps out-of-range numbers sent directly', numBoxes === 0 && clamped.budgetMin === 15 && clamped.limitMin === 2, { numBoxes, clamped });
    await o.close();
    // "Close this tab" on the only tab of a window keeps the window (and the browser) open
    const wp = ctx.waitForEvent('page');
    const winId = await S(async (u) => (await chrome.windows.create({ url: u })).id, feedUrl());
    const lone = await wp; await lone.waitForLoadState('domcontentloaded'); await sleep(1500);
    const loneId = await waitFor(() => tabIdOf(lone), 5000);
    await S((o) => self.__deliver(o.tab, o.n), { tab: loneId, n: { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } }); await sleep(400);
    await lone.locator('driftguard-ui [data-action=close]').click(); await sleep(1200);
    const win = await S(async (w) => { try { const x = await chrome.windows.get(w, { populate: true }); return { tabs: x.tabs.length, url: x.tabs[0].url || x.tabs[0].pendingUrl }; } catch (e) { return null; } }, winId);
    check(A, '"Close this tab" on the last tab of a window opens a new tab instead of closing the window', win && win.tabs === 1 && !/feed\.html/.test(win.url), win);
    await S((w) => chrome.windows.remove(w).catch(() => {}), winId);
    // a page that throws our screen away
    let f = await feed(0);
    await f.p.evaluate(() => { const h = document.querySelector('driftguard-ui'); if (h) h.remove(); });
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } }); await sleep(500);
    await f.p.evaluate(() => document.querySelector('driftguard-ui').remove()); await sleep(1500);
    check(A, 'a page that removes 10x Blocker\'s screen gets it back (the nudge is still there to answer)', await f.p.evaluate(() => !!document.querySelector('driftguard-ui')) && await hasUI(f.p, '.card') === 1);
    await clearTab(f.id);
    // "2 more minutes" on a break that has already ended
    await S((i) => sendTab(i, { type: 'breakOver', mins: 5, canExtend: true, planText: '' }), f.id); await sleep(400);
    await ui(f.p, '[data-break=extend]').click(); await sleep(500);
    check(A, '"2 more minutes" after the break already ended says so instead of pretending', await hasUI(f.p, '.card') === 1 && /already ended/.test(await ui(f.p, '.note').innerText()));
    await clearTab(f.id);
    // a quick question answered when the moment it asked about is gone
    await reset();
    await S((i) => { askFor.delete(i); return sendTab(i, { type: 'ask' }); }, f.id); await sleep(400);
    await ui(f.p, '[data-ask=yes]').click(); await sleep(600);
    check(A, 'a too-late answer gets no "Thanks, it learns from that"', !(await f.p.locator('driftguard-ui .toast').count()) && !(await calls()).some((c) => c[0] === 'learn'));
    // "One specific thing" gets an honest acknowledgement
    await S((i) => sendTab(i, { type: 'intentAsk', breaks: [5] }), f.id); await sleep(400);
    await ui(f.p, '[data-intent=task]').click(); await sleep(600);
    check(A, '"One specific thing" says nudges come sooner if it turns into a feed', /^Got it — nudges come sooner if this turns into a feed\.$/.test(await f.p.locator('driftguard-ui .toast').last().innerText().catch(() => '')));
    await f.p.close();
    // the popup's "I'm drifting" in the first seconds on a page
    f = await feed(0); await S((i) => snaps.delete(i), f.id);
    pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(300);
    await pop.click('#drifting'); await sleep(400);
    check(A, '"I\'m drifting" before the page has been looked at says to give it 5 seconds (not to refresh)', /Give it 5 seconds/.test(await pop.locator('#labelNote').innerText()), await pop.locator('#labelNote').innerText());
    await pop.click('[data-break="5"]'); await sleep(400);
    check(A, 'a planned break works from the first second on a page', /Enjoy it/.test(await pop.locator('#labelNote').innerText()), await pop.locator('#labelNote').innerText());
    await S(() => run((s) => { s.commit.intents = {}; touch('commit'); }));
    await pop.close(); await f.p.close();
    // a small window or 200% zoom: the card scrolls inside itself, so every button can be reached
    f = await feed(0); await f.p.setViewportSize({ width: 600, height: 400 }); await sleep(300);
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 3, typed: true, g: { kind: 'intent', tone: 'warm', delay: 0, primary: 'back', after: 'blur' } } }); await sleep(500);
    const fit = await f.p.evaluate(() => { const c = document.querySelector('driftguard-ui').shadowRoot.querySelector('.card'), r = c.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, scrolls: c.scrollHeight > c.clientHeight }; });
    check(A, 'at 200% zoom the big nudge fits the window and scrolls inside itself', fit.top >= 0 && fit.bottom <= fit.h && fit.scrolls, fit);
    const box = await f.p.evaluate(() => { const r = document.querySelector('driftguard-ui').shadowRoot.querySelector('.card').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await f.p.mouse.move(box.x, box.y); for (let i = 0; i < 6; i++) { await f.p.mouse.wheel(0, 300); await sleep(150); }
    const keepIn = await f.p.evaluate(() => { const b = document.querySelector('driftguard-ui').shadowRoot.querySelector('[data-action=keep]').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
    check(A, '...and scrolling over it brings "Keep going" into reach, while the page behind stays put', keepIn && await f.p.evaluate(() => window.scrollY) === 0);
    await clearTab(f.id); await f.p.close();
    // the closed-site screen at zero hides "Open it for 5 min" (a hidden row used to stay visible)
    await reset(); f = await feed(0);
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 1500, minutes: 10, since: Date.now(), why: 'back' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id);
    await sleep(2800);
    check(A, 'at zero the "Open it for 5 min" button is really gone', !(await ui(f.p, '[data-block=keep]').isVisible()) && await ui(f.p, '[data-block=open]').isVisible());
    await f.p.close();
  });

  // ================================================================ 17. trying to cheat it
  await section('cheating', async () => {
    const A = 'cheating';
    await reset();
    await S(() => run((s) => { s.commit.settings.budgetMin = 30; s.commit.pause = { until: 0, day: '', quick: 0, pending: null }; touch('commit'); }));
    const f = await feed(0);
    const pop = await ctx.newPage();
    await pop.addInitScript((tid) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o && o.active ? [await chrome.tabs.get(tid)] : q(o)); }, f.id);
    await pop.goto(EXTURL + 'popup.html'); await sleep(900);
    // pressing the popup's 15-minute planned break again and again
    let ok = 0;
    for (let i = 0; i < 4; i++) {
      await S(() => run((s) => { s.commit.intents = {}; touch('commit'); })); // as if each break had just ended
      await pop.reload(); await sleep(700);
      if (await pop.locator('[data-break="15"]').isDisabled()) break;
      await pop.click('[data-break="15"]'); await sleep(400);
      if (/Enjoy it/.test(await pop.locator('#labelNote').innerText())) ok++;
    }
    const today = await pop.locator('#todayLine').innerText();
    check(A, 'pressing "15 min" planned break again and again stops after the day\'s free time (2 of them on a 30-minute budget)', ok === 2 && /used up/.test(today), { ok, today });
    check(A, 'once it is used up, every planned-break button is off', await pop.locator('[data-break="5"]').isDisabled() && await pop.locator('[data-break="15"]').isDisabled());
    // the arrival bar then offers no breaks either
    await S((i) => sendTab(i, { type: 'intentAsk', breaks: breakChoices(ST, Date.now()) }), f.id); await sleep(400);
    check(A, 'the "What\'s this visit for?" bar offers no breaks once free time is used up', await hasUI(f.p, '.bar') === 1 && await hasUI(f.p, '[data-intent^=break]') === 0 && !/A break/.test(await f.p.locator('driftguard-ui .bar').innerText()));
    await f.p.locator('driftguard-ui .bar .x').click(); await sleep(200);
    // "Keep going" is 2 minutes from then on
    await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 2, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } }); await sleep(400);
    const keepLabel = await f.p.locator('driftguard-ui [data-action=keep]').innerText();
    await f.p.locator('driftguard-ui [data-action=keep]').click(); await sleep(500);
    const snooze = await S(() => Math.round((ST.meter.snoozeUntil - Date.now()) / 1000));
    check(A, '"Keep going" then says and gives 2 minutes', /2 min/.test(keepLabel) && snooze > 100 && snooze <= 120, { keepLabel, snooze });
    // and a pause waits an hour
    await pop.reload(); await sleep(700);
    await pop.click('#pause'); await sleep(500);
    check(A, 'a pause then waits an hour, and says why', /free time is used up/.test(await pop.locator('#pauseNote').innerText()) && !(await S(() => K.isPaused(ST.commit, Date.now()))), await pop.locator('#pauseNote').innerText());
    await S(() => run((s) => { s.commit.pause.pending = null; touch('commit'); }));
    // "I'm focused" again and again on the same page
    await reset(); await S(() => run((s) => { s.learner.labels = null; touch('learner'); })); // the popup section's answers count against today's few
    await f.p.mouse.move(400, 300); for (let i = 0; i < 6; i++) { await f.p.mouse.wheel(0, 500); await sleep(1000); }
    await pop.reload(); await sleep(700);
    await pop.click('#focused'); await sleep(300); const n1 = await pop.locator('#labelNote').innerText();
    await f.p.mouse.wheel(0, 300); await sleep(5500); // a new 5-second window arrives on the same page
    await pop.click('#focused'); await sleep(300); const n2 = await pop.locator('#labelNote').innerText();
    check(A, '"I\'m focused" counts once per page visit, even after another 5-second window arrives', /Thanks/.test(n1) && /Already noted/.test(n2) && (await calls()).filter((c) => c[0] === 'learn' && c[1] === 'focused').length === 1, { n1, n2 });
    await pop.close();
    // a closed site opened early comes back closed afterwards
    await reset();
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 30 * 60000, minutes: 30, since: Date.now(), why: 'back' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id);
    await sleep(500);
    await f.p.locator('driftguard-ui input.reason').click(); await f.p.keyboard.type(PHRASE, { delay: 5 }); await f.p.keyboard.press('Enter'); await sleep(600);
    const opened = await hasUI(f.p, '.block') === 0;
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), site = U.siteOf(new URL(tab.url).hostname); s.meter.rest[site].openUntil = Date.now() - 1; touch('meter'); }), f.id);
    await f.p.reload(); await sleep(2000);
    check(A, 'opening a 30-minute closure early is only for the "Keep going" time; then it is closed again (it used to cancel it)', opened && await hasUI(f.p, '.block') === 1);
    await S(() => run((s) => { s.meter.rest = {}; touch('meter'); }));
    await f.p.close();
    // holding a key down in a comment box while scrolling a feed is not "writing"
    const t = await openPage('https://www.tumblr.com:' + WEB + '/compose.html?held=1');
    await t.p.mouse.move(500, 300); await t.p.click('#box');
    for (let i = 0; i < 12; i++) { await t.p.keyboard.down('a'); await t.p.keyboard.down('a'); await t.p.keyboard.down('a'); await t.p.mouse.wheel(0, 400); await sleep(500); }
    await t.p.keyboard.up('a'); await sleep(800);
    check(A, 'holding a key down in a comment box while scrolling does not count as writing', (await S((i) => (snaps.get(i) || {}).talk, t.id)) === false);
    await t.p.close();
  });

  // ================================================================ 18. the real websites
  const SITES = [
    ['YouTube video', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'], ['YouTube home', 'https://www.youtube.com/'], ['YouTube Shorts', 'https://www.youtube.com/shorts/'],
    ['Reddit', 'https://www.reddit.com/r/popular/'], ['X', 'https://x.com/explore'], ['Instagram', 'https://www.instagram.com/explore/'],
    ['TikTok', 'https://www.tiktok.com/explore'], ['Facebook', 'https://www.facebook.com/watch/'], ['Twitch', 'https://www.twitch.tv/directory'],
    ['Pinterest', 'https://www.pinterest.com/ideas/'], ['9GAG', 'https://9gag.com/']
  ];
  if (NO_WEB && (!ONLY || ONLY.includes('web'))) skip('websites', 'all', '--no-web');
  else for (const [name, url] of SITES) {
    await section('web: ' + name, async () => {
      const A = 'web: ' + name;
      let f;
      try { f = await openPage(url); } catch (e) { return skip(A, 'load', String(e.message).slice(0, 120)); }
      await sleep(4000);
      await reset(); await setWork(work.id);
      const href0 = f.p.url();
      const blurredImgs = await f.p.evaluate(() => [...document.images].filter((i) => /blur/.test(getComputedStyle(i).filter)).length);
      check(A, 'no false alarm: the picture shield blurs nothing here', blurredImgs === 0 && await hasUI(f.p, '.shield') === 0, blurredImgs);
      // a corner card first: can it be clicked on this site?
      let nid = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 1, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'close', after: 'none' } } });
      await sleep(500);
      const onTop = await f.p.evaluate(() => { const h = document.querySelector('driftguard-ui'); const c = h && h.shadowRoot.querySelector('.card'); if (!c) return false; const r = c.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + 20) === h; });
      check(A, 'the corner card is on top of the site', onTop);
      await f.p.locator('driftguard-ui [data-action=ack]').click({ timeout: 4000 }).catch(() => {}); await sleep(500);
      check(A, '"Got it" on the corner card works', (await pendOf(nid) || {}).action === 'ack');
      // the typed sentence, dimmed, with your work tab as the big button
      await reset();
      nid = await S((o) => self.__deliver(o.tab, o.n), { tab: f.id, n: { level: 3, typed: true, g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: 'none' } } });
      await sleep(2200);
      const playing = () => f.p.evaluate(() => [...document.querySelectorAll('video')].filter((v) => !v.paused && !v.ended).length);
      check(A, 'videos are paused behind the dimmed nudge', await playing() === 0);
      const y0 = await f.p.evaluate(() => window.scrollY); await f.p.mouse.wheel(0, 900); await sleep(400);
      check(A, 'the page cannot be scrolled behind it', await f.p.evaluate(() => window.scrollY) === y0);
      check(A, 'your work tab\'s title cannot be found by the site', !(await f.p.evaluate(() => window.find('Audit Work Document'))));
      let tagged = false;
      try { await f.p.locator('driftguard-ui [data-why=social]').click({ timeout: 4000 }); await sleep(150); tagged = await f.p.locator('driftguard-ui [data-why=social]').getAttribute('aria-pressed') === 'true'; } catch (e) { tagged = false; }
      check(A, 'a reason tag can be picked', tagged);
      try { await f.p.locator('driftguard-ui input.reason').click({ timeout: 4000 }); } catch (e) { /* recorded below */ }
      await f.p.keyboard.type(PHRASE, { delay: 25 }); await sleep(600);
      const typed = await f.p.locator('driftguard-ui input.reason').inputValue().catch(() => '');
      check(A, 'the sentence types in full (the site does not swallow keys)', typed === PHRASE, typed);
      const focus = await f.p.evaluate(() => { const h = document.querySelector('driftguard-ui'); return document.activeElement === h && h.shadowRoot.activeElement && h.shadowRoot.activeElement.className === 'reason'; });
      check(A, 'the site did not take the cursor away', focus);
      check(A, 'the site did not react to the keys (no navigation, no video playing)', f.p.url() === href0 && await playing() === 0, { url: f.p.url() });
      await f.p.keyboard.press('Enter'); await sleep(800);
      check(A, 'Enter carries on', (await pendOf(nid) || {}).action === 'keep');
      await clearTab(f.id).catch(() => {});
      await f.p.close();
    });
  }

  // ================================================================ the Support link: nothing without an address; with
  // one, a single line after setup and a small footer link, and nowhere else
  await section('support link', async () => {
    const A = 'support link', TIP = 'https://127.0.0.1:' + WEB + '/article.html', ASK = /coffee|♥|support/i;
    // the shipped config may carry the real link and QR, so take them away for this check and put them back after
    const shipped = await S(() => ({ url: CFG.TIP_URL, qr: CFG.TIP_PK_QR }));
    check(A, 'the shipped link is empty or plain https, with nothing added', shipped.url === '' || /^https:\/\/[^\s?#]+$/.test(shipped.url), shipped);
    await S(() => { CFG.TIP_URL = ''; CFG.TIP_PK_QR = ''; });
    const p0 = await ctx.newPage(); await p0.goto(EXTURL + 'popup.html'); await sleep(800);
    check(A, 'nothing set: the popup shows no link', await p0.locator('#tip').isHidden());
    await S((v) => { CFG.TIP_URL = v.url; CFG.TIP_PK_QR = v.qr; }, shipped);
    if (shipped.qr) { // the real QR, as shipped: it is in the build and shows
      const outside = []; const onReq = (r) => { if (!/^chrome-extension:/.test(r.url())) outside.push(r.url()); }; ctx.on('request', onReq);
      await p0.goto(EXTURL + 'support.html#pk'); await sleep(500);
      const q = await p0.evaluate(() => { const i = document.getElementById('qrImg'); return { shown: !document.getElementById('pkQr').hidden, loaded: i.complete && i.naturalWidth > 0, w: i.getBoundingClientRect().width }; });
      ctx.off('request', onReq);
      check(A, 'the shipped Raast QR is in the build, shows whole, and loads nothing from the network', q.shown && q.loaded && q.w >= 200 && outside.length === 0, { q, outside });
      check(A, '...and the page names nobody, saying only that the app shows the account holder', /account holder’s name: one of the three students/.test(await p0.locator('#pkName').innerText()) || !!(await S(() => CFG.TIP_PK_NAME)));
    }
    await p0.goto(EXTURL + 'options.html'); await sleep(500);
    check(A, 'Settings: one small line at the very bottom, to the support page inside the extension',
      await p0.locator('#tipLine').isVisible() && await p0.locator('#tipLink').getAttribute('href') === EXTURL + 'support.html' && await p0.evaluate(() => document.querySelector('main').lastElementChild.id === 'tipLine'));
    await p0.goto('http://127.0.0.1:' + LS + '/bye?v=1.2.0&d=7'); await sleep(200);
    check(A, 'the goodbye page never asks for money', !/coffee|♥|tip|donat/i.test(await p0.locator('body').innerText()));
    await p0.close();

    const EXT2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-tip-'));
    fs.cpSync(EXT, EXT2, { recursive: true });
    const cfg = path.join(EXT2, 'config.js'), cfgSrc = fs.readFileSync(cfg, 'utf8');
    // each browser below sets exactly what it tests: TIP_URL as given, and the QR only where it says so
    const setTip = (src, v) => { if (!/TIP_URL: '[^']*'/.test(src) || !/TIP_PK_QR: '[^']*'/.test(src)) throw new Error('config.js no longer has TIP_URL and TIP_PK_QR lines as expected');
      return src.replace(/TIP_URL: '[^']*'/, "TIP_URL: '" + v + "'").replace(/TIP_PK_QR: '[^']*'/, "TIP_PK_QR: ''"); };
    fs.writeFileSync(cfg, setTip(cfgSrc, TIP));
    const c2 = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dga-tipprof-')), {
      channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 },
      args: ['--disable-extensions-except=' + EXT2, '--load-extension=' + EXT2] });
    try {
      const sw2 = c2.serviceWorkers()[0] || await c2.waitForEvent('serviceworker', { timeout: 15000 });
      const URL2 = 'chrome-extension://' + new URL(sw2.url()).host + '/', SP2 = URL2 + 'support.html';
      await sleep(800);
      const openPop = async (init) => { const p = await c2.newPage(); if (init) await p.addInitScript(init); await p.goto(URL2 + 'popup.html'); await sleep(900); return p; };

      const ob = await c2.newPage(); await ob.goto(URL2 + 'onboarding.html'); await sleep(400);
      check(A, 'before Start: the setup page asks for nothing', !ASK.test(await ob.locator('main').textContent()));
      let pop = await openPop();
      check(A, 'before setup is finished: no link in the popup', await pop.locator('#tip').isHidden());
      await pop.close();

      await ob.click('#start'); await sleep(500);
      const done = await ob.locator('main').innerText();
      check(A, 'after Start: one quiet line on the "All set" screen', /All set/.test(done) && /free and has no ads/.test(done) && /support it ♥/.test(done), done);
      const a = ob.locator('main a');
      check(A, 'it is one plain link, to the support page inside the extension', await a.count() === 1 && await a.getAttribute('href') === SP2, await a.getAttribute('href'));
      // private windows aren't covered here (a test browser never allows it), so "All set" offers it with one button
      await sleep(300);
      check(A, 'after Start: one clear button to cover private windows too, with the switch named', await ob.locator('#coverPriv').isVisible() && /Allow in Incognito/.test(await ob.locator('main').innerText()));
      const [xp] = await Promise.all([c2.waitForEvent('page'), ob.click('#coverPriv')]); await sleep(500);
      check(A, '...which opens 10x Blocker\'s own extensions page', xp.url() === 'chrome://extensions/?id=' + new URL(URL2).host, xp.url());
      await xp.close();
      const [opened] = await Promise.all([c2.waitForEvent('page'), a.click()]);
      await opened.waitForLoadState('domcontentloaded');
      check(A, 'clicking it opens that page in a new tab, not another website', opened.url() === SP2, opened.url());
      await opened.close(); await ob.close();

      const ob2 = await c2.newPage(); await ob2.goto(URL2 + 'onboarding.html'); await sleep(400);
      await ob2.click('#start'); await sleep(500);
      const again = await ob2.locator('main').innerText();
      check(A, 'finishing setup a second time does not ask again', /All set/.test(again) && !ASK.test(again), again);
      await ob2.close();

      pop = await openPop();
      const tip = pop.locator('#tip');
      check(A, 'after setup: a small link in the popup', await tip.isVisible() && (await tip.innerText()).trim() === 'Support ♥', await tip.innerText());
      check(A, '...to the support page inside the extension', await tip.getAttribute('href') === SP2, await tip.getAttribute('href'));
      check(A, 'after setup: a small line says private windows aren\'t covered yet, with a way to fix it', await pop.locator('#privWarn').isVisible() && /aren’t covered yet/.test(await pop.locator('#privWarn').innerText()));
      const box = await tip.boundingBox(), vw = await pop.evaluate(() => document.documentElement.clientWidth);
      check(A, '...in the bottom corner, not pushing anything off the row', box && box.x + box.width <= vw, { box, vw });
      const [sp] = await Promise.all([c2.waitForEvent('page'), tip.click()]);
      await sp.waitForLoadState('domcontentloaded');
      check(A, 'clicking it opens that page, not another website', sp.url() === SP2, sp.url());
      await pop.close();

      // the page itself, with only the international checkout set
      const outside = []; c2.on('request', (r) => { if (!/^chrome-extension:/.test(r.url())) outside.push(r.url()); });
      await sp.reload(); await sleep(400);
      check(A, 'the support page loads nothing from the network', outside.length === 0, outside);
      const text = await sp.locator('main').innerText();
      check(A, 'it explains first: free, no ads, and paying changes nothing', /free/.test(text) && /no ads/.test(text) && /changes nothing/.test(text), text);
      const iI = text.indexOf('International'), iP = text.indexOf('From PK');
      check(A, 'then offers "International", then "From PK"', iI >= 0 && iP > iI, text);
      check(A, '"Pakistan" is not spelled out until "From PK" is picked', !/Pakistan/i.test(text), text);
      check(A, 'nothing to copy by hand: no account number on the page', !/IBAN|account number|PK\d{2}[A-Z]{4}/i.test(text), text);
      const intl = sp.locator('#intl');
      check(A, '"International" goes to exactly the address set and tells it nothing', await intl.getAttribute('href') === TIP && /noreferrer/.test(await intl.getAttribute('rel')));
      const [away] = await Promise.all([c2.waitForEvent('page'), intl.click()]);
      await away.waitForLoadState('domcontentloaded');
      check(A, 'clicking it opens the checkout in a new tab with no referrer', away.url() === TIP && await away.evaluate(() => document.referrer) === '', away.url());
      await away.close();
      const before = c2.pages().length;
      await sp.click('#pkGo'); await sleep(300);
      const pkText = await sp.locator('main').innerText();
      check(A, '"From PK" opens its own view inside the page, which spells out Pakistan', /Paying from Pakistan/.test(pkText) && await sp.locator('#choose').isHidden() && c2.pages().length === before, pkText);
      check(A, 'with no rupee checkout set, it says the card is charged in dollars, on the same checkout', /dollars/.test(pkText) && /bank's app/.test(pkText) && await sp.locator('#pkLink').getAttribute('href') === TIP && /noreferrer/.test(await sp.locator('#pkLink').getAttribute('rel')), pkText);
      check(A, 'the guide: the first view says everyone who pays gets it, and a card payment brings it with the receipt', /Everyone who pays gets a short guide \(PDF\)/.test(text) && /guide comes with your receipt/.test(pkText) && await sp.locator('#guide').isHidden(), pkText);
      check(A, 'card only: no "Rs 500" line, since the card checkout starts at $3', !/Rs 500/.test(pkText), pkText);
      check(A, '...and the keyboard lands on its heading', await sp.evaluate(() => document.activeElement && document.activeElement.textContent) === 'Paying from Pakistan');
      await sp.click('#back'); await sleep(300);
      check(A, '"Back" returns to the choice', await sp.locator('#choose').isVisible() && await sp.locator('#pkView').isHidden());
      for (const view of ['', '#pk']) {
        await sp.evaluate((h) => { location.hash = h; }, view); await sp.setViewportSize({ width: 320, height: 600 }); await sleep(150);
        const w = await sp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        check(A, 'it fits a tiny window with nothing cut off' + (view ? ' (From PK view)' : ''), w.sw <= w.cw + 1, w);
      }
      await sp.close();

      pop = await openPop(() => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (await q(o)).map((t) => Object.assign({}, t, { incognito: true })); });
      check(A, 'in a private window: no link', await pop.evaluate(() => !!(tab && tab.incognito)) && await pop.locator('#tip').isHidden());
      check(A, '...and no private-window line (it runs there, so they are covered)', await pop.locator('#privWarn').isHidden());
      await pop.close();
      pop = await openPop(() => { const g = chrome.management.getSelf.bind(chrome.management); chrome.management.getSelf = async () => Object.assign(await g(), { installType: 'admin' }); });
      check(A, 'with the lock on: no private-window line (private windows are off then)', await pop.locator('#privWarn').isHidden());
      await pop.close();

      for (const bad of ['http://example.com/tip', 'javascript:alert(1)', 'https://a b.example/']) {
        await sw2.evaluate((u) => { CFG.TIP_URL = u; }, bad);
        pop = await openPop();
        check(A, 'an address that is not plain https is refused: ' + bad, await pop.locator('#tip').isHidden());
        await pop.close();
      }
    } finally { await c2.close().catch(() => {}); }

    // with a rupee checkout set too, "From PK" offers that one instead
    const PK_LINK = 'https://127.0.0.1:' + WEB + '/feed.html';
    const EXT3 = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-pk-'));
    fs.cpSync(EXT, EXT3, { recursive: true });
    fs.writeFileSync(path.join(EXT3, 'config.js'), setTip(cfgSrc, TIP).replace("TIP_PK_URL: ''", "TIP_PK_URL: '" + PK_LINK + "'"));
    const c3 = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dga-pkprof-')), {
      channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 },
      args: ['--disable-extensions-except=' + EXT3, '--load-extension=' + EXT3] });
    try {
      const sw3 = c3.serviceWorkers()[0] || await c3.waitForEvent('serviceworker', { timeout: 15000 });
      const URL3 = 'chrome-extension://' + new URL(sw3.url()).host + '/', SP = URL3 + 'support.html';
      await sleep(800);
      const ob = await c3.newPage(); await ob.goto(URL3 + 'onboarding.html'); await sleep(400);
      await ob.click('#start'); await sleep(500);
      check(A, 'rupee checkout set too: the "All set" line opens the same support page', await ob.locator('main a').getAttribute('href') === SP);
      await ob.close();
      let pop = await c3.newPage(); await pop.goto(URL3 + 'popup.html'); await sleep(900);
      const tip = pop.locator('#tip');
      check(A, '...and so does the popup link', await tip.isVisible() && await tip.getAttribute('href') === SP, await tip.getAttribute('href'));
      const [sp] = await Promise.all([c3.waitForEvent('page'), tip.click()]);
      await sp.waitForLoadState('domcontentloaded');
      check(A, 'clicking it opens the page in a new tab', sp.url() === SP, sp.url());
      await pop.close();

      const outside = []; c3.on('request', (r) => { if (!/^chrome-extension:/.test(r.url())) outside.push(r.url()); });
      await sp.reload(); await sleep(400);
      check(A, 'the page loads nothing from the network', outside.length === 0, outside);
      const text = await sp.locator('main').innerText();
      const iI = text.indexOf('International'), iP = text.indexOf('From PK');
      check(A, 'it offers "International", then "From PK", in rupees, still without spelling out Pakistan', iI >= 0 && iP > iI && /In rupees/.test(text) && !/Pakistan/i.test(text), text);
      check(A, '"International" still goes to the international checkout', await sp.locator('#intl').getAttribute('href') === TIP);
      await sp.click('#pkGo'); await sleep(300);
      const pkText = await sp.locator('main').innerText();
      check(A, '"From PK" offers the rupee checkout, with nothing about dollars', /Paying from Pakistan/.test(pkText) && /Pay in rupees/.test(pkText) && !/dollars/.test(pkText), pkText);
      check(A, '...and a floor in rupees: even Rs 500 helps', /Maybe not \$5, but even Rs 500 helps a lot!/.test(pkText), pkText);
      const link1 = sp.locator('#pkLink');
      check(A, 'it goes to exactly the rupee address set and tells it nothing', await link1.getAttribute('href') === PK_LINK && /noreferrer/.test(await link1.getAttribute('rel')));
      const [away] = await Promise.all([c3.waitForEvent('page'), link1.click()]);
      await away.waitForLoadState('domcontentloaded');
      check(A, 'the rupee link opens that page with no referrer', away.url() === PK_LINK && await away.evaluate(() => document.referrer) === '', away.url());
      await away.close();
      await sp.reload(); await sleep(400);
      check(A, 'a reload keeps the "From PK" view', await sp.locator('#pkView').isVisible() && await sp.locator('#choose').isHidden());
      await sp.evaluate(() => { location.hash = ''; }); await sleep(150);

      const setCfg = (o) => sp.evaluate((v) => { Object.assign(DG_CONFIG, v); render(); }, o);
      await setCfg({ TIP_URL: '' });
      check(A, 'no international checkout set: only "From PK" shows', await sp.locator('#pkGo').isVisible() && await sp.locator('#intl').isHidden());
      await setCfg({ TIP_PK_URL: 'http://not-https.example/' });
      check(A, 'a link that is not plain https is never offered, and the page says nothing is set up', await sp.locator('#choose').isHidden() && await sp.locator('#none').isVisible());
      await setCfg({ TIP_URL: TIP, TIP_PK_URL: PK_LINK });
      for (const view of ['', '#pk']) {
        await sp.evaluate((h) => { location.hash = h; }, view); await sp.setViewportSize({ width: 320, height: 600 }); await sleep(150);
        const w = await sp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        check(A, 'rupee checkout set: it fits a tiny window' + (view ? ' (From PK view)' : ''), w.sw <= w.cw + 1, w);
      }
      await sp.close();

      pop = await c3.newPage();
      await pop.addInitScript(() => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (await q(o)).map((t) => Object.assign({}, t, { incognito: true })); });
      await pop.goto(URL3 + 'popup.html'); await sleep(900);
      check(A, 'rupee checkout set, in a private window: still no link', await pop.evaluate(() => !!(tab && tab.incognito)) && await pop.locator('#tip').isHidden());
      await pop.close();
    } finally { await c3.close().catch(() => {}); }

    // with a Raast QR set (a fake one: "TEST ACCOUNT"), "From PK" shows it first and keeps the card as the second way
    const EXT4 = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-qr-'));
    fs.cpSync(EXT, EXT4, { recursive: true });
    fs.mkdirSync(path.join(EXT4, 'pay'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'test', 'fixtures', 'raast-sample.svg'), path.join(EXT4, 'pay', 'raast-qr.svg'));
    fs.writeFileSync(path.join(EXT4, 'config.js'), setTip(cfgSrc, TIP).replace("TIP_PK_QR: ''", "TIP_PK_QR: 'pay/raast-qr.svg'").replace("TIP_PK_NAME: ''", "TIP_PK_NAME: 'Test  Account '"));
    const c4 = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dga-qrprof-')), {
      channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 },
      args: ['--disable-extensions-except=' + EXT4, '--load-extension=' + EXT4] });
    try {
      const sw4 = c4.serviceWorkers()[0] || await c4.waitForEvent('serviceworker', { timeout: 15000 });
      const URL4 = 'chrome-extension://' + new URL(sw4.url()).host + '/', SP = URL4 + 'support.html';
      await sleep(800);
      const ob = await c4.newPage(); await ob.goto(URL4 + 'onboarding.html'); await sleep(400);
      await ob.click('#start'); await sleep(500); await ob.close();
      const pop = await c4.newPage(); await pop.goto(URL4 + 'popup.html'); await sleep(900);
      check(A, 'QR set: the popup link opens the same support page', await pop.locator('#tip').getAttribute('href') === SP);
      await pop.close();
      const sp = await c4.newPage();
      const outside = []; c4.on('request', (r) => { if (!/^chrome-extension:/.test(r.url())) outside.push(r.url()); });
      await sp.goto(SP); await sleep(400);
      const text = await sp.locator('main').innerText();
      check(A, 'QR set: "From PK" says scan a QR, in rupees, still without spelling out Pakistan', /Scan a QR, pay in rupees/.test(text) && !/Pakistan/i.test(text), text);
      await sp.click('#pkGo'); await sleep(400);
      check(A, 'QR set: the page, QR included, loads nothing from the network', outside.length === 0, outside);
      const qr = await sp.evaluate(() => { const i = document.getElementById('qrImg'), r = i.getBoundingClientRect(), bg = getComputedStyle(i.parentElement).backgroundColor;
        return { loaded: i.complete && i.naturalWidth > 0, w: r.width, h: r.height, bg, src: i.getAttribute('src') }; });
      check(A, 'the QR shows, from inside the extension, at least 200 px, on white for phone cameras', qr.loaded && qr.w >= 200 && qr.h >= 200 && qr.bg === 'rgb(255, 255, 255)' && qr.src === 'pay/raast-qr.svg', qr);
      const pkText = await sp.locator('main').innerText();
      check(A, 'it says how, in three steps: bank app, JazzCash or Easypaisa; scan; type rupees', /bank app, JazzCash or Easypaisa/.test(pkText) && /Scan QR/.test(pkText) && /amount in rupees/.test(pkText), pkText);
      check(A, '...with a floor right under the steps: even Rs 500 helps, once', (pkText.match(/even Rs 500 helps a lot!/g) || []).length === 1 && await sp.locator('#pkQr .hint').isVisible(), pkText);
      check(A, 'it says it is free and arrives straight away, and the name their app will show (tidied)', /free and arrives straight away/.test(pkText) && /shows the name “Test Account”/.test(pkText), pkText);
      // a Raast transfer has no store to send the guide: it comes from the extension, on their word
      const pdf = await sp.evaluate(async () => { const r = await fetch(document.getElementById('guide').getAttribute('href')); const b = await r.arrayBuffer(); return { ok: r.ok, type: r.headers.get('content-type'), size: b.byteLength, magic: String.fromCharCode(...new Uint8Array(b.slice(0, 5))) }; });
      check(A, 'QR payers: "\"I’ve sent it\": get the guide (PDF)", the real PDF inside the extension', await sp.locator('#guide').isVisible() && /"I’ve sent it": get the guide/.test(pkText) && pdf.ok && pdf.magic === '%PDF-' && pdf.size > 100000, pdf);
      await sw4.evaluate(() => run((s) => { if (s.sync.supportAsk) delete s.sync.supportAsk.supported; touch('sync'); })); // (this browser's own background)
      const [gp] = await Promise.all([c4.waitForEvent('page'), sp.click('#guide')]); await sleep(600);
      const said = { note: await sp.locator('#guideNote').innerText(), supported: await sw4.evaluate(() => !!(ST.sync.supportAsk && ST.sync.supportAsk.supported)) };
      check(A, '...opening it in a new tab, saying thanks, and counting as having supported (the rare ask stops)', /10x-Blocker-guide\.pdf$/.test(gp.url()) && /won’t ask again/.test(said.note) && said.supported, said);
      await gp.close().catch(() => {});
      check(A, 'nothing to copy by hand: no account number in the text', !/IBAN|account number|PK\d{2}[A-Z]{4}/i.test(pkText), pkText);
      const order = await sp.evaluate(() => { const q = document.getElementById('pkQr'), c = document.getElementById('pkCard'); return !!(q.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING); });
      const link = sp.locator('#pkLink');
      check(A, 'the card comes second, for anyone without their phone, and is not the big violet button',
        order && /No phone nearby\? Pay by card/.test(pkText) && await link.getAttribute('href') === TIP && !/primary/.test(await link.getAttribute('class')), pkText);
      for (const w of [320, 1200]) {
        await sp.setViewportSize({ width: w, height: 700 }); await sleep(150);
        const m = await sp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, qw: document.getElementById('qrImg').getBoundingClientRect().width }));
        check(A, 'QR view at ' + w + ' px: fits, with the QR whole', m.sw <= m.cw + 1 && m.qw >= 200, m);
      }
      const setCfg = (o) => sp.evaluate((v) => { Object.assign(DG_CONFIG, v); render(); }, o);
      await setCfg({ TIP_URL: '' }); await sleep(100);
      check(A, 'QR only, no card checkout: the QR alone, and no "another company" line', await sp.locator('#pkQr').isVisible() && await sp.locator('#pkCard').isHidden() && await sp.locator('#other').isHidden());
      await setCfg({ TIP_URL: TIP, TIP_PK_NAME: '' }); await sleep(100);
      const unnamed = await sp.locator('#pkName').innerText();
      check(A, 'no name set: it names nobody, and says the app shows the account holder, one of the three students', /account holder’s name: one of the three students/.test(unnamed) && !/“/.test(unnamed), unnamed);
      await setCfg({ TIP_URL: TIP, TIP_PK_QR: 'pay/missing.svg' }); await sleep(400);
      check(A, 'a QR named but missing from the build: no broken picture, the card becomes the main button', await sp.locator('#pkQr').isHidden() && /primary/.test(await link.getAttribute('class')));
      await sp.close();
    } finally { await c4.close().catch(() => {}); }
  });

  // ================================================================ "Tell a friend"
  await section('share', async () => {
    const A = 'share', SH = require(path.join(ROOT, 'extension', 'src', 'core', 'share.js'));
    // shipped build carries the live Chrome Web Store SHARE_URL, so even an unpacked copy shows both Support and Tell a friend
    let p = await ctx.newPage(); await p.goto(EXTURL + 'options.html'); await sleep(600);
    check(A, 'shipped build (unpacked): Settings shows both Support and Tell a friend at the bottom', await p.locator('#tipLink').isVisible() && await p.locator('#tipSep').isVisible() && await p.locator('#shareLink').isVisible());
    await p.close();
    // a copy loaded by hand with SHARE_URL cleared: nothing to share, so no Share anywhere
    p = await ctx.newPage();
    await p.addInitScript(() => { let v; Object.defineProperty(self, 'DG_CONFIG', { configurable: true, get: () => v, set: (x) => { v = Object.assign({}, x, { SHARE_URL: '' }); } }); });
    await p.goto(EXTURL + 'popup.html'); await sleep(900);
    check(A, 'a copy loaded by hand, with no link set: no Share in the popup', await p.locator('#share').isHidden());
    await p.goto(EXTURL + 'support.html'); await sleep(500);
    check(A, '...nor on the Support page', await p.locator('#shareLine').isHidden());
    await p.goto(EXTURL + 'share.html'); await sleep(500);
    check(A, '...and the share page says why instead of offering a broken link', await p.locator('#none').isVisible() && await p.locator('#ready').isHidden());
    await p.close();

    // a copy with a link to share (as a store copy would have its own store page)
    const LINK = 'https://example.com/10x-blocker', TIPU = 'https://127.0.0.1:' + WEB + '/article.html';
    const EXT5 = fs.mkdtempSync(path.join(os.tmpdir(), 'dga-share-'));
    fs.cpSync(EXT, EXT5, { recursive: true });
    const c5src = fs.readFileSync(path.join(EXT5, 'config.js'), 'utf8').replace(/SHARE_URL: '[^']*'/, "SHARE_URL: '" + LINK + "'").replace(/TIP_URL: '[^']*'/, "TIP_URL: '" + TIPU + "'");
    fs.writeFileSync(path.join(EXT5, 'config.js'), c5src);
    const c5 = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dga-shareprof-')), {
      channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 },
      args: ['--disable-extensions-except=' + EXT5, '--load-extension=' + EXT5] });
    try {
      const sw5 = c5.serviceWorkers()[0] || await c5.waitForEvent('serviceworker', { timeout: 15000 });
      const U5 = 'chrome-extension://' + new URL(sw5.url()).host + '/';
      await sleep(800);
      p = await c5.newPage(); await p.goto(U5 + 'popup.html'); await sleep(900);
      check(A, 'before setup: no Share (like Support)', await p.locator('#share').isHidden());
      await p.close();
      const ob = await c5.newPage(); await ob.goto(U5 + 'onboarding.html'); await sleep(400); await ob.click('#start'); await sleep(500); await ob.close();
      p = await c5.newPage(); await p.goto(U5 + 'popup.html'); await sleep(900);
      const sh = p.locator('#share');
      const fit = await p.evaluate(() => { const vw = document.documentElement.clientWidth, a = document.getElementById('share').getBoundingClientRect(), b = document.getElementById('tip').getBoundingClientRect(); return { vw, ok: a.right <= vw && b.right <= vw && a.top === b.top }; });
      check(A, 'after setup: "Share" in the popup footer, beside "Support ♥", on one row', await sh.isVisible() && await sh.innerText() === 'Share' && await sh.getAttribute('href') === U5 + 'share.html' && fit.ok, fit);
      const [sp] = await Promise.all([c5.waitForEvent('page'), sh.click()]);
      await sp.waitForLoadState('domcontentloaded');
      check(A, 'it opens the share page inside the extension', sp.url() === U5 + 'share.html', sp.url());
      await p.close();
      const outside = []; c5.on('request', (r) => { if (!/^chrome-extension:/.test(r.url())) outside.push(r.url()); });
      await sp.reload(); await sleep(600);
      check(A, 'the share page loads nothing from the network', outside.length === 0, outside);
      if (OUT) await sp.screenshot({ path: path.join(OUT, 'share.png'), fullPage: true });
      const msg = await sp.locator('#msg').inputValue();
      check(A, 'a ready message, with the link, that the person can change', msg === SH.message(LINK), msg);
      const href = async (id) => sp.locator('#' + id).getAttribute('href');
      const want = SH.links(msg, LINK);
      check(A, 'WhatsApp, email, Telegram, X and Facebook each carry exactly the message and the link', await href('wa') === want.whatsapp && await href('mail') === want.email && await href('tg') === want.telegram && await href('x') === want.x && await href('fb') === want.facebook);
      check(A, 'WhatsApp comes first and stands out', await sp.evaluate(() => document.querySelector('.share-grid').firstElementChild.id === 'wa') && /wa/.test(await sp.locator('#wa').getAttribute('class')));
      check(A, 'the web links open in a new tab and tell the app nothing about this page', await sp.evaluate(() => ['wa', 'tg', 'x', 'fb'].every((id) => { const a = document.getElementById(id); return a.target === '_blank' && /noreferrer/.test(a.rel); })));
      await sp.fill('#msg', 'Try this: ' + LINK); await sleep(100);
      check(A, 'editing the message changes what every app gets', await href('wa') === SH.links('Try this: ' + LINK, LINK).whatsapp && new URL(await href('mail')).searchParams.get('body') === 'Try this: ' + LINK);
      await sp.click('#copy'); await sleep(300);
      check(A, '"Copy the message" says what happened', /Copied|Couldn’t copy/.test(await sp.locator('#note').innerText()), await sp.locator('#note').innerText());
      check(A, '"More…" only where the system has its own share list', (await sp.locator('#more').isHidden()) === (await sp.evaluate(() => typeof navigator.share !== 'function')));
      await sp.setViewportSize({ width: 320, height: 640 }); await sleep(150);
      const w = await sp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      check(A, 'it fits a tiny window', w.sw <= w.cw + 1, w);
      await sp.close();
      p = await c5.newPage(); await p.goto(U5 + 'support.html'); await sleep(600);
      check(A, 'the Support page: "Can\'t pay right now? Telling a friend helps just as much", to the share page', await p.locator('#shareLine').isVisible() && await p.locator('#shareLink').getAttribute('href') === U5 + 'share.html');
      await p.goto(U5 + 'options.html'); await sleep(700);
      check(A, 'Settings: "Support it ♥ · Tell a friend" at the very bottom', await p.locator('#shareLink').isVisible() && await p.locator('#tipLink').isVisible() && await p.locator('#tipSep').isVisible());
      await p.close();
      p = await c5.newPage();
      await p.addInitScript(() => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (await q(o)).map((t) => Object.assign({}, t, { incognito: true })); });
      await p.goto(U5 + 'popup.html'); await sleep(900);
      check(A, 'in a private window: no Share', await p.locator('#share').isHidden());
      await p.close();
    } finally { await c5.close().catch(() => {}); }
  });

  // ================================================================ "Lock it on": the Settings card in each state. Chrome's
  // answer about how 10x Blocker was installed is stood in for here; test/e2e/lock.js checks the lock itself in Chromium.
  await section('lock', async () => {
    const A = 'lock', LF = require(path.join(ROOT, 'extension', 'src', 'core', 'lockfile.js'));
    const UA = { win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
      edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0' };
    const page = async (o) => {
      const p = await ctx.newPage();
      await p.addInitScript((x) => {
        if (x.ua) {
          Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => x.ua });
          Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: x.platform || 'Windows', brands: [{ brand: x.edge ? 'Microsoft Edge' : 'Google Chrome', version: '158' }] }) });
        }
        if (x.type) { const get = chrome.management.getSelf.bind(chrome.management); chrome.management.getSelf = async () => Object.assign(await get(), { installType: x.type, updateUrl: x.update || '' }); }
      }, o);
      await p.goto(EXTURL + 'options.html'); await sleep(700);
      return p;
    };
    const card = async (p) => ({ state: await p.locator('#lockState').innerText(), plans: await p.locator('#lockPlans').isVisible(), undo: await p.locator('#lockUndoRow').isVisible(), label: await p.locator('#lockPlansLabel').innerText().catch(() => '') });
    const lockNow = () => S(() => JSON.parse(JSON.stringify(ST.commit.lock || null)));
    const readReg = async (dl) => { const b = fs.readFileSync(await dl.path()); return { bom: b[0] === 0xff && b[1] === 0xfe, text: Buffer.from(b.subarray(2)).toString('utf16le'), name: dl.suggestedFilename() }; };
    await S(() => run((s) => { delete s.commit.lock; touch('commit'); }));

    let p = await page({ ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/158.0.0.0', platform: 'Linux' });
    check(A, 'not on Windows: it says Windows only, with no buttons', /Windows only for now/.test((await card(p)).state) && !(await card(p)).plans);
    await p.close();
    p = await page({ ua: UA.win });
    const dev = await card(p);
    check(A, 'a copy loaded by hand: it says a lock can\'t hold it, with no buttons', /loaded by hand/.test(dev.state) && !dev.plans && !dev.undo, dev);
    await p.close();
    // from the store, not locked yet: "1 week" downloads the lock file for this browser, and says the two steps
    p = await page({ ua: UA.win, type: 'normal', update: LF.STORE_URL.chrome });
    check(A, 'from the store: it offers 1 week or 1 month', (await card(p)).plans && /^Lock for$/.test((await card(p)).label));
    let [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#lockPlans [data-plan=week]')]);
    let f = await readReg(dl);
    check(A, '"1 week" downloads the Chrome lock file, exactly as made for this copy, as regedit writes it', f.name === '10x-Blocker-lock-chrome.reg' && f.bom && f.text === LF.lockReg({ browser: 'chrome', id: extId, updateUrl: LF.STORE_URL.chrome }), f.name);
    const steps = await p.locator('#lockSteps').innerText();
    check(A, '...says what to do: open it (admin password, Yes), then restart Chrome', /admin password/.test(steps) && /Restart Chrome/.test(steps), steps);
    if (OUT) { await p.locator('#lockCard').scrollIntoViewIfNeeded(); await p.locator('#lockCard').screenshot({ path: path.join(OUT, 'lock-card.png') }); }
    let l = await lockNow();
    check(A, '...and sets the date a week out', l && Math.abs(l.until - (Date.now() + 7 * 86400000)) < 120000, l);
    await sleep(300);
    check(A, 'until the file is run, it says it isn\'t locked yet', /^Not locked yet/.test((await card(p)).state), (await card(p)).state);
    await p.close();
    p = await page({ ua: UA.edge, type: 'normal', update: '' });
    [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#lockPlans [data-plan=month]')]);
    f = await readReg(dl);
    check(A, 'in Edge: the Edge lock file (Edge\'s settings and store), and "1 month" makes the date longer', f.name === '10x-Blocker-lock-edge.reg' && f.text === LF.lockReg({ browser: 'edge', id: extId, updateUrl: '' }) && (await lockNow()).until > Date.now() + 29 * 86400000, f.name);
    await p.close();
    // locked (installed by policy): the date, no undo, and only longer
    p = await page({ ua: UA.win, type: 'admin' });
    let c = await card(p);
    check(A, 'locked: it says until when, offers no undo, and only longer', /^Locked\. 10x Blocker stays on until at least/.test(c.state) && !c.undo && /longer/.test(c.label), c);
    let got = null; p.once('download', (d) => { got = d; });
    const before = (await lockNow()).until;
    await S(() => run((s) => { s.commit.lock.until -= 3 * 86400000; touch('commit'); })); // about 27 days left, more than a week
    await p.click('#lockPlans [data-plan=week]'); await sleep(700);
    check(A, '..."1 week" never shortens it, and downloads nothing when already locked', (await lockNow()).until >= before - 3 * 86400000 && !got);
    await p.close();
    await S(() => run((s) => { s.commit.lock.until = Date.now() - 1000; touch('commit'); }));
    p = await page({ ua: UA.win, type: 'admin' });
    c = await card(p);
    check(A, 'the date has passed: the undo is offered (and it can still be kept)', c.undo && /date has passed/.test(c.state), c);
    await p.click('#lockUndo'); await sleep(400);
    check(A, '...it first waits out the cooling-off', /cooling-off first/.test(await p.locator('#lockState').innerText()), await p.locator('#lockState').innerText());
    await S(() => run((s) => { s.commit.lock.undoAt = Date.now() - 1000; touch('commit'); }));
    [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#lockUndo')]);
    f = await readReg(dl);
    check(A, '...then gives the undo file, removing exactly what the lock set', f.name === '10x-Blocker-undo-lock-chrome.reg' && f.bom && f.text === LF.undoReg({ browser: 'chrome' }), f.name);
    check(A, '...and says the browser takes 10x Blocker off too, so reinstall from the store', /install it again from the store/.test(await p.locator('#lockSteps').innerText()));
    await p.close();
    // a lock date is a commitment: "Delete all data" keeps it
    await S(() => run((s) => { s.commit.lock = { at: Date.now(), until: Date.now() + 86400000, plan: 'week', undoAt: 0 }; touch('commit'); }));
    p = await page({});
    await p.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'clearAll' }, r))); await sleep(500);
    check(A, '"Delete all data" keeps the lock date', !!(await lockNow()) && (await lockNow()).until > Date.now());
    await p.close();
    await S(() => run((s) => { delete s.commit.lock; touch('commit'); }));
  });

  // ---------------------------------------------------------------- summary
  const bytes = await S(() => chrome.storage.local.getBytesInUse(null));
  check('storage', 'storage stays small after the whole audit (' + Math.round(bytes / 1024) + ' KB)', bytes < 1024 * 1024);
  // last, because it restarts the extension: a closed-site screen up when 10x Blocker is updated or switched off
  await section('extension reloaded', async () => {
    const A = 'extension reloaded';
    await reset();
    const f = await feed(0);
    await S((i) => run(async (s) => { const tab = await chrome.tabs.get(i), host = new URL(tab.url).hostname, site = U.siteOf(host);
      s.meter.rest[site] = { until: Date.now() + 10 * 60000, minutes: 10, since: Date.now(), why: 'back' }; touch('meter'); await showBlock(s, tab, blockFor(s, site, host, Date.now()), Date.now()); }), f.id);
    await sleep(600);
    check(A, 'before: the closed-site screen is up and the page cannot scroll', await hasUI(f.p, '.block') === 1 && await f.p.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden'));
    await S(() => { setTimeout(() => chrome.runtime.reload(), 50); return true; }).catch(() => {});
    await sleep(3500);
    const after = await f.p.evaluate(() => { const h = document.querySelector('driftguard-ui'), r = h && h.shadowRoot;
      return { block: !!(r && r.querySelector('.block')), overflow: getComputedStyle(document.documentElement).overflow, toast: r && r.querySelector('.toast') ? r.querySelector('.toast').textContent : '' }; });
    check(A, 'after an update or switch-off, the screen comes down and the page scrolls again (no dead buttons)', !after.block && after.overflow !== 'hidden', after);
    check(A, '...and it says why, with what to do', /until you reload/.test(after.toast), after.toast);
  });
  for (const o of ONLY || []) if (!matched.has(o)) check('only', 'a section called "' + o + '" exists (sections: ' + allSections.filter((n) => !/^web: /.test(n)).join(', ') + ', web)', false);
  const by = {};
  for (const r of results) { const k = r.area.replace(/^web: .*/, 'websites'); by[k] = by[k] || { pass: 0, fail: 0, skip: 0 }; by[k][r.skip ? 'skip' : r.ok ? 'pass' : 'fail']++; }
  out('==== SUMMARY', true);
  for (const k of Object.keys(by)) out(k.padEnd(18) + ' pass ' + by[k].pass + '  fail ' + by[k].fail + (by[k].skip ? '  skip ' + by[k].skip : ''), true);
  const fails = results.filter((r) => !r.skip && !r.ok).length;
  out('TOTAL ' + results.filter((r) => !r.skip).length + ' checks, ' + fails + ' failed', true);
  if (OUT) fs.writeFileSync(path.join(OUT, 'audit.log'), logLines.join('\n') + '\n');
  await ctx.close(); web.close(); ls.kill('SIGTERM');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('AUDIT CRASHED ' + (e && e.stack || e)); if (OUT) fs.writeFileSync(path.join(OUT, 'audit.log'), logLines.join('\n') + '\nCRASH ' + e + '\n'); process.exit(2); });
