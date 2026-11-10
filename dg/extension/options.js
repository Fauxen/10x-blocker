const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const fmtTime = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const HINTS = {
  gentle: 'Gentle: always a small corner card. Nothing is ever blocked.',
  standard: 'Standard: a corner card first; if you keep going, the page dims until you choose, and “Keep going” waits a little longer each time.',
  strict: 'Strict: the page dims from the first nudge, and later ones ask you to type why you are continuing.'
};
const NAMES = { limitMin: 'Nudge after', strictness: 'Strictness', snoozeMin: '“Keep going” length', overridesPerHour: '“Keep going” per hour',
  budgetMin: 'Daily feed budget', useWaits: 'Repeat “Got it” waits', askIntent: 'Ask what a visit is for', cooloffMin: 'Cooling-off', blockList: 'Take off the block list',
  shieldAdult: 'Blur adult sites', blurList: 'Stop blurring pictures on' };
const HOT_NOTE = ' (asked right after a nudge, so it waits at least an hour)';
const showVal = (v) => (v === false ? 'off' : v === true ? 'on' : v);
const AFTER = { none: '', grey: ' · colour off if you stay', blur: ' · blur new posts if you stay' };
const RESP = { left: 'left', settled: 'settled', leftLater: 'left later', break: 'made it a break', cameBack: 'came straight back', movedFeed: 'moved to another feed',
  keptGoing: 'kept going', tunedOut: 'tuned it out', pushedBack: 'pushed back', wrong: '“that’s wrong”' };
const CTX = { 'feed/fresh': 'Scroll feed, fresh', 'feed/habituated': 'Scroll feed, after a tune-out', 'feed/back': 'Scroll feed, came back',
  'video/fresh': 'Video, fresh', 'video/habituated': 'Video, after a tune-out', 'video/back': 'Video, came back' };
const KIND = { card: 'Check-in card', mirror: 'Your numbers', intent: '“What did you come for?”', breath: 'One breath', future: 'Future you' };
let view = null, strict = 'standard';

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

