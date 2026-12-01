// The page a feed site's tab goes to when 10x Blocker's access to it was taken away (background.js checkAccess).
const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const PHRASE = 'I choose to keep scrolling';
const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
const u = new URLSearchParams(location.search).get('u') || '';
let origin = '';
try { if (/^https?:/.test(u)) origin = new URL(u).origin; } catch (e) { /* a broken address */ }
const host = origin ? new URL(origin).hostname.replace(/^www\./, '') : '';
$('site').textContent = host || 'this site';
const note = (t) => { $('note').textContent = t || ''; };

const fmtClock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
ask({ type: 'noaccess', choice: 'info', u }).then((r) => {
  if (!r || !r.ok) return;
  if (r.backTitle) {
    $('back').textContent = 'Back to “' + r.backTitle + '”';
    $('back').hidden = false;
    $('close').className = 'ghost big';
  } else {
    $('close').className = 'primary big';
  }
  if (r.overridesLeft) {
    $('keepBox').hidden = false;
    $('noKeep').hidden = true;
    $('keep').textContent = 'Open it for ' + r.snoozeMin + ' min (uses a “Keep going”)';
    $('keep').disabled = false;
  } else {
    $('keepBox').hidden = true;
    $('noKeep').textContent = 'No more “Keep going” this hour, back at ' + fmtClock(r.nextOverrideAt || (Date.now() + 3600000)) + '.';
    $('noKeep').hidden = false;
  }
  ($('back').hidden ? $('close') : $('back')).focus();
});

$('back').addEventListener('click', async () => {
  const r = await ask({ type: 'noaccess', choice: 'back', u });
  if (r && r.ok === false) { note(r.note); if (r.gone) { $('back').hidden = true; $('close').className = 'primary big'; $('close').focus(); } }
});
$('close').addEventListener('click', () => ask({ type: 'noaccess', choice: 'close', u }));
$('grant').addEventListener('click', async () => {
  if (!origin) return;
  let ok = false;
  try { ok = await chrome.permissions.request({ origins: [origin + '/*'] }); } catch (e) { ok = false; }
  const BNAME = /Edg\//.test(navigator.userAgent) ? 'Edge' : 'Chrome';
  if (ok) location.replace(u); // (the background also sends every waiting tab back once access returns)
  else note(BNAME + ' didn’t give the access back. The extensions page can do it too: set “Site access” to “On all sites”.');
});
$('extPage').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }));
const keep = async () => {
  if ($('keep').disabled) { note($('keep').textContent + '.'); return; }
  if (norm($('typed').value) !== norm(PHRASE)) { note('Type “' + PHRASE + '” first.'); $('typed').focus(); return; }
  const r = await ask({ type: 'noaccess', choice: 'keep', u, reasonLen: $('typed').value.trim().length });
  if (r && r.ok === false) note(r.note || 'Not available right now.');
};
$('keep').addEventListener('click', keep);
$('typed').addEventListener('keydown', (e) => { if (e.key === 'Enter') keep(); });
