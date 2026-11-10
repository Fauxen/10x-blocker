// 10x Blocker background service worker: scores the 5-second windows from each tab, runs the meter and the response
// map, picks and delivers nudges and blocks, learns from every answer, works out how each nudge went from what you did
// next, and (only if you chose to) syncs with the learning server. All decision logic lives in src/core and is
// unit-tested in Node.
importScripts('config.js', 'tip.js', 'src/core/util.js', 'src/core/model.js', 'src/core/nudges.js', 'src/core/policy.js', 'src/core/bandit.js',
  'src/core/learner.js', 'src/core/privacy.js', 'src/core/commit.js', 'src/core/meter.js', 'src/core/sites.js', 'src/core/migrate.js', 'src/core/lockfile.js', 'src/core/share.js');
const { Util: U, Model: M, Nudges: N, Policy: PO, Bandit: B, Learner: L, Privacy: P, Commit: K, Meter: MT, Sites: S, Migrate: MG, LockFile: LF, Share: SH } = self.DG;
const CFG = self.DG_CONFIG || {};
const VERSION = chrome.runtime.getManifest().version;
// The "Support ♥" link, set at build time: a page inside the extension that explains first and lets the person pick
// "International" or "From PK" (nobody is sent to another website by the first click), or nothing at all.
const tipUrl = () => { const t = self.DG_TIP(CFG); return t.abroad || t.pkUrl || t.qr ? chrome.runtime.getURL('support.html') : ''; };

// ------------------------------------------------------------------ state (in memory, saved to storage shortly after changes)
const KEYS = ['meter', 'learner', 'bandit', 'commit', 'bundle', 'pend', 'hist', 'outbox', 'sync', 'stats', 'fx'];
const fresh = () => ({ meter: MT.newMeter(), learner: L.newLearner(), bandit: B.newBandit(), commit: K.newCommit(), bundle: null,
  pend: [], hist: [], outbox: [], sync: {}, stats: { reasons: {}, responses: {}, byContext: {} }, fx: { after: {}, allow: {}, shieldOff: {} } });
let ST = null, loading = null;
function state() {
  if (ST) return Promise.resolve(ST);
  if (!loading) loading = chrome.storage.local.get(KEYS.concat(['settings'])).then(async (d) => {
    const s = fresh();
    for (const k of KEYS) if (d[k] !== undefined && d[k] !== null) s[k] = d[k];
    // coming from v0.x: keep the rules you had chosen (the old recordings stay in storage untouched)
    if (!d.commit && d.settings && typeof d.settings === 'object') {
      for (const k of ['limitMin', 'strictness', 'snoozeMin', 'overridesPerHour', 'useWaits']) if (k in d.settings) s.commit.settings[k] = d.settings[k];
      if ('useVideoCategory' in d.settings) s.commit.settings.youtubeHint = d.settings.useVideoCategory !== false;
      touch('commit');
    }
    s.commit.settings = K.clampSettings(s.commit.settings);
    if (!s.stats.responses) s.stats.responses = {};
    if (!s.stats.byContext) s.stats.byContext = {};
    if (!s.fx) s.fx = { after: {}, allow: {} };
    if (!s.fx.shieldOff) s.fx.shieldOff = {};
    ST = s;
    try {
      const ss = await chrome.storage.session.get(['lastWork', 'priv']);
      for (const [k, v] of Object.entries(ss.lastWork || {})) lastWork.set(Number(k), v);
      if (ss.priv && !PV) { PV = restorePriv(ss.priv); checkPrivWindows(); } // the worker was stopped while private windows were open
    } catch (e) { /* not fatal */ }
    try { await migrateV0(s); } catch (e) { console.warn('10x Blocker: could not bring in v0.4 history', e); }
    return s;
  });
  return loading;
}
let dirty = new Set(), saveTimer = null;
// (with private windows in use, their memory-only state is mirrored to session storage on the same beat: savePriv)
function touch(...keys) { keys.forEach((k) => dirty.add(k)); if (!saveTimer) saveTimer = setTimeout(flushSave, 700); if (PV) touchPriv(); }
async function flushSave() {
  saveTimer = null;
  if (!ST || !dirty.size) return;
  const o = {};
  for (const k of dirty) o[k] = ST[k];
  dirty = new Set();
  try { await chrome.storage.local.set(o); } catch (e) { console.warn('10x Blocker: save failed', e); }
}
let chain = Promise.resolve();
function run(fn) { const p = chain.then(() => state()).then(fn); chain = p.catch((e) => console.warn('10x Blocker:', e)); return p; }

// memory-only, per tab
const snaps = new Map();    // tabId -> latest scored snapshot (what an answer about "this page" refers to)
const presence = new Map(); // tabId -> { site, since }
const lastWork = new Map(); // windowId -> { tabId, title, ts }: where "Back to ..." goes
const askFor = new Map();   // tabId -> snapshot the open learning question is about
const shownBlock = new Map(); // tabId -> site whose block is on screen
// "Back to ..." must survive the service worker being stopped and restarted, so lastWork is mirrored to session
// storage (kept in memory by the browser, never written to disk, gone when the browser closes)
let lastWorkSaved = 0;
function saveLastWork(now, force) {
  if (!force && now - lastWorkSaved < 15000) return;
  lastWorkSaved = now;
  chrome.storage.session.set({ lastWork: Object.fromEntries(lastWork) }).catch(() => {});
}
// ------------------------------------------------------------------ private windows
// Private windows (InPrivate / Incognito, only if the person allowed 10x Blocker there) get the same nudges, closures
// and buttons as normal ones, run on a second set of state, PV. PV names sites, so it is never part of ST: it is not
// written to disk, never learned from, never in a report, the stats, the history or an export. It lives in memory and
// in the browser's session storage (memory as well, needed because the browser stops this worker when it is idle),
// and it is wiped when the last private window closes (the browser also clears it when it quits).
// Shared with normal windows, as plain numbers and times that name no site: the meter's level, the hour's "Keep going"
// count and breaks, a "Keep going" that is running, easing off, the day's free time, arrival-bar offers, the pause and
// the settings. A private window is neither a fresh start nor a second supply of free minutes.
const METER_SHARED = ['meter', 'lastTs', 'overrides', 'snoozeUntil', 'breaks', 'pushes', 'ease', 'easeDays'];
const COMMIT_SHARED = ['settings', 'pending', 'pause', 'free', 'offers'];
let PV = null, privTimer = null;
// the shared fields read and write the normal state's own (whatever object ST holds at the time); JSON skips them
function link(o, keys, src) {
  for (const k of keys) { delete o[k]; Object.defineProperty(o, k, { get: () => src()[k], set: (x) => { src()[k] = x; }, enumerable: false, configurable: true }); }
  return o;
}
function newPriv() {
  return { meter: link(MT.newMeter(), METER_SHARED, () => ST.meter), pend: [], fx: { after: {}, allow: {}, shieldOff: {} },
    commit: link({ intents: {} }, COMMIT_SHARED, () => ST.commit), work: new Map(), tabs: new Set(), stats: { reasons: {}, responses: {}, byContext: {}, rests: 0 } };
}
function restorePriv(d) {
  const p = newPriv();
  if (d.meter) { const m = d.meter; for (const k of METER_SHARED) delete m[k]; Object.assign(p.meter, m); }
  p.pend = Array.isArray(d.pend) ? d.pend : [];
  if (d.fx) Object.assign(p.fx, d.fx);
  if (d.intents) p.commit.intents = d.intents;
  for (const [k, w] of Object.entries(d.work || {})) p.work.set(Number(k), w);
  for (const id of Array.isArray(d.tabs) ? d.tabs : []) p.tabs.add(id);
  return p;
}
const priv = () => PV || (PV = newPriv());
function touchPriv() { if (!privTimer) privTimer = setTimeout(savePriv, 700); }
function savePriv() {
  privTimer = null;
  if (!PV) return;
  const o = { meter: PV.meter, pend: PV.pend, fx: PV.fx, intents: PV.commit.intents, work: Object.fromEntries(PV.work), tabs: Array.from(PV.tabs) };
  chrome.storage.session.set({ priv: JSON.parse(JSON.stringify(o)) }).catch(() => {});
}
function wipePriv() {
  PV = null; clearTimeout(privTimer); privTimer = null;
  chrome.storage.session.remove('priv').catch(() => {});
}
// The last private window closed: everything about them goes. Two signs, since the browser documents neither as
// covering private windows on its own: no private tab it has seen is still open (PV.tabs, kept up to date by
// tabs.onRemoved), and the browser lists no private window.
async function checkPrivWindows() {
  if (!PV) return;
  for (const id of Array.from(PV.tabs)) { try { await chrome.tabs.get(id); } catch (e) { PV.tabs.delete(id); } }
  if (!PV || PV.tabs.size) return;
  const wins = await chrome.windows.getAll().catch(() => null);
  if (wins && !wins.some((w) => w.incognito)) wipePriv();
}
chrome.windows.onRemoved.addListener(() => { checkPrivWindows(); });
// The state a handler works on for this tab: ST itself for a normal tab; for a private one, ST with its meter, nudges,
// after-effects, intents and stats swapped for PV's (the stats there are thrown away). Everything else (settings,
// what was learned, the shared model) is read from ST, and nothing a private tab does is learned.
function viewOf(s, tab) {
  if (!tab || !tab.incognito) return s;
  const P = priv(), v = Object.create(s);
  if (tab.id !== undefined) P.tabs.add(tab.id);
  Object.defineProperties(v, {
    priv: { value: true }, meter: { get: () => P.meter }, pend: { get: () => P.pend, set: (x) => { P.pend = x; } },
    fx: { get: () => P.fx }, commit: { get: () => P.commit }, stats: { get: () => P.stats }
  });
  return v;
}
const privView = () => viewOf(ST, { incognito: true });
// both sets of windows, for the housekeeping that runs over every nudge
function eachView(s, fn) { fn(s); if (PV) fn(privView()); }
// today's plain numbers from the normal windows, for a private window's ladder and budget (MT.push ctx.other)
function otherSide(now) {
  const m = ST.meter, today = m.day && m.day.key === U.dayKey(now);
  const recent = (m.nudges || []).filter((n) => now - n.ts < U.HOUR);
  return { nudges: recent.length, high: recent.filter((n) => n.level >= 2).length, driftSec: today ? m.day.driftSec : 0, rests: today ? m.day.rests || 0 : 0 };
}
function tickPriv(now) {
  if (!PV) return;
  const it = PV.commit.intents;
  for (const site of Object.keys(it)) if (it[site].until + U.HOUR < now) delete it[site];
}

// pending changes that came due: settings apply inside Commit; a delayed "forget this site" or "reset what it
// learned" is carried out here, and a change to the picture shield reaches the open tabs at once
function tickCommit(s, now) {
  const applied = K.tick(s.commit, now);
  for (const k of applied) {
    if (k.startsWith('forget:')) { L.forgetSite(s.learner, k.slice(7)); touch('learner'); }
    if (k === 'reset') { s.learner = L.newLearner(); s.bandit = B.newBandit(); touch('learner', 'bandit'); }
  }
  if (applied.length) touch('commit');
  if (applied.some((k) => k === 'shieldAdult' || k === 'blurList')) broadcastShield(s);
}

// "In the heat of the moment": within 15 minutes of a nudge or with a site resting, or while the meter is past half
// on a feed you were just scrolling. A loosening asked for now waits at least an hour (K.HOT_MIN): this is exactly
// when loosening a rule buys time instead of reflecting a calm decision.
// A nudge or closure in a private window counts too (only this yes/no comes out of PV).
function hotNow(s, now) {
  const lim = s.commit.settings.limitMin * 60;
  for (const m of PV ? [s.meter, PV.meter] : [s.meter]) {
    if ((m.nudges || []).some((n) => now - n.ts <= 15 * U.MIN)) return true;
    if (Object.values(m.rest || {}).some((r) => r.until > now)) return true;
    if (m.lastDrift && now - m.lastDrift.ts <= 3 * U.MIN && m.meter >= lim * 0.5) return true;
  }
  return false;
}

