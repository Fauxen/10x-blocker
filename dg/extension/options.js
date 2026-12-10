const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const fmtTime = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const PRESET_META = {
  gentle: { label: 'Gentle', hint: 'Two corner cards an hour before dimming; closes a site after 4 tune-outs in an hour (or 3 returns).', tuneouts: 4, returns: 3 },
  standard: { label: 'Standard', hint: 'A corner card first, then dims if you carry on; closes a site after 3 tune-outs in an hour (or 2 returns).', tuneouts: 3, returns: 2 },
  strict: { label: 'Strict', hint: 'Dims from the first nudge; closes a site after 2 tune-outs in an hour (or 2 returns).', tuneouts: 2, returns: 2 }
};
function presetInfo(mode) {
  const m = PRESET_META[mode] || PRESET_META.standard;
  const p = (view && view.presets && view.presets[mode]) || { limitMin: mode === 'gentle' ? 8 : mode === 'strict' ? 3 : 5, budgetMin: mode === 'gentle' ? 45 : mode === 'strict' ? 15 : 30, snoozeMin: mode === 'strict' ? 3 : 5, overridesPerHour: mode === 'gentle' ? 3 : mode === 'strict' ? 1 : 2 };
  return {
    label: m.label,
    short: m.label + ' (' + p.limitMin + ' min nudge, ' + p.budgetMin + ' min budget)',
    hint: m.hint,
    limit: p.limitMin + ' min of scrolling',
    budget: p.budgetMin + ' min (' + p.budgetMin + ' min free time)',
    keep: p.overridesPerHour + ' an hour · ' + p.snoozeMin + (p.overridesPerHour > 1 ? ' min each' : ' min'),
    rest: '10–30 min after ' + m.tuneouts + ' tune-outs/h (or ' + m.returns + ' returns)'
  };
}
const STRICT_RANK = { gentle: 0, standard: 1, strict: 2 };
const NAMES = {
  strictness: 'Preset', cooloffMin: 'Cooling-off',
  blockList: 'Take off the block list', blurList: 'Stop blurring pictures on',
  workSites: 'Add to work sites', plan: 'Your plan'
};
const HOT_NOTE = ' (asked right after a nudge, so it waits at least an hour)';
function fmtVal(k, v) {
  if (k === 'strictness') return presetInfo(v).short;
  if (k === 'cooloffMin') return Number(v) === 1440 ? '24 hours' : Number(v) === 60 ? '1 hour' : v + ' min';
  if (k === 'plan') return v ? '“' + String(v).slice(0, 32) + (String(v).length > 32 ? '…”' : '”') : 'empty';
  return v === false ? 'off' : v === true ? 'on' : String(v);
}
const fmtChange = (k, from, to) => (NAMES[k] || k) + ': ' + fmtVal(k, from) + ' → ' + fmtVal(k, to);
function isLaxerUI(k, cur, next) {
  return k === 'strictness' && STRICT_RANK[next] < STRICT_RANK[cur];
}
let view = null, strict = 'standard', strictPicked = false;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