function fill(v) {
  view = v;
  const s = v.settings;
  $('limitMin').value = s.limitMin; $('limitVal').textContent = s.limitMin;
  strict = s.strictness; paintStrict();
  $('budgetMin').value = s.budgetMin; $('cooloffMin').value = String(s.cooloffMin);
  $('snoozeMin').value = s.snoozeMin; $('overridesPerHour').value = s.overridesPerHour;
  for (const k of ['useWaits', 'askIntent', 'askQuestions', 'youtubeHint', 'shieldAdult']) $(k).checked = !!s[k];
  $('plan').value = s.plan || '';
  document.querySelectorAll('input[name=learning]').forEach((r) => { r.checked = r.value === s.learning; });
  $('serverUrl').value = s.serverUrl || '';
  $('serverUrl').placeholder = v.defaultServer || 'https://your-server.example.org';
  renderPending(); renderNet(); renderLearned(); renderBlock(); renderBlur(); renderContexts();
  const mg = v.migrated;
  $('migrated').textContent = mg && mg.n ? 'Already brought in from this browser’s v0.4 storage: ' + mg.n + ' answers (' + fmtTime(mg.at) + ').' :
    (v.imported && v.imported.length ? 'Imported: ' + v.imported.map((x) => x.n + ' answers on ' + fmtTime(x.at)).join(', ') + '.' : '');
}
// the block list and the "always blur" list work the same way: adding is instant, taking off waits out the cooling-off
function renderSiteList(key, boxId, noteId, empty) {
  const box = $(boxId); box.textContent = '';
  const list = view.settings[key] || [];
  if (!list.length) box.append(el('span', 'small muted', empty));
  for (const site of list) {
    const chip = el('span', '', site);
    const x = el('button', '', '×'); x.setAttribute('aria-label', 'Remove ' + site);
    x.addEventListener('click', async () => {
      const r = await ask({ type: 'settings:set', patch: { [key]: list.filter((y) => y !== site) } });
      const d = r && r.delayed && r.delayed[0];
      $(noteId).textContent = d ? site + ' comes off the list at ' + fmtTime(d.applyAt) + (d.hot ? HOT_NOTE : '') + '.' : site + ' removed.';
      load();
    });
    chip.append(x); box.append(chip);
  }
}
function renderBlock() { renderSiteList('blockList', 'blockChips', 'blockNote', 'Nothing blocked.'); }
function renderBlur() { renderSiteList('blurList', 'blurChips', 'blurNote', 'No sites yet.'); }
function renderContexts() {
  const box = $('byContext'); box.textContent = '';
  const bc = view.byContext || {};
  const keys = Object.keys(CTX).filter((k) => bc[k]);
  if (!keys.length) { box.append(el('div', 'small muted', 'No nudges judged yet (it takes 11 minutes after each one).')); return; }
  for (const k of keys) {
    const d = el('div'); d.append(el('b', '', CTX[k]));
    const parts = Object.entries(bc[k]).sort((a, b) => b[1] - a[1]).map(([r, n]) => (RESP[r] || r) + ' ' + n);
    d.append(document.createTextNode(parts.join(' · ')));
    const g = (view.genes || []).find((x) => x.ctx === k);
    if (g && g.genes.length) d.append(el('div', 'muted', 'Working best: ' + g.genes.slice(0, 2).map((x) => x.gene.replace(':', ' ')).join(', ')));
    box.append(d);
  }
  if (view.rests) box.append(el('div', 'muted', 'Sites closed for a while: ' + view.rests + (view.rests === 1 ? ' time.' : ' times.')));
}
function paintStrict() {
  document.querySelectorAll('#strictness button').forEach((b) => b.classList.toggle('on', b.getAttribute('data-v') === strict));
  $('strictHint').textContent = HINTS[strict];
}
function renderPending() {
  const keys = Object.keys(view.pending);
  $('pendingCard').hidden = !keys.length;
  const list = $('pendingList'); list.textContent = '';
  for (const k of keys) {
    const row = el('div', 'item'), pk = view.pending[k];
    const label = (k.startsWith('forget:') ? 'Forget what it learned about ' + k.slice(7) + ' (a site you drift on, so this waits out your cooling-off) at ' + fmtTime(pk.applyAt)
      : k === 'reset' ? 'Reset everything it learned at ' + fmtTime(pk.applyAt)
      : (NAMES[k] || k) + (k === 'blockList' || k === 'blurList' ? ': ' : ' → ') + showVal(pk.value) + ' at ' + fmtTime(pk.applyAt)) + (pk.hot ? HOT_NOTE : '');
    row.append(el('span', '', label));
    const c = el('button', '', 'Cancel');
    c.addEventListener('click', async () => { await ask({ type: 'settings:cancel', key: k }); load(); });
    row.append(c); list.appendChild(row);
  }
}
function renderNet() {
  const v = view, lines = [];
  lines.push('Model v' + v.model.version + (v.model.version === 0 ? ' (the built-in starting model)' : ' from the learning server') + '.');
  if (v.bundleAt) lines.push('Last update ' + fmtTime(v.bundleAt) + '. Site priors for ' + v.priors + ' sites. Nudge catalog v' + v.catalogVersion + ' with ' + v.variants + ' variants.');
  if (v.network) lines.push('The network has processed ' + v.network.reports + ' reports in ' + v.network.rounds + ' rounds.');
  if (v.bundleRejected) lines.push('The last model from the server was refused by this device: ' + v.bundleRejected + '.');
  if (v.sync && v.sync.lastError) lines.push('Last problem: ' + v.sync.lastError + '.');
  if (v.sync && v.sync.reportedDay) lines.push('Last report covered ' + v.sync.reportedDay + '.');
  $('netInfo').textContent = lines.join(' ');
  const b = v.budget;
  $('privInfo').textContent = 'Privacy of a daily report: the model update is clipped to length ' + v.cfg.clip + ' and gets Gaussian noise (SD ' + v.cfg.sigma * v.cfg.clip +
    ' per number), which is local differential privacy with ε ≈ ' + b.model + ' (δ = ' + b.delta + '). The one random site answer is randomised (ε = ' + b.site +
    '). Each of up to ' + b.maxNudges + ' nudge results is randomised (ε = ' + b.perNudge + ' each). No update is sent until you have given ' + v.cfg.minExamples +
    ' answers. Answers waiting for the next report: ' + v.pendingGradient + '.';
}
function renderLearned() {
  const L = view.learned;
  $('learnedSummary').textContent = L.answers ? 'Based on ' + L.answers + ' answers (taps on nudges, the popup buttons and the quick questions). Adjustments are capped, so nothing here can switch 10x Blocker off for a site.' :
    'Nothing yet. Every tap on a nudge, the popup’s “I’m drifting / I’m focused”, and the occasional quick question teaches it.';
  const sites = $('sites'); sites.textContent = '';
  if (!L.sites.length) sites.append(el('div', 'small muted', 'No site-specific adjustments yet.'));
  for (const x of L.sites.slice(0, 40)) {
    const row = el('div', 'item');
    const left = el('span');
    left.append(el('b', '', x.site + ' '), el('span', 'tag ' + (x.offset > 0 ? 'up' : 'down'), x.offset > 0 ? 'more likely a feed for you' : 'more likely fine for you'), el('span', 'small muted', ' · ' + x.n + ' answers'));
    const f = el('button', '', 'Forget');
    f.addEventListener('click', async () => { await ask({ type: 'forgetSite', site: x.site }); load(); });
    row.append(left, f); sites.appendChild(row);
  }
  $('hours').textContent = L.hours.length ? L.hours.map((h) => h.name + (h.offset > 0 ? ': drifts more' : ': drifts less')).join(' · ') : 'No pattern yet.';
  $('cats').textContent = L.cats.length ? L.cats.map((c) => c.cat + (c.offset > 0 ? ' ↑' : ' ↓') + ' (' + c.n + ')').join(' · ') : 'No YouTube answers yet.';
  const rk = $('ranking'); rk.textContent = '';
  const shown = view.ranking.filter((r) => r.shown > 0);
  if (!shown.length) rk.append(el('div', 'small muted', 'No nudges scored yet. A nudge counts as working when you leave the feed (or settle on one thing) and do not come straight back.'));
  for (const r of shown) {
    const row = el('div', 'item');
    row.append(el('span', '', KIND[r.g.kind] + ' · ' + r.g.tone + (r.g.delay ? ' · ' + r.g.delay + ' s pause' : '') + ' · big button: ' + r.g.primary + (AFTER[r.g.after] || '')),
      el('span', 'small muted', Math.round(r.mean * 100) + '% estimated · shown ' + r.shown + '×'));
    rk.appendChild(row);
  }
}