// ------------------------------------------------------------------ the day's free time (K.freeLeft, rule-free-time)
const FREE_OUT = 'Today’s free time is used up, so there are no more breaks, and “Keep going” is 2 minutes with the typed sentence. It comes back at midnight.';
function freeLine(s, now) { const left = K.freeLeft(s.commit, now); return left > 0 ? ' Free time left today: ' + left + ' min.' : ' That was the last of today’s free time.'; }
// the break lengths still on offer: those that fit in what is left (the 5-minute one while any is left)
function breakChoices(s, now) { const left = K.freeLeft(s.commit, now); return left <= 0 ? [] : K.BREAK_CHOICES.filter((m) => m <= Math.max(5, left)); }

// ------------------------------------------------------------------ easing off, and a toast on the tab in front
const EASE_TOAST = 'Easing off for today: gentler nudges, with no waits or typing. A site you keep returning to can still close for a while. Back to normal tomorrow.';
async function toastActive(text) {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (t && /^https?:/.test(t.url || '')) sendTab(t.id, { type: 'toast', text });
}
// Pushback right after a nudge (pausing, loosening a rule): the second one today starts easing off.
function pushback(s, now) {
  const started = MT.notePushback(s.meter, now);
  touch('meter');
  if (started) toastActive(EASE_TOAST);
  return started;
}

// ------------------------------------------------------------------ right-click on the toolbar icon
// The browser's own menu there holds "Remove" and "Manage extension". A pause right above them is the smaller way out:
// quicker than switching 10x Blocker off, and still limited (two quick pauses a day, then the cooling-off). While
// paused, the icon shows "II", so a pause is never forgotten.
const MENU = 'dg-pause';
let menuShown = '';
function refreshMenu(s, now) {
  const paused = K.isPaused(s.commit, now), left = K.quickPausesLeft(s.commit, now);
  const title = paused ? 'Resume 10x Blocker now' : K.freeLeft(s.commit, now) <= 0 ? 'Pause 15 minutes (waits an hour: free time used up)'
    : left > 0 ? 'Pause 10x Blocker for 15 minutes (' + left + ' left today)' : 'Pause 15 minutes (waits for your cooling-off)';
  try { chrome.action.setBadgeText({ text: paused ? 'II' : '' }); chrome.action.setBadgeBackgroundColor({ color: '#6d28d9' }); } catch (e) { /* not fatal */ }
  if (title === menuShown) return;
  menuShown = title;
  try { chrome.contextMenus.update(MENU, { title }, () => { if (chrome.runtime.lastError) menuShown = ''; }); } catch (e) { menuShown = ''; }
}
function createMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU, title: 'Pause 10x Blocker for 15 minutes', contexts: ['action'] }, () => {
      void chrome.runtime.lastError; menuShown = '';
      state().then((s) => refreshMenu(s, Date.now())).catch(() => {});
    });
  });
}
chrome.runtime.onInstalled.addListener(createMenu);
chrome.runtime.onStartup.addListener(createMenu);
const fmtClock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function menuPause() {
  return run(async (s) => {
    const now = Date.now();
    if (K.isPaused(s.commit, now)) { K.resume(s.commit); touch('commit'); refreshMenu(s, now); toastActive('10x Blocker is back on.'); return { resumed: true }; }
    const r = await pauseNow(s, 15, now);
    toastActive(r.now ? 'Paused for 15 minutes. Pictures on adult sites stay blurred.' + freeLine(s, now) :
      (r.out ? 'Today’s free time is used up, so the pause waits an hour: it starts at ' : r.hot ? 'Asked right after a nudge, so the pause waits an hour: it starts at ' : 'Both quick pauses are used today, so this one waits out your cooling-off: it starts at ') + fmtClock(r.applyAt) + '. Cancel it from the popup.');
    return r;
  });
}
chrome.contextMenus.onClicked.addListener((info) => { if (info.menuItemId === MENU) menuPause(); });

// One pause, from the popup or the icon's menu. Pausing right after a nudge is pushback against it.
async function pauseNow(s, minutes, now) {
  const r = K.requestPause(s.commit, minutes, now, { hot: hotNow(s, now) });
  const recent = recentPend(s, now);
  for (const x of recent) x.paused = true;
  touch('commit', 'pend');
  if (recent.length) r.easing = pushback(s, now);
  if (K.isPaused(s.commit, now)) { // take down what is on screen now, not on the next reload
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
    for (const t of tabs) sendTab(t.id, { type: 'clear' });
    shownBlock.clear();
  }
  refreshMenu(s, now);
  return r;
}

// ------------------------------------------------------------------ the picture shield (shield.js does the blurring)
// "Show them" in a private tab is remembered in PV only.
const shieldCfg = (s, host, tab) => ({ adult: !!s.commit.settings.shieldAdult, blurList: s.commit.settings.blurList || [],
  offUntil: ((tab && tab.incognito ? (PV ? PV.fx.shieldOff : {}) : s.fx.shieldOff) || {})[K.bareHost(host)] || 0 });
async function shieldInfo(s, tab, now) {
  const back = await backTarget(tab, now);
  return { backTitle: back ? back.title : '', snoozeMin: MT.keepMinutes(s.commit.settings, { freeOut: K.freeLeft(s.commit, now) <= 0 }), overridesLeft: MT.overridesLeft(s.meter, s.commit.settings) };
}
async function broadcastShield(s) {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  const now = Date.now();
  for (const t of tabs) sendTab(t.id, { type: 'shield', cfg: shieldCfg(s, U.hostOf(t.url || ''), t), info: await shieldInfo(s, t, now) });
}

// ------------------------------------------------------------------ the goodbye page
// If the extension is removed, the browser opens the learning server's goodbye page: only with a server, and only when
// learning with others is on ("Only on this device" promises no network connection at all). The address carries the
// version and roughly how long it was installed, nothing else; the page asks why, in one tap.
let uninstallSet = null;
function updateUninstall(s, now) {
  const url = s.commit.settings.learning !== 'off' ? serverUrl(s) : '';
  const days = (now - (s.sync.installedAt || s.sync.onboarded || now)) / U.DAY;
  const u = url ? url + '/bye?v=' + encodeURIComponent(VERSION) + '&d=' + (days < 1 ? 0 : days < 7 ? 1 : days < 30 ? 7 : 30) : '';
  if (u === uninstallSet) return;
  uninstallSet = u;
  try { const p = chrome.runtime.setUninstallURL(u); if (p && p.catch) p.catch(() => { uninstallSet = null; }); } catch (e) { uninstallSet = null; }
}

const sendTab = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => null);
// "Close this tab" never quits the browser: on the last tab of a window, a new tab is opened first
async function closeTab(tabId) {
  try {
    const t = await chrome.tabs.get(tabId);
    if ((await chrome.tabs.query({ windowId: t.windowId })).length <= 1) await chrome.tabs.create({ windowId: t.windowId, active: true });
    await chrome.tabs.remove(tabId);
  } catch (e) { /* already gone */ }
}
const currentModel = (s) => (s.bundle && s.bundle.model) || M.SEED;
const catalog = (s) => (s.bundle && s.bundle.catalog) || N.STARTER_CATALOG;
const serverUrl = (s) => s.commit.settings.serverUrl || CFG.DEFAULT_SERVER || '';
// the network's learned leaning for a listed site if there is one, else the day-one leaning
function priorOf(s, host, site) {
  const pr = s.bundle && s.bundle.priors;
  const i = S.idOf(host, site);
  if (pr && i >= 0 && pr[i] !== undefined) return pr[i];
  return S.dayOne(host, site);
}
const intentLogit = (it) => (it && it.kind === 'task' ? 0.3 : 0);
// Image search is a grid of pictures you can scroll for ever, so it counts as a known feed whatever the site's own
// leaning (google.com has none). "That's wrong" there takes the slow path (once a day, capped) instead of the one-tap
// one, so it can't switch nudges off for the whole of google.com. (User, 10 Nov 2026.)
const IMG_PRIOR = 0.8;
function imageSearch(url) {
  try {
    const u = new URL(url), h = u.hostname.toLowerCase().replace(/^www\./, ''), q = u.searchParams;
    if (/^google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(h)) return u.pathname === '/search' && (q.get('tbm') === 'isch' || q.get('udm') === '2');
    if (h === 'bing.com') return u.pathname.startsWith('/images');
    if (h === 'duckduckgo.com') return q.get('ia') === 'images' || q.has('iax');
    if (h === 'images.search.yahoo.com') return true;
    if (/^yandex\.[a-z.]+$/.test(h)) return u.pathname.startsWith('/images');
  } catch (e) { /* not a web address */ }
  return false;
}
function example(s, snap) {
  const m = currentModel(s), z = M.standardize(M.inputs(snap.f), m);
  return { z, site: snap.site, hb: snap.hb, cat: snap.cat, prior: snap.prior, intent: snap.intent, global: M.globalLogit(z, m) };
}

function risky(s, site, host) {
  return S.FEEDY.has(site) || S.dayOne(host, site) >= 0.4 || (s.learner.personal.site[site] || 0) > 0.3 || priorOf(s, host, site) > 0.3 ||
    (((s.meter.day.sites || {})[site] || {}).d || 0) > 120;
}

// keep a short daily history; site totals only for sites on the public list, and only for the last 3 days
function archiveDay(s, now) {
  const d = s.meter.day;
  if (!d || !d.key || d.key === U.dayKey(now)) return;
  if (s.hist.some((h) => h.key === d.key)) return;
  const sites = {};
  for (const site of Object.keys(d.sites || {})) if (S.idOf(site, site) >= 0) sites[site] = [Math.round(d.sites[site].d), Math.round(d.sites[site].f)];
  s.hist.push({ key: d.key, driftMin: U.round(d.driftSec / 60, 1), focusMin: U.round(d.focusSec / 60, 1), breakMin: U.round(d.breakSec / 60, 1),
    nudges: d.nudges, stops: d.stops, rests: d.rests || 0, budget: s.commit.settings.budgetMin, sites });
  s.hist = s.hist.slice(-60);
  s.hist.forEach((h, i) => { if (i < s.hist.length - 3) delete h.sites; });
  s.meter.day = MT.newDay(U.dayKey(now));
  touch('hist', 'meter');
}

// ------------------------------------------------------------------ bringing in what the v0.4 tester learned
function learnExamples(s, list, source) {
  const m = currentModel(s);
  let n = 0;
  for (const ex of list) {
    if (!ex || !ex.f || !L.LABELS[ex.label]) continue;
    const z = M.standardize(M.inputs(ex.f), m);
    L.learn(s.learner, { z, site: ex.site, hb: ex.hb, cat: s.commit.settings.youtubeHint ? ex.cat || '' : '', prior: priorOf(s, ex.host, ex.site), intent: 0, global: M.globalLogit(z, m) },
      ex.label, ex.t || Date.now(), m.version);
    n++;
  }
  touch('learner');
  return n;
}
async function migrateV0(s) {
  if (s.sync.migratedV0) return;
  const got = await chrome.storage.local.get(['meta', 'fb']);
  if (!got.fb || !Array.isArray(got.fb) || !got.fb.length) { s.sync.migratedV0 = { at: Date.now(), n: 0 }; touch('sync'); return; }
  const keys = [];
  if (got.meta) for (let i = got.meta.start || 0; i <= got.meta.chunk; i++) keys.push('w' + i);
  const chunks = keys.length ? await chrome.storage.local.get(keys) : {};
  const wins = keys.flatMap((k) => chunks[k] || []);
  const sig = MG.signature(got.fb);
  const n = learnExamples(s, MG.examples(wins, got.fb), 'storage');
  s.sync.migratedV0 = { at: Date.now(), n, sig };
  s.sync.imported = (s.sync.imported || []).concat(sig ? [sig] : []);
  touch('sync');
  // The raw v0.4 recordings were only needed for this one-time learning. A tester's can pass Chrome's 10 MB storage
  // limit, and 1.1 does not ask for unlimited storage, so they are removed; the small answer log ('fb') stays.
  if (keys.length) {
    try { await chrome.storage.local.remove(keys.concat(['meta'])); s.sync.migratedV0.freed = keys.length; } catch (e) { /* not fatal */ }
  }
}