function fill(v, keepNote) {
  view = v;
  const s = v.settings;
  strict = s.strictness; strictPicked = false; paintStrict();
  $('plan').value = s.plan || '';
  renderPending(); renderLearned(); renderBlock(); renderBlur(); renderWork();
  if (!keepNote) previewDiff();
}
// the block list and the "always blur" list work the same way: adding is instant, taking off waits out the cooling-off
function renderSiteList(key, boxId, noteId, empty) {
  const box = $(boxId); box.textContent = '';
  const list = view.settings[key] || [];
  const removing = (view.pending && view.pending[key] && view.pending[key].remove) || [];
  if (!list.length) box.append(el('span', 'small muted', empty));
  for (const site of list) {
    const waiting = removing.indexOf(site) >= 0;
    const chip = el('span', waiting ? 'pending' : '', waiting ? site + ' (waiting)' : site);
    const x = el('button', '', '×'); x.setAttribute('aria-label', waiting ? 'Keep ' + site : 'Remove ' + site);
    x.addEventListener('click', async () => {
      if (waiting) {
        await ask({ type: 'settings:cancel', key, site });
        $(noteId).textContent = site + ' stays on the list.';
        load(true);
        return;
      }
      const r = await ask({ type: 'settings:set', patch: { [key]: list.filter((y) => y !== site && removing.indexOf(y) < 0) } });
      const d = r && r.delayed && r.delayed[0];
      $(noteId).textContent = d ? site + ' comes off the list at ' + fmtTime(d.applyAt) + (d.hot ? HOT_NOTE : '') + '.' : site + ' removed.';
      load(true);
    });
    chip.append(x); box.append(chip);
  }
}
function renderBlock() { renderSiteList('blockList', 'blockChips', 'blockNote', 'Nothing blocked.'); }
function renderBlur() { renderSiteList('blurList', 'blurChips', 'blurNote', 'No sites yet.'); }
// work sites and wrongly-flagged picture sites are the mirror image: adding waits out the cooling-off, removing is instant
function renderLaxAddList(key, boxId, noteId, empty) {
  const box = $(boxId); if (!box) return; box.textContent = '';
  const active = view.settings[key] || [];
  const pk = view.pending && view.pending[key];
  const adding = (pk && pk.add) || [];
  const bySite = (pk && pk.bySite) || {};
  if (!active.length && !adding.length) { box.append(el('span', 'small muted', empty)); return; }
  for (const site of active) {
    const chip = el('span', '', site);
    const x = el('button', '', '×'); x.setAttribute('aria-label', 'Remove ' + site);
    x.addEventListener('click', async () => {
      await ask({ type: 'settings:set', patch: { [key]: active.filter((y) => y !== site) } });
      $(noteId).textContent = site + ' removed.';
      load(true);
    });
    chip.append(x); box.append(chip);
  }
  for (const site of adding) {
    const at = bySite[site] || (pk && pk.applyAt);
    const chip = el('span', 'pending', site + (at ? ' (ready ' + fmtTime(at) + ')' : ' (waiting)'));
    const x = el('button', '', '×'); x.setAttribute('aria-label', 'Cancel ' + site);
    x.addEventListener('click', async () => {
      await ask({ type: 'settings:cancel', key, site });
      $(noteId).textContent = 'Cancelled adding ' + site + '.';
      load(true);
    });
    chip.append(x); box.append(chip);
  }
}
function renderWork() { renderLaxAddList('workSites', 'workChips', 'workNote', 'No work sites added yet.'); }
function paintStrict() {
  const ps = view && view.pending && view.pending.strictness;
  const curStrict = (view && view.settings && view.settings.strictness) || 'standard';
  document.querySelectorAll('#strictness button').forEach((b) => {
    const v = b.getAttribute('data-v'), info = presetInfo(v);
    const isWait = !!(ps && ps.value === v);
    b.classList.toggle('on', v === strict);
    b.classList.toggle('waiting', isWait);
    b.textContent = isWait ? info.label + ' (waiting)' : info.label;
  });
  const info = presetInfo(strict);
  $('strictHint').textContent = info.hint + (strict !== curStrict ? ' (Unsaved preview — click Save changes below.)' : '');
  $('pLimit').textContent = info.limit;
  $('pBudget').textContent = info.budget;
  $('pKeep').textContent = info.keep;
  $('pRest').textContent = info.rest;
  $('strictPending').hidden = !ps;
  if (ps) {
    const toLabel = presetInfo(ps.value).label;
    $('strictPendingText').textContent = 'Switching to ' + toLabel + ' at ' + fmtTime(ps.applyAt) + (ps.hot ? HOT_NOTE : '');
  }
}
function renderPending() {
  const keys = Object.keys(view.pending);
  $('pendingCard').hidden = !keys.length;
  const list = $('pendingList'); list.textContent = '';
  for (const k of keys) {
    const row = el('div', 'item'), pk = view.pending[k], cur = view.settings[k];
    const label = (k.startsWith('forget:') ? 'Forget what it learned about ' + k.slice(7) + ' (a site you drift on, so this waits out your cooling-off) at ' + fmtTime(pk.applyAt)
      : k === 'reset' ? 'Reset everything it learned at ' + fmtTime(pk.applyAt)
      : k === 'blockList' || k === 'blurList' ? (NAMES[k] || k) + ' → ' + (Array.isArray(pk.remove) ? pk.remove.join(', ') : fmtVal(k, pk.value)) + ' at ' + fmtTime(pk.applyAt)
      : k === 'workSites' ? (NAMES[k] || k) + ' → ' + (Array.isArray(pk.add) ? pk.add.join(', ') : fmtVal(k, pk.value)) + ' at ' + fmtTime(pk.applyAt)
      : fmtChange(k, cur, pk.value) + ' at ' + fmtTime(pk.applyAt)) + (pk.hot ? HOT_NOTE : '');
    row.append(el('span', '', label));
    const c = el('button', '', 'Cancel');
    c.addEventListener('click', async () => { await ask({ type: 'settings:cancel', key: k }); load(); });
    row.append(c); list.appendChild(row);
  }
}
function renderLearned() {
  const L = view.learned;
  $('learnedSummary').textContent = L.sites.length ? '' : 'Nothing yet. It learns from your taps.';
  const sites = $('sites'); sites.textContent = '';
  for (const x of L.sites.slice(0, 40)) {
    const row = el('div', 'item');
    const left = el('span');
    left.append(el('b', '', x.site + ' '), el('span', 'tag ' + (x.offset > 0 ? 'up' : 'down'), x.offset > 0 ? 'more likely a feed for you' : 'more likely fine for you'));
    const f = el('button', '', 'Forget');
    f.addEventListener('click', async () => {
      const r = await ask({ type: 'forgetSite', site: x.site });
      await load(true);
      if (r && r.delayed) $('learnedSummary').textContent = 'Forgetting ' + x.site + ' waits until ' + fmtTime(r.delayed) + ' (see “Waiting for cooling-off” above).';
      else if (view.learned.sites.length) $('learnedSummary').textContent = 'Forgot ' + x.site + '.';
    });
    row.append(left, f); sites.appendChild(row);
  }
}