function collect() {
  const learning = (document.querySelector('input[name=learning]:checked') || {}).value || view.settings.learning;
  return { limitMin: Number($('limitMin').value), strictness: strict, budgetMin: Number($('budgetMin').value), cooloffMin: Number($('cooloffMin').value),
    snoozeMin: Number($('snoozeMin').value), overridesPerHour: Number($('overridesPerHour').value),
    useWaits: $('useWaits').checked, askIntent: $('askIntent').checked, askQuestions: $('askQuestions').checked, youtubeHint: $('youtubeHint').checked,
    shieldAdult: $('shieldAdult').checked, plan: $('plan').value, learning, serverUrl: $('serverUrl').value };
}

async function load() { const v = await ask({ type: 'settings:get' }); if (v) fill(v); }

$('limitMin').addEventListener('input', () => { $('limitVal').textContent = $('limitMin').value; });
document.querySelectorAll('#strictness button').forEach((b) => b.addEventListener('click', () => { strict = b.getAttribute('data-v'); paintStrict(); }));
// A number box left empty or outside its range used to be saved as the default or the nearest limit without a word.
// Now nothing is saved and the note says which box and what it accepts.
const NUMBERS = [['budgetMin', 'Daily feed budget'], ['snoozeMin', '“Keep going” lasts'], ['overridesPerHour', '“Keep going” allowed per hour']];
function badNumber() {
  for (const [id, name] of NUMBERS) {
    const el = $(id), v = el.value.trim(), lo = Number(el.min), hi = Number(el.max), n = Number(v);
    if (v === '' || !Number.isInteger(n) || n < lo || n > hi) { el.focus(); return name + ' must be a whole number from ' + lo + ' to ' + hi + '. Nothing was saved.'; }
  }
  return '';
}
$('save').addEventListener('click', async () => {
  const bad = badNumber();
  if (bad) { $('saveNote').textContent = bad; return; }
  const p = collect();
  if (p.serverUrl && !/^https:\/\//.test(p.serverUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(p.serverUrl)) { $('saveNote').textContent = 'The server address must start with https://'; return; }
  const r = await ask({ type: 'settings:set', patch: p });
  if (!r) { $('saveNote').textContent = 'Could not save.'; return; }
  const parts = [];
  if (r.applied.length) parts.push(r.applied.length + ' change' + (r.applied.length > 1 ? 's' : '') + ' applied');
  if (r.delayed.length) parts.push(r.delayed.map((d) => (NAMES[d.key] || d.key) + ' waits until ' + fmtTime(d.applyAt)).join(', ') + (r.delayed.some((d) => d.hot) ? HOT_NOTE : ''));
  if (r.easing) parts.push('It is easing off for the rest of today too: gentler nudges with no waits or typing, though a site you keep returning to can still close for a while');
  $('saveNote').textContent = parts.length ? parts.join('. ') + '.' : 'Nothing changed.';
  load();
});
// "Learning with others" saves itself: the Save button sits above this section, and before this, "Check now" reloaded
// the stored settings and threw away a choice that had not been saved. Learning and the server address are privacy
// settings, so they apply at once (no cooling-off). Only this section is refreshed, so unsaved edits above survive.
const okUrl = (u) => !u || /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(u);
async function saveLearning() {
  const learning = (document.querySelector('input[name=learning]:checked') || {}).value || view.settings.learning;
  const serverUrl = $('serverUrl').value.trim();
  if (!okUrl(serverUrl)) { $('syncNote').textContent = 'The server address must start with https://'; return false; }
  if (learning === view.settings.learning && serverUrl === (view.settings.serverUrl || '')) return true;
  const r = await ask({ type: 'settings:set', patch: { learning, serverUrl } });
  if (!r) { $('syncNote').textContent = 'Could not save.'; return false; }
  const v = await ask({ type: 'settings:get' });
  if (v) { view = v; document.querySelectorAll('input[name=learning]').forEach((x) => { x.checked = x.value === v.settings.learning; }); $('serverUrl').value = v.settings.serverUrl || ''; renderNet(); }
  const server = (v && (v.settings.serverUrl || v.defaultServer)) || '';
  $('syncNote').textContent = learning !== 'off' && !server ? 'Saved. Add the learning server address too.' : 'Saved.';
  return true;
}
document.querySelectorAll('input[name=learning]').forEach((x) => x.addEventListener('change', saveLearning));
$('serverUrl').addEventListener('change', saveLearning);
$('syncNow').addEventListener('click', async () => {
  if (!(await saveLearning())) return;
  $('syncNote').textContent = 'Checking…';
  const r = await ask({ type: 'syncNow' });
  $('syncNote').textContent = r && r.ok ? 'Up to date.' : 'Problem: ' + ((r && r.error) || 'learning is off or no server is set') + '.';
  const v = await ask({ type: 'settings:get' });
  if (v) { view = v; renderNet(); }
});
async function addToList(key, inputId, noteId, done) {
  const v = $(inputId).value.trim();
  if (!v) return;
  const r = await ask({ type: 'settings:set', patch: { [key]: (view.settings[key] || []).concat(v.split(/[\s,]+/)) } });
  $(noteId).textContent = r && r.applied.indexOf(key) >= 0 ? done : 'That does not look like a site name (example.com).';
  $(inputId).value = '';
  load();
}
$('blockAddBtn').addEventListener('click', () => addToList('blockList', 'blockAdd', 'blockNote', 'Blocked.'));
$('blurAddBtn').addEventListener('click', () => addToList('blurList', 'blurAdd', 'blurNote', 'Pictures there are blurred now.'));
async function readJSON(input) {
  const f = input.files && input.files[0];
  if (!f) return null;
  try { return JSON.parse(await f.text()); } catch (e) { return undefined; }
}
$('v0import').addEventListener('click', async () => {
  const note = $('v0note'), M = self.DG.Migrate;
  const wins = await readJSON($('v0win')), fb = await readJSON($('v0fb'));
  if (!wins || !fb) { note.textContent = wins === undefined || fb === undefined ? 'One of the files is not valid JSON.' : 'Pick both files first.'; return; }
  if (!M.looksLikeWindows(wins) || !M.looksLikeFeedback(fb)) { note.textContent = 'Those do not look like v0.4 exports (windows first, feedback second).'; return; }
  const ex = M.examples(wins, fb);
  if (!ex.length) { note.textContent = 'No answers in the feedback file match the windows file.'; return; }
  note.textContent = 'Learning from ' + ex.length + ' answers…';
  const r = await ask({ type: 'importV0', sig: M.signature(fb), examples: ex });
  note.textContent = r && r.ok ? 'Learned from ' + r.n + ' old answers.' : (r && r.note) || 'Could not import.';
  load();
});
// Private windows: browsers only run an extension there if you allow it on its details page. There, 10x Blocker works
// as usual from memory only (background.js, PV): nothing about private browsing is saved or learned from.
const PRIV_HOW = 'There it works as usual (nudges, sites closed for a while, blurred adult pictures, your block list), but from memory only: nothing about private browsing is saved, learned from or sent, and it is all forgotten when the last private window closes. Only plain numbers are shared with normal windows, such as the day’s free time and the “Keep going” count, so a private window is not a way round them.';
function renderPrivate() {
  const set = (ok) => {
    $('privLine').textContent = ok ? 'Allowed. ' + PRIV_HOW
      : 'Private windows (InPrivate, Incognito) are not protected yet: browsers only run an extension there if you allow it. Open the extension page and turn on “Allow in InPrivate” (Edge) or “Allow in Incognito” (Chrome). ' + PRIV_HOW;
  };
  try { chrome.extension.isAllowedIncognitoAccess((ok) => set(!!ok)); } catch (e) { set(false); }
}
renderPrivate();
window.addEventListener('focus', renderPrivate); // back from the extension page with the switch turned on
$('openExt').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }));
$('openMap').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('map.html') }));
$('openTransp').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('transparency.html') }));
$('export').addEventListener('click', async () => {
  const data = await ask({ type: 'export' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = '10x-blocker-export-' +new Date().toISOString().slice(0, 10) + '.json';
  a.click();
});
$('resetLearning').addEventListener('click', async () => {
  if (!confirm('Forget everything 10x Blocker learned about you (sites, times, nudge results)? Settings stay. This waits out your cooling-off.')) return;
  const r = await ask({ type: 'clearLearning' });
  $('saveNote').textContent = r && r.delayed ? 'It forgets everything at ' + fmtTime(r.delayed) + '. You can cancel that under “Waiting for cooling-off”.' : 'Forgotten.';
  load();
});
$('wipe').addEventListener('click', async () => { if (confirm('Delete all 10x Blocker data on this device? Settings stay.')) { await ask({ type: 'clearAll' }); load(); } });
load();

// "Lock it on" (src/core/lockfile.js). The browser tells whether 10x Blocker is installed by a policy ("admin"),
// from a store ("normal") or by hand ("development"); the store id and address are its own, read here.
const LF = (self.DG || {}).LockFile;
const IS_WIN = /Windows/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.userAgent);
const BROWSER = ((navigator.userAgentData && navigator.userAgentData.brands) || []).some((b) => /Edge/i.test(b.brand)) || /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
const BNAME = BROWSER === 'edge' ? 'Edge' : 'Chrome';
const fmtDay = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
function saveFile(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([LF.encode(text)], { type: 'application/octet-stream' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function steps(lines) { const ol = $('lockSteps'); ol.textContent = ''; for (const l of lines) { const li = document.createElement('li'); li.textContent = l; ol.appendChild(li); } ol.hidden = !lines.length; }
let lockSelf = null;
async function renderLock() {
  if (!LF) return;
  try { lockSelf = await chrome.management.getSelf(); } catch (e) { lockSelf = null; }
  const r = await ask({ type: 'lock:get' }) || {}, l = r.lock, now = r.now || Date.now();
  const type = lockSelf ? lockSelf.installType : '';
  const show = (plans, undo) => { $('lockPlans').hidden = !plans; $('lockUndoRow').hidden = !undo; };
  if (!IS_WIN) { $('lockState').textContent = 'Windows only for now.'; show(false, false); return; }
  if (type === 'admin') {
    if (l && l.until > now) {
      $('lockState').textContent = 'Locked. 10x Blocker stays on until at least ' + fmtDay(l.until) + '. The undo file is here from then, after your cooling-off. You can lock it for longer now; it never gets shorter.';
      $('lockPlansLabel').textContent = 'Lock for longer:'; show(true, false);
    } else {
      $('lockState').textContent = l ? 'Locked, and your date has passed. You can undo it, or keep it.' : '10x Blocker is installed by a policy on this computer, maybe by your workplace or school. If you set it up yourself, you can get the undo file after your cooling-off.';
      $('lockPlansLabel').textContent = 'Lock for longer:'; show(true, true);
    }
    steps([]);
    return;
  }
  if (type !== 'normal') {
    $('lockState').textContent = 'This copy was loaded by hand, so a lock can’t hold it: browsers only lock extensions from their store. It works on the copy from the Chrome Web Store or Edge Add-ons.';
    show(false, false); return;
  }
  $('lockPlansLabel').textContent = l ? 'Download the lock file again, for' : 'Lock for';
  $('lockState').textContent = l ? 'Not locked yet: run the file you downloaded, then restart ' + BNAME + '. Your date: ' + fmtDay(l.until) + '.' : '';
  show(true, false);
}
document.querySelectorAll('#lockPlans [data-plan]').forEach((b) => b.addEventListener('click', async () => {
  const r = await ask({ type: 'lock:start', plan: b.getAttribute('data-plan') });
  if (!r || !r.ok) { $('lockState').textContent = 'That didn’t work. Try again.'; return; }
  if (!lockSelf || lockSelf.installType !== 'admin') {
    saveFile('10x-Blocker-lock-' + BROWSER + '.reg', LF.lockReg({ browser: BROWSER, id: chrome.runtime.id, updateUrl: lockSelf && lockSelf.updateUrl }));
    steps(['Open the file you just downloaded. Windows asks for your admin password, then whether to add it: say Yes.',
      'Restart ' + BNAME + '. This card then says “Locked”, until ' + fmtDay(r.lock.until) + '.']);
  }
  renderLock();
}));
$('lockUndo').addEventListener('click', async () => {
  const r = await ask({ type: 'lock:undo' }) || {};
  if (r.until) { $('lockState').textContent = 'Not yet: the undo file is here from ' + fmtDay(r.until) + '.'; return; }
  if (!r.ok) { $('lockState').textContent = 'It waits out your cooling-off first: ready at ' + fmtTime(r.undoAt) + '. Come back then.'; return; }
  saveFile('10x-Blocker-undo-lock-' + BROWSER + '.reg', LF.undoReg({ browser: BROWSER }));
  steps(['Open the file you just downloaded. Windows asks for your admin password, then whether to add it: say Yes.',
    'Restart ' + BNAME + '. It takes 10x Blocker off too; install it again from the store if you want it without the lock.']);
});
renderLock();

// One small line at the very bottom, if this build has a way to pay set up: a page people open themselves, so it is
// the one place besides the popup where Support sits all the time. It opens the Support page inside the extension.
(async () => {
  const t = self.DG_TIP && self.DG_TIP(self.DG_CONFIG), tip = !!(t && (t.abroad || t.pkUrl || t.qr));
  let me = null;
  try { me = await chrome.management.getSelf(); } catch (e) { /* none */ }
  const share = !!(self.DG && self.DG.Share && self.DG.Share.link(self.DG_CONFIG, me));
  if (!tip && !share) return;
  $('tipLink').href = chrome.runtime.getURL('support.html'); $('tipLink').hidden = !tip;
  $('shareLink').href = chrome.runtime.getURL('share.html'); $('shareLink').hidden = !share;
  $('tipSep').hidden = !(tip && share);
  $('tipLine').hidden = false;
})();