// ------------------------------------------------------------------ windows from pages
// A site closed in a normal window stays closed in a private one (fromNormal). One closed in a private window is
// closed in private windows only: showing it in a normal window would tell anyone there what was open privately.
function blockFor(s, site, host, now) {
  const listed = K.blocked(s.commit, host);
  if (listed && !(s.fx.allow[listed] > now)) return { kind: 'list', site: listed };
  const own = MT.resting(s.meter, site, now), r = own || (s.priv ? MT.resting(ST.meter, site, now) : null);
  if (r) return { kind: 'rest', site, until: r.until, minutes: r.minutes, why: r.why || '', fromNormal: !own };
  return null;
}
async function showBlock(s, tab, b, now, rules) {
  shownBlock.set(tab.id, b.site);
  const back = await backTarget(tab, now);
  return sendTab(tab.id, { type: 'block', block: b, planText: String(s.commit.settings.plan || '').slice(0, 140), backTitle: back ? back.title : '',
    overridesLeft: MT.overridesLeft(s.meter, s.commit.settings), snoozeMin: MT.keepMinutes(s.commit.settings, { freeOut: K.freeLeft(s.commit, now) <= 0 }), rules: rules || [] });
}

function onWindow(rec, tab) {
  return run(async (s0) => {
    const now = Date.now(), s = viewOf(s0, tab); // a private tab works on PV (see viewOf)
    rec.ts = now;
    rec.site = U.siteOf(rec.host);
    archiveDay(s0, now);
    tickCommit(s0, now);
    const st = s.commit.settings;
    if (K.isPaused(s.commit, now)) { snaps.delete(tab.id); if (rec.blocked || rec.overlay || (rec.after && rec.after !== 'none')) sendTab(tab.id, { type: 'clear' }); return; }

    // your own block list comes first, and in a private window a site closed in a normal one
    const b0 = blockFor(s, rec.site, rec.host, now);
    if (b0 && b0.kind === 'list') { if (!rec.blocked) showBlock(s, tab, b0, now); return; }
    if (b0 && b0.fromNormal && !rec.chat) { if (!rec.blocked || shownBlock.get(tab.id) !== b0.site) showBlock(s, tab, b0, now); return; }

    const it = K.intentOf(s.commit, rec.site, now);
    const pr0 = priorOf(s, rec.host, rec.site);
    const ctx = { site: rec.site, hb: U.hourBucket(now), cat: st.youtubeHint ? rec.cat || '' : '', prior: imageSearch(tab.url) ? Math.max(IMG_PRIOR, pr0) : pr0, intent: intentLogit(it) };
    const m = currentModel(s), per = s.learner.personal;
    const res = MT.push(s.meter, rec, { settings: st, paused: false, intent: it, freeOut: K.freeLeft(s.commit, now) <= 0, other: s.priv ? otherSide(now) : null,
      score: (f, site) => M.score(f, Object.assign({}, ctx, { site }), m, per) });
    touch('meter');

    let pr = presence.get(tab.id);
    if (!pr || pr.site !== rec.site) { pr = { site: rec.site, since: now }; presence.set(tab.id, pr); }
    const snap = { ts: now, tabId: tab.id, host: rec.host, site: rec.site, f: res.f, cat: ctx.cat, hb: ctx.hb, prior: ctx.prior, intent: ctx.intent, p: res.p, pOwn: res.pOwn, after: rec.after || 'none', talk: !!res.talk, priv: !!s.priv };
    snaps.set(tab.id, snap);
    if (!res.ownDrift && res.p < 0.4 && res.active && !rec.overlay && !rec.blocked) {
      const w = { tabId: tab.id, title: tab.title || rec.host, site: rec.site, ts: now };
      if (s.priv) priv().work.set(tab.windowId, w); else { lastWork.set(tab.windowId, w); saveLastWork(now); }
    }
    trackOutcomes(s, rec, tab, now, res);

    if (res.block) {
      if (res.block.fresh) { s.stats.rests = (s.stats.rests || 0) + 1; touch('stats'); }
      if (!rec.blocked || shownBlock.get(tab.id) !== res.block.site) showBlock(s, tab, res.block, now, res.block.rules);
      return;
    }
    if (rec.blocked) { shownBlock.delete(tab.id); sendTab(tab.id, { type: 'unblock' }); }
    if (res.spent) {
      const p = res.spent.pid && s.pend.find((x) => x.id === res.spent.pid);
      if (p) { p.keptScrolling = true; touch('pend'); }
      sendTab(tab.id, { type: 'toast', text: res.spent.left > 0 ? 'More scrolling after the nudge, so that counted as a “Keep going” (' + res.spent.left + ' left this hour).' :
        'More scrolling after the nudge. The next one on ' + rec.site + ' will be different.' });
    }
    // the after-effect of a nudge you stayed through (colour off, or new posts blurred)
    const fx = s.fx.after[rec.site];
    if (fx) fx.seen = now; // the after-effect ends once you have been away from the site for 5 minutes
    if (fx) {
      if (fx.until <= now) { delete s.fx.after[rec.site]; touch('fx'); if (rec.after) sendTab(tab.id, { type: 'after', mode: 'none' }); }
      else if (rec.after !== fx.mode) sendTab(tab.id, { type: 'after', mode: fx.mode, until: fx.until, site: rec.site });
    } else if (rec.after && rec.after !== 'none') sendTab(tab.id, { type: 'after', mode: 'none' });

    // a planned break that has ended: say so once, then stop holding the meter if it is ignored for 2 minutes
    if (it && it.kind === 'break' && K.breakOver(s.commit, rec.site, now)) {
      if (!it.announced) {
        it.announced = now; touch('commit');
        sendTab(tab.id, { type: 'breakOver', mins: it.mins, canExtend: !it.extended, planText: String(st.plan || '').slice(0, 140) });
      } else if (now - it.announced > 2 * U.MIN) { K.endBreak(s.commit, rec.site, 'ignored', now); touch('commit'); }
      return;
    }
    if (res.nudge) return deliverNudge(s, res, rec, tab, now);
    if (res.talk) return; // writing a message or reading a chat: no question in the middle of it (rule-talk)
    if (now - pr.since < 20000 && K.shouldOfferIntent(s.commit, rec.site, risky(s, rec.site, rec.host), now)) {
      K.recordOffer(s.commit, rec.site, now); touch('commit');
      sendTab(tab.id, { type: 'intentAsk', breaks: breakChoices(s, now) });
      return;
    }
    // the learning question: never in a private window
    if (!s.priv && st.askQuestions && !it && L.shouldAsk(s.learner, { p: res.p, site: rec.site, dwellSec: (now - pr.since) / 1000, videoPlaying: rec.videoSecs > 0 }, now)) {
      L.recordAsk(s.learner, rec.site, now); touch('learner');
      askFor.set(tab.id, snap);
      sendTab(tab.id, { type: 'ask' });
    }
  });
}

// Where "Back to …" goes: the last tab you did something purposeful in (this window first), within 30 minutes, but
// only if that tab still exists and is still on the same site. A tab that was closed, or has moved on to something
// else, is forgotten and the next one is tried; with none left, the big button is "Close this tab". The label is the
// tab's title as it is now, cleaned (U.cleanTitle).
// A private tab goes back only to a private tab (remembered in PV), a normal one only to a normal one.
async function liveTab(tabId, site, incognito) {
  try { const t = await chrome.tabs.get(tabId); return t && !!t.incognito === !!incognito && U.siteOf(U.hostOf(t.url || '')) === site ? t : null; } catch (e) { return null; }
}
async function backTarget(tab, now) {
  const incog = !!tab.incognito, work = incog ? (PV ? PV.work : new Map()) : lastWork, order = [];
  const save = () => { if (incog) touchPriv(); else saveLastWork(now, true); };
  if (work.has(tab.windowId)) order.push(tab.windowId);
  for (const k of work.keys()) if (k !== tab.windowId) order.push(k);
  let dropped = false;
  for (const k of order) {
    const w = work.get(k);
    if (!w || w.tabId === tab.id || now - w.ts >= 30 * U.MIN) continue;
    const t = await liveTab(w.tabId, w.site, incog);
    if (t) { if (dropped) save(); return { tabId: t.id, site: w.site, title: U.cleanTitle(t.title, w.site, 0, t.url) }; }
    work.delete(k); dropped = true;
  }
  if (dropped) save();
  return null;
}
const GONE = 'The tab it would take you back to is gone, so “Close this tab” is the way out now.';