function collect() {
  const out = { plan: $('plan').value };
  const cur = view && view.settings && view.settings.strictness;
  const ps = view && view.pending && view.pending.strictness;
  if (strictPicked && (strict !== cur || ps)) out.strictness = strict;
  return out;
}

function previewDiff() {
  if (!view) return;
  const p = collect(), s = view.settings, ps = view.pending && view.pending.strictness, now = [], wait = [];
  for (const k of Object.keys(p)) {
    if (p[k] === s[k]) {
      if (k === 'strictness' && ps) now.push('Cancel pending switch to ' + presetInfo(ps.value).label);
      continue;
    }
    const desc = fmtChange(k, s[k], p[k]);
    if (isLaxerUI(k, s[k], p[k])) wait.push(desc);
    else now.push(desc);
  }
  if (!now.length && !wait.length) {
    $('saveNote').textContent = '';
    if ($('saveBar')) $('saveBar').hidden = true;
    return;
  }
  const parts = [];
  const waitMin = view.hot ? Math.max(s.cooloffMin || 10, 60) : (s.cooloffMin || 10);
  if (now.length) parts.push('Applies on Save: ' + now.join('; '));
  if (wait.length) parts.push('Waits ' + fmtVal('cooloffMin', waitMin) + (view.hot ? ' (right after a nudge)' : '') + ' on Save: ' + wait.join('; '));
  $('saveNote').textContent = parts.join('. ') + '.';
  if ($('saveBar')) $('saveBar').hidden = false;
}

async function load(keepNote) { const v = await ask({ type: 'settings:get' }); if (v) fill(v, keepNote); }