async function deliverNudge(s, res, rec, tab, now) {
  const n = res.nudge, st = s.commit.settings, cat = catalog(s), pl = n.plan;
  let v = B.choose(s.bandit, cat, n.level, U.cryptoRandom, n.ctx.id, { excludeKinds: pl.excludeKinds, requireAfter: pl.requireAfter, excludePrimary: pl.excludePrimary });
  if (!v || !v.g) v = Object.assign({}, N.STARTER_CATALOG.variants[0], { explore: false });
  // pushback earlier today in this context: the warm voice, and nothing that waits
  if (pl.soften) v = Object.assign({}, v, { g: Object.assign({}, v.g, { tone: 'warm', delay: 0 }), explore: false, softened: true });
  const back = await backTarget(tab, now);
  let spec = N.render(v, { site: rec.site, mins: n.mins, limit: st.limitMin, scrollPx: n.scrollPx, viewportH: rec.vh, plan: st.plan, backTitle: back ? back.title : '', noBreakChip: pl.noBreakChip });
  // a break that is not allowed right now is never the big button, even if every variant left has it
  if (spec.primary === 'break' && pl.excludePrimary.indexOf('break') >= 0) spec = Object.assign({}, spec, back ? { primary: 'back', primaryLabel: 'Back to “' + back.title + '”', backTitle: back.title } : { primary: 'close', primaryLabel: 'Close this tab', backTitle: '' });
  MT.markShown(s.meter, rec.site, spec.kind, now);
  const id = now.toString(36) + Math.floor(U.cryptoRandom() * 1e9).toString(36);
  MT.watchNudge(s.meter, rec.site, id, now); // ignored while the scrolling goes on = tuned out
  s.pend.push({ id, t: now, tabId: tab.id, windowId: tab.windowId, site: rec.site, vid: v.id, g: v.g, x: !!v.explore, cv: cat.version, level: n.level,
    // a private tab's nudge keeps no snapshot: there is nothing to learn from in it
    ctx: n.ctx.id, ctxKey: n.ctx.key, rules: pl.rules, after: spec.after, primary: spec.primary, backTabId: back ? back.tabId : null, backSite: back ? back.site : '', snap: s.priv ? null : snaps.get(tab.id),
    action: null, actedAt: 0, closed: false, leftAt: 0, back10: false, paused: false, loosened: false, keptScrolling: false, movedN: 0, stayN: 0, stayDrift: 0,
    done: false, reward: null, resp: '' });
  if (s.pend.length > 40) s.pend.splice(0, s.pend.length - 40);
  touch('pend', 'meter');
  const msg = { type: 'nudge', id, level: n.level, spec, countdown: n.countdown, ackCountdown: n.ackCountdown, allowAck: n.allowAck,
    overridesLeft: n.overridesLeft, typed: n.typed, snoozeMin: MT.keepMinutes(st, { freeOut: K.freeLeft(s.commit, now) <= 0 }), ctx: n.ctx.key, rules: pl.rules,
    // on a video, "pictures or video" says nothing (it always is); the video's category is the reason worth naming
    reasons: M.reasons(res.score, { video: /^video\//.test(n.ctx.key || ''), cat: st.youtubeHint ? rec.cat || '' : '' }),
    allowWrong: !MT.wrongHidden(s.meter, rec.site, now) };
  const pp = s.pend.find((x) => x.id === id);
  if (pp && n.level >= 2) pp.msg = msg; // a dimmed nudge comes back if the page is reloaded before it is answered
  const ok = await sendTab(tab.id, msg);
  if (!ok && pp) { pp.done = true; pp.reward = null; }
}

// ------------------------------------------------------------------ what happened after a nudge
// Leaving a site after a nudge is first noted as "away"; it becomes leaving only after PO.T.leaveSec with no return.
// Otherwise a quick look at another tab would erase the tune-outs and count as a nudge that worked.
function confirmLeaves(s, now) {
  for (const p of s.pend) {
    if (p.done || p.leftAt || !p.awayAt || now - p.awayAt < PO.T.leaveSec * 1000) continue;
    p.leftAt = p.awayAt; p.awayAt = 0; MT.markLeft(s.meter, p.site, p.leftAt); touch('pend', 'meter');
  }
}
function trackOutcomes(s, rec, tab, now, res) {
  confirmLeaves(s, now);
  for (const p of s.pend) {
    if (p.done) continue;
    // back on the site before the leave was confirmed: it was a glance away, not leaving
    if (!p.leftAt && p.awayAt && rec.site === p.site) { p.awayAt = 0; touch('pend'); }
    if (p.leftAt && rec.site === p.site && now - p.leftAt >= 6 * 1000 && now - p.leftAt < 10 * U.MIN && !p.back10) { p.back10 = true; touch('pend'); }
    if (p.leftAt && rec.site !== p.site && res.ownDrift && now - p.leftAt < 5 * U.MIN) { p.movedN++; touch('pend'); }
    if (!p.leftAt && !p.awayAt && p.tabId === tab.id && rec.site !== p.site && now - p.t < 11 * U.MIN) { p.awayAt = now; touch('pend'); }
    // still on the page after answering (or not answering): did it settle, or did the feed go on?
    if (!p.leftAt && p.tabId === tab.id && rec.site === p.site && now - p.t > 10 * 1000 && now - p.t < 4 * U.MIN) {
      p.stayN++; if (res.ownDrift) p.stayDrift++;
      if (!p.action && res.ownDrift && (rec.scrollEvents || 0) > 0 && now - p.t > 45 * 1000) p.keptScrolling = p.stayDrift >= 3;
      touch('pend');
    }
  }
}
function markLeft(match, now) {
  return run((s0) => eachView(s0, (s) => {
    for (const p of s.pend) if (!p.done && !p.leftAt && !p.awayAt && now - p.t < 11 * U.MIN && match(p)) { p.awayAt = now; touch('pend'); }
  }));
}
chrome.tabs.onRemoved.addListener((tabId) => {
  const now = Date.now();
  presence.delete(tabId); snaps.delete(tabId); askFor.delete(tabId); shownBlock.delete(tabId);
  let gone = false; // a closed tab is never offered as "Back to …"
  for (const [k, w] of lastWork) if (w.tabId === tabId) { lastWork.delete(k); gone = true; }
  if (gone) saveLastWork(now, true);
  if (PV) {
    for (const [k, w] of PV.work) if (w.tabId === tabId) PV.work.delete(k);
    if (PV.tabs.delete(tabId) && !PV.tabs.size) checkPrivWindows(); // the last private tab it knew of
  }
  run((s0) => eachView(s0, (s) => { for (const p of s.pend) if (!p.done && p.tabId === tabId && !p.leftAt && now - p.t < 11 * U.MIN) { p.closed = true; p.leftAt = now; MT.markLeft(s.meter, p.site, now); touch('pend', 'meter'); } }));
});
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  let site = '';
  try { site = U.siteOf(U.hostOf((await chrome.tabs.get(tabId)).url || '')); } catch (e) { /* ignore */ }
  markLeft((p) => p.windowId === windowId && p.tabId !== tabId && site !== p.site, Date.now());
});
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (!info.url) return;
  const site = U.siteOf(U.hostOf(info.url));
  markLeft((p) => p.tabId === tabId && site !== p.site, Date.now());
});

function finalizeOutcomes(s, now) {
  confirmLeaves(s, now);
  for (const p of s.pend) {
    if (p.done || now - p.t < 11 * U.MIN) continue;
    const o = { action: p.action, latencySec: p.actedAt ? (p.actedAt - p.t) / 1000 : null, leftSec: p.leftAt ? (p.leftAt - p.t) / 1000 : null,
      back10: p.back10, movedFeed: p.movedN >= 6, keptScrolling: p.keptScrolling, settledShare: p.stayN >= 6 ? 1 - p.stayDrift / p.stayN : 0,
      paused: p.paused, loosened: p.loosened };
    const resp = PO.classify(o), reward = PO.rewardOf(resp);
    p.done = true; p.resp = resp; p.reward = reward;
    s.stats.responses[resp] = (s.stats.responses[resp] || 0) + 1;
    const bc = s.stats.byContext[p.ctxKey] || (s.stats.byContext[p.ctxKey] = {});
    bc[resp] = (bc[resp] || 0) + 1;
    if (resp === 'pushedBack') MT.markSoft(s.meter, p.site, now);
    // a private window's nudges change how that site is handled there, but are never learned from (s.stats is PV's
    // throwaway copy for them)
    if (reward !== null && !s.priv) { B.update(s.bandit, p.vid, p.ctx, reward, p.g); B.logEvent(s.bandit, { t: p.t, id: p.vid, gene: N.geneIndex(p.g), level: p.level, ctx: p.ctx, r: reward, x: !!p.x }, now); }
    touch('pend', 'bandit', 'stats', 'meter');
  }
  const before = s.pend.length;
  s.pend = s.pend.filter((p) => !p.done || now - p.t < 30 * U.MIN);
  if (s.pend.length !== before) touch('pend');
  for (const site of Object.keys(s.fx.after)) {
    const fx = s.fx.after[site];
    if (fx.until <= now || now - (fx.seen || fx.since || now) > 5 * U.MIN) { delete s.fx.after[site]; touch('fx'); }
  }
  for (const site of Object.keys(s.fx.allow)) if (s.fx.allow[site] <= now) { delete s.fx.allow[site]; touch('fx'); }
  for (const h of Object.keys(s.fx.shieldOff || {})) if (s.fx.shieldOff[h] <= now) { delete s.fx.shieldOff[h]; touch('fx'); }
}
// a nudge was answered or ignored within a few minutes: pushback (pausing 10x Blocker, loosening a setting) counts
// against it, in a private window too
function recentPend(s, now) { return s.pend.concat(PV ? PV.pend : []).filter((p) => !p.done && now - p.t < 5 * U.MIN); }

// ------------------------------------------------------------------ answers from the page
const LABEL_OF = { close: 'close', back: 'back', ack: 'ack', keep: 'keep', wrong: 'wrong' };
const AFTER_MIN = 20;
function onAction(msg, tab) {
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), p = s.pend.find((x) => x.id === msg.id);
    if (!p || p.action) return { ok: true };
    const st = s.commit.settings;
    let action = msg.action === 'nothing' ? 'close' : msg.action;
    if (action === 'back' && !p.backTabId) action = 'close';
    // "Back to …" whose tab has gone since the nudge appeared: nothing is recorded and the nudge stays up, with
    // "Close this tab" as the way out. Choosing to leave must never end with staying on the feed.
    let backTab = null;
    if (action === 'back') {
      backTab = p.backSite ? await liveTab(p.backTabId, p.backSite, !!s.priv) : await chrome.tabs.get(p.backTabId).catch(() => null);
      if (!backTab) return { ok: false, gone: true, note: GONE };
    }
    const freeOut = K.freeLeft(s.commit, now) <= 0;
    const r = MT.applyAction(s.meter, action, now, p.site, st, { latencySec: (now - p.t) / 1000, pid: p.id, fresh: /\/fresh$/.test(p.ctxKey || ''), freeOut });
    if (!r.ok) {
      if (/free time/.test(r.reason || '')) return { ok: false, note: FREE_OUT };
      if (action === 'break') return { ok: false, note: 'You have had a break from a nudge this hour, and no “Keep going” is left for another. Close the tab, or pause 10x Blocker from its menu.' };
      return { ok: false, note: /overrides/.test(r.reason) ? 'No “Keep going” left this hour. If you really need this page, pause 10x Blocker from its menu.' : 'Not available right now.' };
    }
    p.action = action; p.actedAt = now;
    // what it hands out comes out of the day's free time (rule-free-time)
    if (r.minutes) { K.spendFree(s.commit, r.minutes, now, action); touch('commit'); }
    touch('meter', 'pend');
    let learned = null;
    if (LABEL_OF[action] && p.snap) { learned = L.learn(s.learner, example(s, p.snap), LABEL_OF[action], now, currentModel(s).version); touch('learner'); }
    if (action === 'wrong') { p.done = true; p.reward = null; p.resp = 'wrong'; s.stats.responses.wrong = (s.stats.responses.wrong || 0) + 1; touch('stats'); }
    if (action === 'keep' && msg.reasonKind) { s.stats.reasons[msg.reasonKind] = (s.stats.reasons[msg.reasonKind] || 0) + 1; touch('stats'); }
    // staying after a nudge whose after-effect is on: the page changes for a while
    if ((action === 'ack' || action === 'keep') && p.after && p.after !== 'none') {
      s.fx.after[p.site] = { mode: p.after, until: now + AFTER_MIN * U.MIN, since: now }; touch('fx');
      sendTab(p.tabId, { type: 'after', mode: p.after, until: now + AFTER_MIN * U.MIN, site: p.site });
    }
    if (action === 'break') { K.startBreak(s.commit, p.site, 5, now, 'break'); touch('commit'); return { ok: true, toast: 'A 5-minute break' + (r.spent ? ' (it used a “Keep going”: one free break an hour)' : '') + '. 10x Blocker will tell you when it is up.' + freeLine(s, now) }; }
    if (action === 'close') { p.closed = true; p.leftAt = now; setTimeout(() => closeTab(p.tabId), 80); return { ok: true }; }
    if (action === 'back') {
      p.leftAt = now;
      try { await chrome.tabs.update(backTab.id, { active: true }); await chrome.windows.update(backTab.windowId, { focused: true }); }
      catch (e) { p.leftAt = 0; p.action = null; p.actedAt = 0; touch('pend'); return { ok: false, gone: true, note: GONE }; } // closed in the last instant
      maybeAskSupport(s, backTab.id, now);
      return { ok: true };
    }
    if (action === 'wrong') {
      // always learned from. It is not pushback (two taps used to buy a whole easing day), and the quiet it buys shrinks
      // when it is repeated on the same site (10, 5, then none) and comes out of the day's free time.
      // (in a private window nothing is learned, and it says so)
      const taught = learned && learned.oneTap ? ' It will not flag pages like this here again.' : '';
      const gone = MT.wrongHidden(s.meter, p.site, now) ? ' That’s twice today, so the button is gone on this site until tomorrow.' : '';
      // and a way to say what it got wrong, in 10x Blocker's own little window (never typed on the website: it can
      // watch keys), when there is a server to send it to; never in a private window
      const offer = !s.priv && !!serverUrl(s);
      if (!r.quiet) return { ok: true, offer, toast: (s.priv ? 'Noted (private windows are never learned from).' : 'Noted, and learned from.') + taught + (freeOut ? ' Today’s free time is used up, so the nudges continue.' : r.repeated ? ' Tapped again here this hour, so no more quiet.' : ' No “Keep going” left this hour, so the nudges continue.') + gone };
      return { ok: true, offer, toast: (s.priv ? 'Noted: quiet here for ' + r.minutes + ' minutes. Private windows are never learned from.' : 'Thanks, 10x Blocker learns from that. Quiet here for ' + r.minutes + ' minutes.') + taught + gone };
    }
    if (action === 'keep') return { ok: true, toast: 'Going on for ' + r.minutes + ' minutes.' + freeLine(s, now) };
    return { ok: true };
  });
}

// buttons on a rest block or a blocked site
function onBlockAction(msg, tab) {
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), st = s.commit.settings, host = U.hostOf(tab.url || ''), site = U.siteOf(host);
    const b = blockFor(s, site, host, now);
    // "Close" and "Back" do what they say even once the closed time is over (the screen then waits for a choice);
    // only "Open" or "Keep going" on a block that has ended just take the screen down
    if (msg.choice === 'close') { setTimeout(() => closeTab(tab.id), 80); return { ok: true }; }
    if (!b && msg.choice !== 'back') { shownBlock.delete(tab.id); return { ok: true, gone: true }; }
    if (msg.choice === 'back') {
      const w = await backTarget(tab, now);
      if (!w) return { ok: false, gone: true, note: GONE };
      try { const t = await chrome.tabs.update(w.tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } catch (e) { return { ok: false, gone: true, note: GONE }; }
      maybeAskSupport(s, w.tabId, now); // (never after the picture shield's "Back": no ask anywhere near adult sites)
      return { ok: true };
    }
    // "Open <site>" once the countdown is over (a closed site that has not reached zero yet stays closed)
    if (msg.choice === 'open') return { ok: false, note: 'Not quite yet: give it a few seconds.' };
    if (msg.choice === 'keep') {
      if (!(msg.reasonLen >= 8)) return { ok: false, note: 'Type “I choose to keep scrolling” first.' };
      // (a normal window's closure seen in a private one is opened on the normal meter, where it is kept)
      const r = MT.liftBlock(b.fromNormal ? s0.meter : s.meter, b.kind === 'rest' ? b.site : '', now, st, { freeOut: K.freeLeft(s.commit, now) <= 0 });
      if (!r.ok) return { ok: false, note: 'No “Keep going” left this hour. Pause 10x Blocker from its menu if you really need this page.' };
      if (b.kind === 'list') s.fx.allow[b.site] = now + r.minutes * U.MIN;
      if (msg.reasonKind) s.stats.reasons[msg.reasonKind] = (s.stats.reasons[msg.reasonKind] || 0) + 1;
      K.spendFree(s.commit, r.minutes, now, 'open');
      shownBlock.delete(tab.id);
      touch('meter', 'fx', 'stats', 'commit');
      return { ok: true, toast: 'Open for ' + r.minutes + ' minutes' + (b.kind === 'rest' ? ', then it is closed again for the rest of its time.' : '.') + freeLine(s, now) };
    }
    return { ok: false };
  });
}

// ------------------------------------------------------------------ site access taken away (user, 10 Nov 2026)
// Chrome lets anyone take 10x Blocker's access away from a site (the puzzle-piece menu, or the extensions page). Its
// page scripts then stop running there, but it still sees the tab's address. On a site that tends to become a feed,
// losing access counts as closing it: the tab goes to 10x Blocker's own page (noaccess.html), with the access back,
// "Back to …", "Close this tab", and opening it for a while for a "Keep going" with the typed sentence, like any closed
// site. Every other site is left alone (taking access away from a bank is a fair privacy choice), and so are messages
// on a feed site (rule-talk), a paused 10x Blocker, and a copy not set up yet.
const NOACCESS = chrome.runtime.getURL('noaccess.html');
// the same messaging pages as content.js's CHAT list (a unit test keeps them equal): talking is never closed
const CHAT = [
    [/(^|\.)instagram\.com$/, /^\/direct(\/|$)/], [/(^|\.)facebook\.com$/, /^\/messages(\/|$)/], [/(^|\.)messenger\.com$/, null],
    [/(^|\.)(x|twitter)\.com$/, /^\/(messages|i\/chat)(\/|$)/], [/(^|\.)reddit\.com$/, /^\/(chat|message)(\/|$)/], [/^chat\.reddit\.com$/, null],
    [/(^|\.)linkedin\.com$/, /^\/messaging(\/|$)/], [/(^|\.)tiktok\.com$/, /^\/messages(\/|$)/], [/(^|\.)snapchat\.com$/, /^\/web(\/|$)/],
    [/^web\.snapchat\.com$/, null], [/^web\.whatsapp\.com$/, null], [/^web\.telegram\.org$/, null], [/(^|\.)discord\.com$/, /^\/channels(\/|$)/],
    [/^app\.slack\.com$/, null], [/^teams\.(microsoft|live)\.com$/, null], [/^(mail|chat)\.google\.com$/, null],
    [/^outlook\.(live|office|office365)\.com$/, null], [/^web\.skype\.com$/, null], [/(^|\.)pinterest\.[a-z.]+$/, /^\/messages(\/|$)/]
  ];
function chatUrl(url) { try { const u = new URL(url), hn = u.hostname.toLowerCase(); return CHAT.some(([hr, pr]) => hr.test(hn) && (!pr || pr.test(u.pathname))); } catch (e) { return false; } }
// "tends to become a feed", the narrow way: listed feeds, a network or personal leaning, image search. Never time alone.
function feedLike(s, url) {
  const host = U.hostOf(url), site = U.siteOf(host);
  return !!site && (S.FEEDY.has(site) || priorOf(s, host, site) > 0.3 || (s.learner.personal.site[site] || 0) > 0.3 || imageSearch(url));
}
const hasAccess = (url) => chrome.permissions.contains({ origins: [new URL(url).origin + '/*'] }).catch(() => true);
async function checkAccess(tab) {
  if (!tab || !/^https?:/.test(tab.url || '') || await hasAccess(tab.url)) return;
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), site = U.siteOf(U.hostOf(tab.url));
    if (!s0.sync.onboarded || K.isPaused(s.commit, now) || chatUrl(tab.url) || !feedLike(s, tab.url)) return;
    if (((s.fx.noAccess || {})[site] || 0) > now) return; // opened for a while with a "Keep going"
    await chrome.tabs.update(tab.id, { url: NOACCESS + '?u=' + encodeURIComponent(tab.url) }).catch(() => {});
  });
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => { if (info.url || info.status === 'loading') checkAccess(tab); });
async function recheckAccess() { // access just taken away, or an open-for-a-while that ended: every tab, now
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of tabs) checkAccess(t);
}
chrome.permissions.onRemoved.addListener(() => recheckAccess());
// access given back (by the page's button, or on Chrome's own page): the tabs waiting on noaccess.html go back
chrome.permissions.onAdded.addListener(async () => {
  for (const t of await chrome.tabs.query({}).catch(() => [])) {
    if (!(t.url || '').startsWith(NOACCESS)) continue;
    const u = new URL(t.url).searchParams.get('u') || '';
    if (/^https?:/.test(u) && await hasAccess(u)) chrome.tabs.update(t.id, { url: u }).catch(() => {});
  }
});
function onNoAccess(msg, tab) {
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), st = s.commit.settings;
    const u = String(msg.u || ''), site = /^https?:/.test(u) ? U.siteOf(U.hostOf(u)) : '';
    if (msg.choice === 'info') {
      const w = await backTarget(tab, now);
      return { ok: true, site, backTitle: w ? w.title : '', overridesLeft: MT.overridesLeft(s.meter, st), snoozeMin: MT.keepMinutes(st, { freeOut: K.freeLeft(s.commit, now) <= 0 }), extId: chrome.runtime.id };
    }
    if (msg.choice === 'close') { setTimeout(() => closeTab(tab.id), 80); return { ok: true }; }
    if (msg.choice === 'back') {
      const w = await backTarget(tab, now);
      if (!w) return { ok: false, gone: true, note: GONE };
      try { const t = await chrome.tabs.update(w.tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } catch (e) { return { ok: false, gone: true, note: GONE }; }
      return { ok: true };
    }
    if (msg.choice === 'keep') { // like opening a closed site early: the typed sentence, a "Keep going", the day's free time
      if (!site) return { ok: false };
      if (!(msg.reasonLen >= 8)) return { ok: false, note: 'Type “I choose to keep scrolling” first.' };
      const r = MT.liftBlock(s.meter, '', now, st, { freeOut: K.freeLeft(s.commit, now) <= 0 });
      if (!r.ok) return { ok: false, note: 'No “Keep going” left this hour. Giving 10x Blocker its access back opens the site.' };
      (s.fx.noAccess || (s.fx.noAccess = {}))[site] = now + r.minutes * U.MIN;
      K.spendFree(s.commit, r.minutes, now, 'open');
      touch('meter', 'fx', 'commit');
      chrome.tabs.update(tab.id, { url: u }).catch(() => {});
      return { ok: true, minutes: r.minutes };
    }
    return { ok: false };
  });
}

function onIntent(msg, tab) {
  return run((s0) => {
    const s = viewOf(s0, tab), snap = snaps.get(tab.id), site = (snap && snap.site) || U.siteOf(U.hostOf(tab.url || ''));
    if (!site) return { ok: false };
    if (msg.choice === 'dismiss') return { ok: true };
    const now = Date.now();
    if (msg.choice === 'break') { // a break from the arrival bar is free time like any other
      const r = K.startBreak(s.commit, site, msg.minutes, now, 'break');
      touch('commit');
      return r.ok ? { ok: true, line: freeLine(s, now) } : { ok: false, note: FREE_OUT };
    }
    K.setIntent(s.commit, site, msg.choice, now, msg.minutes);
    touch('commit');
    return { ok: true };
  });
}