document.querySelectorAll('#strictness button').forEach((b) => b.addEventListener('click', () => { strict = b.getAttribute('data-v'); strictPicked = true; paintStrict(); previewDiff(); }));
$('strictPendingCancel').addEventListener('click', async () => { await ask({ type: 'settings:cancel', key: 'strictness' }); load(); });
$('plan').addEventListener('input', previewDiff);
$('plan').addEventListener('change', previewDiff);
$('save').addEventListener('click', async () => {
  const before = Object.assign({}, view.settings), beforePend = view.pending && view.pending.strictness, p = collect();
  const r = await ask({ type: 'settings:set', patch: p });
  if (!r) { $('saveNote').textContent = 'Could not save.'; if ($('saveBar')) $('saveBar').hidden = false; return; }
  const parts = [];
  if (r.applied.length) parts.push('Applied now: ' + r.applied.map((k) => fmtChange(k, before[k], p[k])).join('; '));
  if ('strictness' in p && p.strictness === before.strictness && beforePend) parts.push('Cancelled pending switch to ' + presetInfo(beforePend.value).label);
  if (r.delayed.length) parts.push(r.delayed.map((d) => fmtChange(d.key, before[d.key], p[d.key]) + ' waits until ' + fmtTime(d.applyAt)).join('; ') + (r.delayed.some((d) => d.hot) ? HOT_NOTE : ''));
  if (r.easing) parts.push('Nudges are gentler for the rest of today, though a site can still close for a while');
  $('saveNote').textContent = parts.length ? parts.join('. ') + '.' : 'Nothing changed.';
  if ($('saveBar')) $('saveBar').hidden = false;
  load(true);
});
async function addToList(key, inputId, noteId, done) {
  const raw = $(inputId).value.trim();
  if (!raw) return;
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  const cur = view.settings[key] || [];
  const valid = [], bad = [], dup = [];
  for (const tok of tokens) {
    let h = tok.toLowerCase();
    try { if (/^[a-z]+:\/\//.test(h)) h = new URL(h).hostname; } catch (e) { bad.push(tok); continue; }
    h = h.replace(/^www\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.+$/, '');
    if (!(h === 'localhost' || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h))) { bad.push(tok); continue; }
    if (cur.indexOf(h) >= 0 || valid.indexOf(h) >= 0) dup.push(h);
    else valid.push(h);
  }
  if (bad.length && !valid.length) {
    $(noteId).textContent = '“' + bad[0] + '” does not look like a site name (example.com).';
    $(inputId).focus();
    return;
  }
  if (!valid.length && dup.length) {
    $(noteId).textContent = dup.join(', ') + ' is already on the list.';
    $(inputId).value = '';
    return;
  }
  if (cur.length >= 50) {
    $(noteId).textContent = 'The list already has 50 sites (the maximum).';
    return;
  }
  const space = 50 - cur.length, toAdd = valid.slice(0, space), dropped = valid.slice(space);
  const r = await ask({ type: 'settings:set', patch: { [key]: cur.concat(toAdd) } });
  const parts = [];
  if (r && r.applied.indexOf(key) >= 0) parts.push(done);
  if (dup.length) parts.push('Already listed: ' + dup.join(', ') + '.');
  if (dropped.length) parts.push('List full (50 max): skipped ' + dropped.join(', ') + '.');
  if (bad.length) parts.push('Ignored invalid: ' + bad.join(', ') + '.');
  $(noteId).textContent = parts.join(' ') || 'Could not add that.';
  $(inputId).value = bad.length ? bad.join(', ') : '';
  load();
}
$('blockAddBtn').addEventListener('click', () => addToList('blockList', 'blockAdd', 'blockNote', 'Blocked.'));
$('blockAdd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addToList('blockList', 'blockAdd', 'blockNote', 'Blocked.'); } });
$('blurAddBtn').addEventListener('click', () => addToList('blurList', 'blurAdd', 'blurNote', 'Pictures there are blurred now.'));
$('blurAdd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addToList('blurList', 'blurAdd', 'blurNote', 'Pictures there are blurred now.'); } });
async function addToLaxList(key, inputId, noteId, refusedMsg) {
  const raw = $(inputId).value.trim();
  if (!raw) return;
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  const cur = view.settings[key] || [];
  const adding = (view.pending && view.pending[key] && view.pending[key].add) || [];
  const max = (view.spec && view.spec[key] && view.spec[key].max) || 50;
  const valid = [], bad = [], dup = [];
  for (const tok of tokens) {
    let h = tok.toLowerCase();
    try { if (/^[a-z]+:\/\//.test(h)) h = new URL(h).hostname; } catch (e) { bad.push(tok); continue; }
    h = h.replace(/^www\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.+$/, '');
    if (!(h === 'localhost' || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h))) { bad.push(tok); continue; }
    if (cur.indexOf(h) >= 0 || adding.indexOf(h) >= 0 || valid.indexOf(h) >= 0) dup.push(h);
    else valid.push(h);
  }
  if (bad.length && !valid.length) {
    $(noteId).textContent = '“' + bad[0] + '” does not look like a site name (example.com).';
    $(inputId).focus();
    return;
  }
  if (!valid.length && dup.length) {
    $(noteId).textContent = dup.join(', ') + ' is already listed or waiting.';
    $(inputId).value = '';
    return;
  }
  if (cur.length + adding.length >= max) {
    $(noteId).textContent = 'The list already has ' + max + ' sites (the maximum).';
    return;
  }
  const space = max - cur.length - adding.length, toAdd = valid.slice(0, space), dropped = valid.slice(space);
  const r = await ask({ type: 'settings:set', patch: { [key]: cur.concat(toAdd) } });
  const d = r && r.delayed && r.delayed.find((x) => x.key === key);
  const accepted = d && Array.isArray(d.value) ? toAdd.filter((x) => d.value.indexOf(x) >= 0) : toAdd;
  const refused = d && Array.isArray(d.value) ? toAdd.filter((x) => d.value.indexOf(x) < 0) : [];
  const parts = [];
  if (d && accepted.length) parts.push(accepted.join(', ') + ' activates at ' + fmtTime(d.applyAt) + (d.hot ? HOT_NOTE : '') + '.');
  else if (r && r.applied && r.applied.indexOf(key) >= 0) parts.push('Added ' + toAdd.join(', ') + '.');
  else if (!refused.length) parts.push(refusedMsg);
  if (refused.length) parts.push(refused.join(', ') + ': ' + refusedMsg);
  if (dup.length) parts.push('Already listed: ' + dup.join(', ') + '.');
  if (dropped.length) parts.push('List full (' + max + ' max): skipped ' + dropped.join(', ') + '.');
  if (bad.length) parts.push('Ignored invalid: ' + bad.join(', ') + '.');
  $(noteId).textContent = parts.join(' ');
  $(inputId).value = bad.length ? bad.join(', ') : '';
  load(true);
}
const WORK_REFUSED = 'Blocked, streaming, and adult sites aren’t eligible for Work sites.';
$('workAddBtn').addEventListener('click', () => addToLaxList('workSites', 'workAdd', 'workNote', WORK_REFUSED));
$('workAdd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addToLaxList('workSites', 'workAdd', 'workNote', WORK_REFUSED); } });
// Private windows: browsers only run an extension there if you allow it on its details page. There, 10x Blocker works
// as usual from memory only (background.js, PV): nothing about private browsing is saved or learned from.
function renderPrivate() {
  const isEdge = (((navigator.userAgentData && navigator.userAgentData.brands) || []).some((b) => /Edge/i.test(b.brand))) || /Edg\//.test(navigator.userAgent);
  const set = (ok) => {
    const pl = $('privLine'), ps = $('privSteps');
    pl.textContent = ok ? '✓ Covered in private windows. Nothing about private browsing is saved, learned from or sent.'
      : 'Not covered yet. Open the extension page and turn on “Allow in InPrivate” (Edge) or “Allow in Incognito” (Chrome). It keeps nothing from them.';
    pl.style.color = ok ? 'var(--good)' : '';
    if (ps) {
      ps.textContent = '';
      if (!ok) {
        const items = isEdge
          ? ['Click “Open 10x Blocker’s extension page” below.', 'Scroll down to “Allow in InPrivate” and tick the box.', 'Switch back here — this line turns green once it’s active.']
          : ['Click “Open 10x Blocker’s extension page” below.', 'Scroll halfway down to “Allow in Incognito” and switch it on.', 'Come back here — Chrome reloads 10x Blocker and turns this line green.'];
        for (const t of items) { const li = document.createElement('li'); li.textContent = t; ps.appendChild(li); }
      }
      ps.hidden = !!ok;
    }
  };
  try { chrome.extension.isAllowedIncognitoAccess((ok) => set(!!ok)); } catch (e) { set(false); }
}
renderPrivate();
window.addEventListener('focus', renderPrivate); // back from the extension page with the switch turned on
$('openExt').addEventListener('click', () => {
  try { chrome.storage.local.set({ privPending: { page: 'options', ts: Date.now() } }); } catch (e) { /* ignore */ }
  chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id });
});
$('openTransp').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('transparency.html') }); });
async function downloadBackup() {
  const data = await ask({ type: 'export' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = '10x-blocker-export-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
}
$('export').addEventListener('click', downloadBackup);
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 1024 * 1024) { $('privacyNote').textContent = 'That file is over 1 MB and does not look like a 10x Blocker backup.'; return; }
  let parsed = null;
  try { parsed = JSON.parse(await f.text()); } catch (err) { $('privacyNote').textContent = 'Could not read that file — choose a JSON backup downloaded from 10x Blocker.'; return; }
  const r = await ask({ type: 'import', data: parsed });
  if (!r || !r.ok) { $('privacyNote').textContent = (r && r.note) || 'Could not import that backup.'; return; }
  const parts = [];
  if (r.applied && r.applied.length) parts.push('Restored now: ' + r.applied.map((k) => NAMES[k] || k).join(', '));
  if (r.learnedSites) parts.push('Restored ' + r.learnedSites + ' learned ' + (r.learnedSites === 1 ? 'site' : 'sites'));
  if (r.delayed && r.delayed.length) parts.push('Waiting for cooling-off: ' + r.delayed.map((d) => (NAMES[d.key] || d.key) + ' (at ' + fmtTime(d.applyAt) + ')').join(', '));
  $('privacyNote').textContent = (parts.length ? parts.join('. ') : 'Backup checked — everything in it already matches your current rules') + '.';
  load(true);
});
$('resetLearning').addEventListener('click', async () => {
  const r = await ask({ type: 'clearLearning' });
  const msg = r && r.delayed ? 'It forgets everything at ' + fmtTime(r.delayed) + '. You can cancel that under “Waiting for cooling-off”.' : 'Forgotten.';
  $('resetNote').textContent = msg;
  load(true);
});
$('wipe').addEventListener('click', async () => {
  if (!confirm('Delete all 10x Blocker data on this device? Settings stay.')) return;
  await ask({ type: 'clearAll' });
  $('privacyNote').textContent = 'All learning and history deleted. Your active rules and blocks stay in place.';
  load(true);
});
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
  const relockPending = !!(lockSelf && lockSelf.mayDisable === true && l && l.relockAt && l.until > now);
  const unlocked = !!(lockSelf && lockSelf.mayDisable === true && l && l.unlockAt && !l.relockAt);
  const show = (plans, undo) => { $('lockPlans').hidden = !plans; $('lockUndoRow').hidden = !undo; };
  if (!IS_WIN) { $('lockState').textContent = 'Windows only for now.'; show(false, false); return; }
  if (type === 'admin') {
    if (relockPending) {
      $('lockState').textContent = 'Not locked yet: run the file you downloaded, then restart ' + BNAME + '. Your date: ' + fmtDay(l.until) + '.';
      $('lockPlansLabel').textContent = 'Download the lock file again, for'; show(true, false);
      return;
    }
    if (unlocked) {
      $('lockState').textContent = 'Unlocked — 10x Blocker and your data stayed installed, its on/off switch is unlocked, and private windows are back. Lock it again whenever you want, or use “Get the undo file” if you ever want to remove the browser policy completely.';
      $('lockPlansLabel').textContent = 'Lock for'; show(true, true);
      if ($('lockUnlock')) $('lockUnlock').hidden = true;
    } else if (l && l.until > now) {
      $('lockState').textContent = 'Locked. 10x Blocker stays on until at least ' + fmtDay(l.until) + '. Unlocking is here from then, after your cooling-off. You can lock it for longer now; it never gets shorter.';
      $('lockPlansLabel').textContent = 'Lock for longer:'; show(true, false);
      if ($('lockUnlock')) $('lockUnlock').hidden = false;
    } else {
      $('lockState').textContent = l ? 'Locked, and your date has passed — leave this alone to stay locked on, extend the date below, or unlock it (keeping 10x Blocker and your data).' : '10x Blocker is installed by a policy on this computer, maybe by your workplace or school. If you set it up yourself, you can unlock it after your cooling-off.';
      $('lockPlansLabel').textContent = 'Lock for longer:'; show(true, true);
      if ($('lockUnlock')) $('lockUnlock').hidden = false;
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
  const unapplied = !!(lockSelf && lockSelf.installType === 'normal');
  const r = await ask({ type: 'lock:start', plan: b.getAttribute('data-plan'), unapplied });
  if (!r || !r.ok) { $('lockState').textContent = 'That didn’t work. Try again.'; return; }
  const needFile = !lockSelf || lockSelf.installType !== 'admin' || !!r.wasUnlocked || !!(lockSelf.mayDisable === true && r.lock && r.lock.relockAt);
  if (needFile) {
    saveFile('10x-Blocker-lock-' + BROWSER + '.reg', LF.lockReg({ browser: BROWSER, id: chrome.runtime.id, updateUrl: lockSelf && lockSelf.updateUrl }));
  }
  await renderLock();
  if (needFile) {
    steps(['Open the file you just downloaded. Windows asks for your admin password, then whether to add it: say Yes.',
      'Restart ' + BNAME + '. This card then says “Locked”, until ' + fmtDay(r.lock.until) + '.']);
  }
  if (r.kept) $('lockState').textContent = 'Already locked longer, until ' + fmtDay(r.lock.until) + ' (a lock never gets shorter).';
}));
if ($('lockUnlock')) $('lockUnlock').addEventListener('click', async () => {
  const r = await ask({ type: 'lock:unlock' }) || {};
  if (r.until) { $('lockState').textContent = 'Not yet: unlocking is here from ' + fmtDay(r.until) + '.'; return; }
  if (!r.ok) { $('lockState').textContent = 'It waits out your cooling-off first: ready at ' + fmtTime(r.undoAt) + '. Come back then.'; return; }
  saveFile('10x-Blocker-unlock-' + BROWSER + '.reg', LF.unlockReg({ browser: BROWSER, id: chrome.runtime.id, updateUrl: lockSelf && lockSelf.updateUrl }));
  await renderLock();
  steps(['Open the file you just downloaded. Windows asks for your admin password, then whether to add it: say Yes.',
    'Restart ' + BNAME + '. 10x Blocker and all your data stay installed — its on/off switch and private windows unlock. If you lock 10x Blocker again later, delete that unlock file from Downloads first.']);
});
if ($('lockBackup')) $('lockBackup').addEventListener('click', downloadBackup);
$('lockUndo').addEventListener('click', async () => {
  const r = await ask({ type: 'lock:undo' }) || {};
  if (r.until) { $('lockState').textContent = 'Not yet: the undo file is here from ' + fmtDay(r.until) + '.'; return; }
  if (!r.ok) { $('lockState').textContent = 'It waits out your cooling-off first: ready at ' + fmtTime(r.undoAt) + '. Come back then.'; return; }
  saveFile('10x-Blocker-undo-lock-' + BROWSER + '.reg', LF.undoReg({ browser: BROWSER }));
  steps(['Open the file you just downloaded. Windows asks for your admin password, then whether to add it: say Yes.',
    'Restart ' + BNAME + '. Full policy removal makes the browser take 10x Blocker off too; install it again from the store (and import your backup) if you want it without the policy, or use “Unlock” above to keep 10x Blocker and your data.']);
});
renderLock();

function jumpToHash() {
  if (!location.hash) return;
  const el = document.getElementById(location.hash.slice(1));
  if (!el) return;
  setTimeout(() => {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash', 'flash-fade');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.add('flash-fade'), 900);
  }, 120);
}
jumpToHash();
window.addEventListener('hashchange', jumpToHash);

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