// ------------------------------------------------------------------ now and then, after a real win: is it helping?
// Only right after "Back to …" (someone chose to leave a feed, on a nudge or a closed site), on the tab they went back
// to, and only when things are going well: set up 3 days or more ago, at least 10 times they left a feed after a nudge
// (and 10 more since the last time it asked), 30 days apart (60 after "Not really"), 3 times ever, and never again once
// they say they have supported ("I already did" here, or "Don't ask me again" on the Support page: 10x Blocker can't
// see payments, so it takes their word). Just opening the Support page doesn't stop it. Never in a private window,
// while paused, while easing off, or once the day's free time is used up. The page itself says no on a chat, while
// typing, or with anything else of 10x Blocker's on screen. It is never on a nudge or a closed-site screen.
const SUP = { wins: 10, gap: 30 * U.DAY, noGap: 60 * U.DAY, max: 3, afterSetup: 3 * U.DAY };
// the link "Tell a friend" shares (src/core/share.js): known once at start-up, since how it was installed doesn't change
let SHARE = '';
chrome.management.getSelf().then((me) => { SHARE = SH.link(CFG, me); }, () => { SHARE = SH.link(CFG, null); });
const winsOf = (s) => (s.stats.responses.left || 0) + (s.stats.responses.leftLater || 0); // left within 90 s, or later
let supAsking = 0;
function supportAskDue(s, now) {
  const a = s.sync.supportAsk || {}, n = winsOf(s);
  if (s.priv || !(tipUrl() || SHARE) || !s.sync.onboarded || now - s.sync.onboarded < SUP.afterSetup) return false;
  if (a.supported || (a.times || 0) >= SUP.max || now - supAsking < 10000) return false; // (one in flight at a time)
  if (a.last && now - a.last < (a.said === 'no' ? SUP.noGap : SUP.gap)) return false;
  if (n < SUP.wins || n - (a.winsAt || 0) < SUP.wins) return false;
  return !K.isPaused(s.commit, now) && !MT.easing(s.meter, now) && K.freeLeft(s.commit, now) > 0;
}
function maybeAskSupport(s, tabId, now) {
  if (!supportAskDue(s, now)) return;
  const n = winsOf(s);
  supAsking = now;
  setTimeout(async () => { // once the tab is in front
    const r = await sendTab(tabId, { type: 'supportAsk', wins: n, tip: !!tipUrl(), share: !!SHARE });
    supAsking = 0;
    if (!r || !r.shown) return; // a chat, typing, or something else on screen: another win, another day
    run((s1) => { const a = s1.sync.supportAsk || (s1.sync.supportAsk = {}); a.times = (a.times || 0) + 1; a.last = Date.now(); a.winsAt = n; a.said = ''; touch('sync'); });
  }, 1200);
}
function onSupportAsk(msg) {
  return run(async (s) => {
    const a = s.sync.supportAsk, now = Date.now();
    if (!a || !a.last || now - a.last > 10 * U.MIN) return { ok: false }; // only an answer to an ask that was just shown
    if (msg.answer === 'yes' || msg.answer === 'no') { a.said = msg.answer; touch('sync'); }
    if (msg.answer === 'support') { const u = tipUrl(); if (u) { a.opened = now; touch('sync'); await chrome.tabs.create({ url: u }); } } // (opening it doesn't stop the asks)
    if (msg.answer === 'supported') { a.supported = now; touch('sync'); }
    if (msg.answer === 'share' && SHARE) { a.shared = now; touch('sync'); await chrome.tabs.create({ url: chrome.runtime.getURL('share.html') }); } // (sharing doesn't stop the asks either)
    return { ok: true };
  });
}

function onAsk(msg, tab) {
  return run((s) => {
    const snap = askFor.get(tab.id);
    askFor.delete(tab.id);
    // too late, or a private tab (never asked there): nothing to learn from, so no "thanks"
    if (!snap || snap.priv || (msg.answer !== 'yes' && msg.answer !== 'no')) return { ok: true, learned: false };
    L.learn(s.learner, example(s, snap), msg.answer === 'yes' ? 'askYes' : 'askNo', Date.now(), currentModel(s).version);
    touch('learner');
    return { ok: true, learned: true };
  });
}

function onBreakOver(msg, tab) {
  return run((s0) => {
    const s = viewOf(s0, tab), now = Date.now(), snap = snaps.get(tab.id), site = (snap && snap.site) || U.siteOf(U.hostOf(tab.url || ''));
    if (msg.choice === 'close') { K.endBreak(s.commit, site, 'close', now); s.meter.day.stops++; touch('commit', 'meter'); setTimeout(() => closeTab(tab.id), 80); }
    else if (msg.choice === 'extend') {
      // no free time left, or a break that already ended (its card was left alone for 2 minutes): say which
      if (K.freeLeft(s.commit, now) <= 0) return { ok: false, ended: true, note: 'Today’s free time is used up, so there are no extra minutes. It comes back at midnight.' };
      if (!K.endBreak(s.commit, site, 'extend', now)) return { ok: false, ended: true, note: 'That break has already ended, so there are no extra minutes to give.' };
      const it = s.commit.intents[site]; if (it) it.announced = 0; touch('commit');
      return { ok: true, toast: 'Two more minutes. 10x Blocker will tell you when they are up.' };
    }
    else { K.endBreak(s.commit, site, 'browse', now); touch('commit'); }
    return { ok: true };
  });
}

// a page just loaded: anything it should show right away (a block, an after-effect, the picture shield)?
function onHello(msg, tab) {
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), host = U.hostOf(tab.url || ''), site = U.siteOf(host);
    if (!site) return { ok: true };
    // the shield is not paused with the rest: it has its own way through ("Show them")
    const shield = { cfg: shieldCfg(s, host, tab), info: await shieldInfo(s, tab, now) };
    if (K.isPaused(s.commit, now)) return { ok: true, shield };
    const b = blockFor(s, site, host, now);
    if (b && !(b.kind === 'rest' && msg.chat)) { showBlock(s, tab, b, now); return { ok: true, blocked: true, shield }; } // a resting site's messages stay open
    const open = s.pend.find((p) => !p.done && !p.action && p.msg && p.tabId === tab.id && p.site === site && now - p.t < 10 * U.MIN);
    if (open) setTimeout(() => sendTab(tab.id, open.msg), 300); // reloading is not a way past a dimmed nudge
    const fx = s.fx.after[site];
    return { ok: true, after: fx && fx.until > now ? { mode: fx.mode, until: fx.until, site } : null, shield };
  });
}

// buttons on the picture shield's card
function onShieldAction(msg, tab) {
  return run(async (s0) => {
    const s = viewOf(s0, tab), now = Date.now(), st = s.commit.settings, host = U.hostOf(tab.url || '');
    if (msg.choice === 'close') { setTimeout(() => closeTab(tab.id), 80); return { ok: true }; }
    if (msg.choice === 'back') {
      const w = await backTarget(tab, now);
      if (!w) return { ok: false, gone: true, note: GONE };
      try { const t = await chrome.tabs.update(w.tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } catch (e) { return { ok: false, gone: true, note: GONE }; }
      return { ok: true };
    }
    if (msg.choice === 'show') {
      if (!(msg.reasonLen >= 8)) return { ok: false, note: 'Type “I choose to see this” first.' };
      s.meter.overrides = U.pruneTimes(s.meter.overrides || [], now - U.HOUR);
      if (MT.overridesLeft(s.meter, st) <= 0) return { ok: false, note: 'No “Keep going” left this hour, so the pictures stay blurred.' };
      s.meter.overrides.push(now);
      const mins = MT.keepMinutes(st, { freeOut: K.freeLeft(s.commit, now) <= 0 });
      s.fx.shieldOff[K.bareHost(host)] = now + mins * U.MIN; // (a private tab's goes in PV)
      K.spendFree(s.commit, mins, now, 'show'); touch('commit');
      touch('meter', 'fx');
      return { ok: true, cfg: shieldCfg(s, host, tab), toast: 'Shown for ' + mins + ' minutes, then blurred again.' + freeLine(s, now) };
    }
    return { ok: false };
  });
}

// ------------------------------------------------------------------ popup and settings
function weekOf(s, now) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const key = U.dayKey(now - i * U.DAY);
    const h = key === s.meter.day.key ? { driftMin: s.meter.day.driftSec / 60, focusMin: s.meter.day.focusSec / 60, budget: s.commit.settings.budgetMin } : s.hist.find((x) => x.key === key);
    days.push(h ? { key, used: h.driftMin + h.focusMin >= 1, under: h.driftMin <= h.budget, driftMin: U.round(h.driftMin, 1) } : { key, used: false });
  }
  return days;
}

function status(tabId) {
  return run((s) => {
    const now = Date.now(), st = s.commit.settings;
    archiveDay(s, now);
    const snap = tabId !== undefined ? snaps.get(tabId) : null;
    const d = s.meter.day;
    // the popup over a private tab reads that tab's line from PV (the day's numbers stay the normal windows')
    const v = snap && snap.priv ? privView() : s;
    const it = snap ? K.intentOf(v.commit, snap.site, now) : null;
    const h = snap && v.meter.sh ? v.meter.sh[snap.site] : null;
    const state = snap ? PO.stateOf(h, now) : '';
    const rest = snap ? MT.resting(v.meter, snap.site, now) || (v.priv ? MT.resting(s.meter, snap.site, now) : null) : null;
    return {
      version: VERSION, onboarded: !!s.sync.onboarded,
      paused: K.isPaused(s.commit, now), pauseUntil: s.commit.pause.until, pausePending: s.commit.pause.pending, quickLeft: K.quickPausesLeft(s.commit, now),
      pending: s.commit.pending,
      meter: { value: Math.round(s.meter.meter), limit: st.limitMin * 60 },
      tab: snap ? { site: snap.site, p: U.round(snap.p, 2), ago: Math.round((now - snap.ts) / 1000), state, rest: rest ? rest.until : 0, talk: !!snap.talk, priv: !!snap.priv,
        blurListed: K.blurred(s.commit, snap.host) || '', blurPending: !!(s.commit.pending.blurList && (s.commit.pending.blurList.remove || []).indexOf(K.blurred(s.commit, snap.host)) >= 0) } : null,
      intent: it ? { kind: it.kind, until: it.until, mins: it.mins } : null,
      today: { driftMin: U.round(d.driftSec / 60, 1), focusMin: U.round(d.focusSec / 60, 1), breakMin: U.round(d.breakSec / 60, 1), budgetMin: st.budgetMin, nudges: d.nudges, stops: d.stops, rests: d.rests || 0 },
      week: weekOf(s, now),
      learning: { mode: st.learning, server: !!serverUrl(s), model: currentModel(s).version, reports: s.bundle && s.bundle.stats ? s.bundle.stats.reports : 0,
        lastReport: s.sync.reportedDay || '', error: s.sync.lastError || '' },
      tipUrl: tipUrl(), blurList: st.blurList || [], shieldAdult: !!st.shieldAdult, easing: MT.easing(s.meter, now),
      free: { allowance: K.freeAllowance(s.commit), left: K.freeLeft(s.commit, now), breaks: breakChoices(s, now) },
      // a message that waited and was then refused by the server: the popup says so once
      feedbackRefused: s.sync.fbRefused ? refusedNote(s.sync.fbRefused.status) : ''
    };
  });
}

function settingsView() {
  return run((s) => {
    const cat = catalog(s);
    return {
      settings: s.commit.settings, pending: s.commit.pending, spec: K.SPEC, defaultServer: CFG.DEFAULT_SERVER || '',
      learned: L.summary(s.learner), ranking: B.ranking(s.bandit, cat).slice(0, 8),
      genes: PO.CONTEXTS.map((c) => ({ ctx: c.key, genes: B.geneSummary(s.bandit, c.id).slice(0, 4) })).filter((x) => x.genes.length),
      responses: s.stats.responses, byContext: s.stats.byContext, rests: s.stats.rests || 0,
      budget: P.budget(), cfg: { clip: P.CFG.CLIP, sigma: P.CFG.SIGMA, minExamples: P.CFG.MIN_EXAMPLES },
      model: currentModel(s), bundleAt: s.bundle ? s.bundle.at : 0, bundleRejected: s.bundle ? s.bundle.rejected || '' : '',
      priors: s.bundle && s.bundle.priors ? Object.keys(s.bundle.priors).length : 0, catalogVersion: cat.version, variants: cat.variants.length,
      network: s.bundle && s.bundle.stats ? s.bundle.stats : null, sync: s.sync, reasons: s.stats.reasons, pendingGradient: s.learner.acc.k,
      migrated: s.sync.migratedV0 || null, imported: (s.sync.importLog || []).slice(-5)
    };
  });
}

// ------------------------------------------------------------------ the learning network (optional)
// Any answer bigger than this is not from a 10x Blocker server (a real bundle is a few KB) and is not read.
const MAX_REPLY = 256 * 1024;
async function fetchJSON(url, opts) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(url, Object.assign({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl.signal }, opts || {}));
    let body = null;
    if (Number(r.headers.get('content-length') || 0) <= MAX_REPLY) {
      try { const text = await r.text(); if (text.length <= MAX_REPLY) body = JSON.parse(text); } catch (e) { /* not json */ }
    }
    return { status: r.status, body };
  } finally { clearTimeout(t); }
}
// After a failure, wait longer each time (with jitter) before trying the server again; success resets it.
function syncFailed(s, now, msg) {
  s.sync.lastError = msg;
  s.sync.fails = Math.min(20, (s.sync.fails || 0) + 1);
  s.sync.retryAt = now + U.backoffMs(s.sync.fails, U.cryptoRandom);
  touch('sync');
}
function syncWorked(s) { s.sync.fails = 0; s.sync.retryAt = 0; }

async function fetchBundle(s, url, now) {
  let r;
  try { r = await fetchJSON(url + '/v1/bundle'); } catch (e) { syncFailed(s, now, 'could not reach the learning server'); return; }
  if (r.status !== 200 || !r.body || typeof r.body !== 'object') { syncFailed(s, now, 'learning server answered ' + r.status); return; }
  syncWorked(s);
  const b = r.body, old = s.bundle || {};
  const bad = M.validateModel(b.model);
  const model = bad ? old.model || null : { schema: b.model.schema, version: b.model.version, mu: b.model.mu, sd: b.model.sd, coef: b.model.coef, intercept: b.model.intercept };
  const cat = N.validateCatalog(b.catalog) || old.catalog || null;
  const priors = {};
  if (b.priors && b.priors.sv === S.VERSION && Array.isArray(b.priors.list)) {
    for (const e of b.priors.list.slice(0, S.LIST.length)) if (Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 0 && e[0] < S.LIST.length && U.finite(e[1])) priors[e[0]] = U.clamp(e[1], -0.8, 0.8);
  }
  const stats = b.stats && typeof b.stats === 'object' ? { rounds: Number(b.stats.rounds) || 0, reports: Number(b.stats.reports) || 0 } : null;
  s.bundle = { model, catalog: cat, priors, stats, at: now, rejected: bad || '' };
  if (model && s.learner.acc.model !== model.version) { L.resetGradient(s.learner, model.version); touch('learner'); }
  s.sync.bundleAt = now; s.sync.wantBundle = false; s.sync.lastError = bad ? 'ignored a model from the server (' + bad + ')' : '';
  touch('bundle', 'sync');
}

function siteCategory(h) {
  return (i) => {
    const v = h && h.sites && h.sites[S.LIST[i]];
    if (!v || v[0] + v[1] < 180) return 0;
    return v[0] > v[1] ? 2 : 1;
  };
}

// A report is built once (all its noise drawn once) and then sent as it is, however often sending has to be tried
// again. Rebuilding it on every retry would hand a server that keeps failing many independently noised copies, and
// averaging those would wash the noise out. The answers it covers are taken out of the running gradient when it is
// built, so they are never in two reports.
async function sendReport(s, url, day, now) {
  let pend = s.sync.pending;
  if (!pend || pend.day !== day) {
    const h = s.hist.find((x) => x.key === day);
    const rep = P.buildReport({
      gradient: L.meanGradient(s.learner, P.CFG.MIN_EXAMPLES), examples: s.learner.acc.k,
      siteCount: S.LIST.length, siteVersion: S.VERSION, siteCategoryOf: siteCategory(h),
      events: B.eventsOn(s.bandit, day), client: VERSION
    });
    const err = P.validateReport(rep, { siteCount: S.LIST.length });
    if (err) { s.sync.lastError = 'report failed its own check (' + err + ')'; touch('sync'); return; }
    if (rep.g) { L.resetGradient(s.learner, currentModel(s).version); touch('learner'); } // too few answers: they wait for the next report
    pend = s.sync.pending = { day, payload: rep, built: now };
    s.outbox.push({ t: now, url, day, payload: rep, lines: P.describe(rep, S.LIST), attempts: [], status: null, reply: null });
    s.outbox = s.outbox.slice(-30);
    touch('sync', 'outbox');
  }
  const entry = s.outbox.slice().reverse().find((o) => o.day === day && o.payload === pend.payload) ||
    s.outbox.slice().reverse().find((o) => o.day === day && JSON.stringify(o.payload) === JSON.stringify(pend.payload));
  let r;
  try { r = await fetchJSON(url + '/v1/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pend.payload) }); }
  catch (e) { r = { status: 0, body: null }; } // no answer: the server may still have received it, which is why the same bytes go next time
  if (entry) { entry.attempts = (entry.attempts || []).concat([{ t: now, status: r.status }]).slice(-20); entry.status = r.status; entry.reply = r.body; entry.url = url; }
  touch('outbox');
  if (r.status >= 200 && r.status < 500) { // delivered, or refused for good: either way, not sent again
    s.sync.reportedDay = day; s.sync.pending = null; syncWorked(s);
    if (r.status === 200) {
      if (r.body && Number.isInteger(r.body.model) && r.body.model !== currentModel(s).version) s.sync.wantBundle = true;
      s.sync.lastError = '';
    } else s.sync.lastError = 'the server refused the report (' + r.status + ')';
  } else syncFailed(s, now, r.status ? 'the learning server had a problem (' + r.status + ')' : 'could not reach the learning server');
  touch('sync');
}

async function syncTick(s, now, force) {
  const st = s.commit.settings, url = serverUrl(s);
  if (st.learning === 'off' || !url) return;
  if (!force && s.sync.retryAt && now < s.sync.retryAt) return; // backing off after a failure
  if (force || s.sync.wantBundle || !s.sync.bundleAt || now - s.sync.bundleAt > 6 * U.HOUR) await fetchBundle(s, url, now);
  if (st.learning !== 'share') return;
  const day = U.dayKey(now - U.DAY); // one report per day, about the answers since the last one, sent at a random time
  if (s.sync.reportedDay === day) return;
  if (s.sync.pending && s.sync.pending.day !== day) s.sync.pending = null; // an older day's report that never got through is dropped
  if (s.sync.nextFor !== day) { s.sync.nextFor = day; s.sync.nextAt = now + Math.floor(U.cryptoRandom() * 3 * U.HOUR); touch('sync'); }
  if (!force && now < s.sync.nextAt) return;
  await sendReport(s, url, day, now);
}

// ------------------------------------------------------------------ feedback from the popup
// Sent only when the person presses send, whether or not learning with others is on. It carries the text and the
// extension version, nothing else. Messages that cannot be delivered yet wait (at most 10) and are retried with the
// same backoff as reports.
const FEEDBACK_MAX = 1000;
async function flushFeedback(s, now) {
  const q = s.sync.feedback || [], url = serverUrl(s), refused = [];
  if (!q.length || !url) return refused;
  while (q.length) {
    let r;
    try { r = await fetchJSON(url + '/v1/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: q[0].text, ver: VERSION }) }); }
    catch (e) { r = { status: 0 }; }
    if (r.status === 0 || r.status === 429 || r.status >= 500) { // try again later
      s.sync.fbFails = Math.min(20, (s.sync.fbFails || 0) + 1);
      s.sync.fbRetryAt = now + U.backoffMs(s.sync.fbFails, U.cryptoRandom);
      break;
    }
    const item = q.shift(); s.sync.fbFails = 0; s.sync.fbRetryAt = 0; // delivered, or refused for good
    // refused for good (a wrong server address answers 404, for example): never reported as "sent"
    if (r.status < 200 || r.status >= 300) { refused.push(item); s.sync.fbRefused = { status: r.status, at: now }; }
  }
  s.sync.feedback = q;
  touch('sync');
  return refused;
}
const refusedNote = (status) => 'Not sent: the server answered ' + status + ' instead of taking it. Check the learning server address in Settings.';

// ------------------------------------------------------------------ messages
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !msg.type) return;
  const tab = sender.tab;
  const fromPage = !!tab && /^https?:/.test(sender.url || tab.url || '');
  let p = null;
  switch (msg.type) {
    case 'win': if (fromPage && msg.rec) onWindow(msg.rec, tab); return;
    case 'hello': if (fromPage) p = onHello(msg, tab); break;
    case 'action': if (fromPage) p = onAction(msg, tab); break;
    case 'blockAction': if (fromPage) p = onBlockAction(msg, tab); break;
    case 'intent': if (fromPage) p = onIntent(msg, tab); break;
    case 'ask': if (fromPage) p = onAsk(msg, tab); break;
    case 'supportAsk': if (fromPage && !tab.incognito) p = onSupportAsk(msg); break;
    case 'wrongNote': // "Tell us what it got wrong": a small 10x Blocker window, so the typing never happens on the website
      if (fromPage && !tab.incognito) p = chrome.windows.create({ url: chrome.runtime.getURL('feedback.html'), type: 'popup', width: 460, height: 400, focused: true }).then(() => ({ ok: true }), () => ({ ok: false }));
      break;
    case 'breakOver': if (fromPage) p = onBreakOver(msg, tab); break;
    case 'shieldAction': if (fromPage) p = onShieldAction(msg, tab); break;
  }
  if (!p && !fromPage) {
    // extension pages only (popup, settings, onboarding, transparency)
    if (sender.id !== chrome.runtime.id || (sender.url && !sender.url.startsWith(chrome.runtime.getURL('')))) return;
    switch (msg.type) {
      case 'noaccess': if (sender.tab && (sender.url || '').startsWith(NOACCESS)) p = onNoAccess(msg, sender.tab); break;
      // "Lock it on" (src/core/lockfile.js): the date is a commitment like the others. Longer is instant, it is never
      // shortened, and the undo file is given only after the date and then the cooling-off. Running the files is the
      // person's own step, with the Windows admin password.
      case 'lock:get': p = run((s) => ({ ok: true, lock: s.commit.lock || null, now: Date.now(), cooloffMin: s.commit.settings.cooloffMin })); break;
      case 'lock:start': p = run((s) => {
        const days = LF.PLANS[msg.plan], now = Date.now(), l = s.commit.lock || {};
        if (!days) return { ok: false };
        s.commit.lock = { at: l.at || now, until: Math.max(l.until || 0, now + days * U.DAY), plan: msg.plan, undoAt: 0 };
        touch('commit'); return { ok: true, lock: s.commit.lock };
      }); break;
      case 'lock:undo': p = run((s) => {
        const now = Date.now(), l = s.commit.lock || { at: 0, until: 0 };
        if ((l.until || 0) > now) return { ok: false, until: l.until };
        if (!l.undoAt) { l.undoAt = now + Math.max(1, s.commit.settings.cooloffMin || 10) * U.MIN; s.commit.lock = l; touch('commit'); }
        return { ok: l.undoAt <= now, undoAt: l.undoAt };
      }); break;
      case 'supported': p = run((s) => { const a = s.sync.supportAsk || (s.sync.supportAsk = {}); a.supported = Date.now(); touch('sync'); return { ok: true }; }); break; // "Don't ask me again" on the Support page
      case 'status': p = status(msg.tabId); break;
      case 'settings:get': p = settingsView(); break;
      case 'settings:set': p = run((s) => {
        const now = Date.now(), patch = msg.patch || {}, before = Object.assign({}, s.commit.settings);
        const r = K.propose(s.commit, patch, now, { hot: hotNow(s, now) });
        // loosening a rule within a few minutes of a nudge is pushback against it
        if (Object.keys(patch).some((k) => K.SPEC[k] && K.isLaxer(k, before[k], K.sanitize(k, patch[k])))) {
          const recent = recentPend(s, now);
          for (const x of recent) { x.loosened = true; touch('pend'); }
          if (recent.length) r.easing = pushback(s, now);
        }
        if ('learning' in patch || 'serverUrl' in patch) { s.sync.wantBundle = true; updateUninstall(s, now); }
        if (r.applied.some((k) => k === 'shieldAdult' || k === 'blurList')) broadcastShield(s);
        touch('commit', 'sync'); return r;
      }); break;
      case 'blurSite': p = run(async (s) => {
        // the popup's one tap: blur the pictures on the site of this tab (instant), or ask to stop (waits like any loosening)
        let t = null; try { t = await chrome.tabs.get(msg.tabId); } catch (e) { return { ok: false, note: 'Open the site first.' }; }
        const host = U.hostOf(t.url || ''), site = U.siteOf(host), now = Date.now();
        if (!site || !/^https?:/.test(t.url || '')) return { ok: false, note: 'This only works on web pages.' };
        const list = s.commit.settings.blurList || [], on = K.blurred(s.commit, host);
        const r = K.propose(s.commit, { blurList: msg.on ? list.concat([site]) : list.filter((x) => x !== on) }, now, { hot: hotNow(s, now) });
        touch('commit');
        if (r.applied.length) broadcastShield(s);
        return { ok: true, applied: r.applied.length > 0, delayed: r.delayed[0] || null, site: msg.on ? site : on };
      }); break;
      case 'settings:cancel': p = run((s) => { K.cancel(s.commit, msg.key); touch('commit'); return { ok: true }; }); break;
      case 'onboard': p = run((s) => {
        const now = Date.now();
        // The setup page applies everything at once only the first time (and for half an hour after, to fix a choice).
        // Opened again later, it would be a way round the cooling-off, so then it goes through it like Settings.
        if (s.sync.onboarded && now - s.sync.onboarded > 30 * U.MIN) {
          const r = K.propose(s.commit, msg.patch || {}, now, { hot: hotNow(s, now) });
          s.sync.wantBundle = true; updateUninstall(s, now); touch('commit', 'sync');
          return { ok: true, again: true, applied: r.applied, delayed: r.delayed };
        }
        for (const k of Object.keys(msg.patch || {})) if (K.SPEC[k]) s.commit.settings[k] = K.sanitize(k, msg.patch[k]);
        const first = !s.sync.onboarded; // the one time the "All set" screen mentions support: it never asks twice
        if (first) s.sync.onboarded = now;
        s.sync.wantBundle = true; updateUninstall(s, now); touch('commit', 'sync'); broadcastShield(s);
        return { ok: true, tipUrl: first ? tipUrl() : '' };
      }); break;
      case 'label': p = run((s) => {
        const snap = snaps.get(msg.tabId);
        if (snap && snap.priv) return { ok: false, note: 'Private windows are never learned from, so this is not noted. The nudges there still work as usual.' };
        // it learns from how the page looked in the last few seconds, which arrive every 5 seconds while you are on it
        if (!snap || Date.now() - snap.ts > 3 * U.MIN) return { ok: false, note: 'Give it 5 seconds on this page, then tap it again: it learns from how the page looked just now.' };
        // One answer per look at the page, and a few a day: tapping "I'm focused" again and again on a feed used to
        // teach it, tap by tap, that feeds are fine (learner.js also limits excusing a known feed to once a day).
        const now = Date.now(), day = U.dayKey(now), lim = s.learner.labels && s.learner.labels.day === day ? s.learner.labels : (s.learner.labels = { day, n: 0, site: {} });
        if (snap.labelled) return { ok: false, note: 'Already noted for this page. Give it a little while before telling it again.' };
        if (lim.n >= 8 || (lim.site[snap.site] || 0) >= 2) return { ok: false, note: 'That is enough answers about this for today. It keeps learning from what you do on the nudges.' };
        snap.labelled = now; lim.n++; lim.site[snap.site] = (lim.site[snap.site] || 0) + 1;
        L.learn(s.learner, example(s, snap), msg.label === 'drifting' ? 'drifting' : 'focused', now, currentModel(s).version);
        if (msg.label === 'drifting') s.meter.meter = Math.max(s.meter.meter, s.commit.settings.limitMin * 60 * 0.8);
        touch('learner', 'meter');
        return { ok: true };
      }); break;
      case 'pause': p = run((s) => pauseNow(s, msg.minutes, Date.now())); break;
      case 'resume': p = run((s) => { K.resume(s.commit); touch('commit'); refreshMenu(s, Date.now()); return { ok: true }; }); break;
      case 'breakHere': p = run(async (s0) => {
        // the site comes from the tab itself, so a break can be planned the moment a page opens
        let t = null; try { t = await chrome.tabs.get(msg.tabId); } catch (e) { /* gone */ }
        const site = t && /^https?:/.test(t.url || '') ? U.siteOf(U.hostOf(t.url)) : '';
        if (!site) return { ok: false, note: 'Open the page you want the break on first.' };
        const s = viewOf(s0, t); // a private tab's break is kept in PV
        // free time like any other way out: this button used to be pressable again and again with no limit at all
        const now = Date.now(), want = Number(msg.minutes) || 5;
        if (breakChoices(s, now).indexOf(want) < 0) return { ok: false, note: K.freeLeft(s.commit, now) > 0 ? 'Only ' + K.freeLeft(s.commit, now) + ' min of free time left today: pick a shorter break.' : FREE_OUT };
        const r = K.startBreak(s.commit, site, want, now, 'break'); touch('commit');
        return r.ok ? { ok: true, line: freeLine(s, now) } : { ok: false, note: FREE_OUT };
      }); break;
      case 'forgetSite': p = run((s) => {
        const site = String(msg.site || ''), off = s.learner.personal.site[site] || 0;
        if (off > 0) { // a site it learned you drift on: forgetting it is laxer, so it waits like a setting
          const at = K.proposeForget(s.commit, site, Date.now(), { hot: hotNow(s, Date.now()) });
          touch('commit');
          if (at) return { ok: true, delayed: at };
        }
        L.forgetSite(s.learner, site); touch('learner'); return { ok: true };
      }); break;
      case 'importV0': p = run((s) => {
        const sig = String(msg.sig || '');
        if (!sig || !Array.isArray(msg.examples)) return { ok: false, note: 'Those files did not look like v0.4 exports.' };
        if ((s.sync.imported || []).indexOf(sig) >= 0) return { ok: false, note: 'This history has already been learned from.' };
        const n = learnExamples(s, msg.examples.slice(0, 5000), 'file');
        s.sync.imported = (s.sync.imported || []).concat([sig]);
        s.sync.importLog = (s.sync.importLog || []).concat([{ at: Date.now(), n, sig }]).slice(-10);
        touch('sync');
        return { ok: true, n };
      }); break;
      case 'feedback': p = run(async (s) => {
        const text = String(msg.text || '').trim();
        if (!text) return { ok: false, note: 'Type something first.' };
        if (text.length > FEEDBACK_MAX) return { ok: false, note: 'That is over ' + FEEDBACK_MAX + ' characters. Please shorten it.' };
        if (!serverUrl(s)) return { ok: false, note: 'This copy of 10x Blocker has no server to send it to yet.' };
        const q = s.sync.feedback || [];
        if (q.length >= 10) return { ok: false, note: '10 messages are already waiting to be sent. Try again later.' };
        const item = { t: Date.now(), text };
        q.push(item); s.sync.feedback = q;
        const refused = await flushFeedback(s, Date.now());
        if (refused.indexOf(item) >= 0) { // said here and now, so it need not wait for the popup's next look
          const code = s.sync.fbRefused ? s.sync.fbRefused.status : 'an error';
          s.sync.fbRefused = null; touch('sync');
          return { ok: false, note: refusedNote(code) };
        }
        return { ok: true, sent: (s.sync.feedback || []).indexOf(item) < 0 };
      }); break;
      case 'fbSeen': p = run((s) => { s.sync.fbRefused = null; touch('sync'); return { ok: true }; }); break;
      case 'syncNow': p = run(async (s) => { await syncTick(s, Date.now(), true); return { ok: !s.sync.lastError, error: s.sync.lastError || '' }; }); break;
      case 'transparency': p = run((s) => ({ outbox: s.outbox.slice().reverse(), budget: P.budget(), cfg: P.CFG, bundle: s.bundle ? { at: s.bundle.at, model: s.bundle.model && s.bundle.model.version, priors: Object.keys(s.bundle.priors || {}).length, catalog: s.bundle.catalog && s.bundle.catalog.version, rejected: s.bundle.rejected } : null, mode: s.commit.settings.learning, server: serverUrl(s), pendingGradient: s.learner.acc.k })); break;
      case 'export': p = run((s) => JSON.parse(JSON.stringify(Object.assign({ exported: new Date().toISOString(), version: VERSION }, s)))); break;
      case 'clearLearning': p = run((s) => {
        // forgetting every site you drift on is the biggest loosening there is, so it waits like one ("Delete all data"
        // is the privacy button and does not wait)
        const now = Date.now(), at = K.proposeReset(s.commit, now, { hot: hotNow(s, now) });
        touch('commit');
        if (at) return { ok: true, delayed: at };
        s.learner = L.newLearner(); s.bandit = B.newBandit(); touch('learner', 'bandit'); return { ok: true };
      }); break;
      case 'clearAll': p = run(async (s) => {
        // everything 10x Blocker learned or recorded goes; what you committed to for the next minutes stays (a rest
        // that is running, the "Keep going" and quick pauses already used, changes still waiting out their
        // cooling-off), so deleting your data is never a way around them
        const keep = s.commit.settings, m = s.meter, c = s.commit;
        const carry = { rest: m.rest || {}, overrides: m.overrides || [], breaks: m.breaks || [], snoozeUntil: m.snoozeUntil || 0 };
        const pause = { until: c.pause.until, day: c.pause.day, quick: c.pause.quick, pending: c.pause.pending };
        const pending = c.pending, allow = s.fx.allow, installedAt = s.sync.installedAt, free = c.free, lock = c.lock;
        await chrome.storage.local.clear();
        ST = fresh(); ST.commit.settings = keep; ST.commit.pause = pause; ST.commit.pending = pending; ST.fx.allow = allow;
        if (lock) ST.commit.lock = lock; // a lock date is a commitment too
        if (free) ST.commit.free = free; // the day's free time already used stays used
        if (installedAt) ST.sync.installedAt = installedAt;
        Object.assign(ST.meter, carry);
        ST.sync.onboarded = Date.now(); ST.sync.migratedV0 = { at: Date.now(), n: 0, cleared: true };
        touch(...KEYS); return { ok: true };
      }); break;
    }
  }
  if (!p) return;
  p.then((r) => reply(r === undefined ? { ok: true } : r), (e) => reply({ ok: false, note: String(e && e.message || e) }));
  return true; // async reply
});

// ------------------------------------------------------------------ housekeeping
// created only if missing: re-creating it on every wake-up would push its first run back each time
chrome.alarms.get('dg-tick').then((a) => { if (!a) chrome.alarms.create('dg-tick', { periodInMinutes: 1 }); }).catch(() => chrome.alarms.create('dg-tick', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== 'dg-tick') return;
  run(async (s) => {
    const now = Date.now();
    archiveDay(s, now);
    tickCommit(s, now);
    tickPriv(now);
    eachView(s, (v) => finalizeOutcomes(v, now));
    eachView(s, (v) => { const na = v.fx.noAccess || {}; let ended = false; for (const k of Object.keys(na)) if (na[k] <= now) { delete na[k]; ended = true; } if (ended) { touch('fx'); setTimeout(recheckAccess, 0); } });
    updateUninstall(s, now);
    refreshMenu(s, now); // a pause that ended (or started after its cooling-off) shows on the icon and in its menu
    await syncTick(s, now, false);
    if ((s.sync.feedback || []).length && now >= (s.sync.fbRetryAt || 0)) await flushFeedback(s, now);
  });
});
chrome.runtime.onInstalled.addListener((d) => {
  const fromV0 = d.reason === 'update' && /^0\./.test(d.previousVersion || '');
  if (fromV0) state(); // brings in the v0.4 history right away
  if (d.reason === 'install' || fromV0) chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
  run((s) => { if (!s.sync.installedAt) { s.sync.installedAt = d.reason === 'install' ? Date.now() : (s.sync.onboarded || Date.now()); touch('sync'); } updateUninstall(s, Date.now()); });
});
state().then((s) => updateUninstall(s, Date.now())).catch(() => {});
