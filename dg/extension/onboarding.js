const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const dirty = { strictness: false, plan: false, blockList: false };

(async () => {
  const v = await ask({ type: 'settings:get' });
  const s = v && v.settings;
  if (!s) return;
  const rad = document.querySelector('input[name=strictness][value="' + (s.strictness || 'standard') + '"]');
  if (rad && !dirty.strictness) rad.checked = true;
  if (s.plan && !dirty.plan && !$('plan').value) $('plan').value = s.plan;
  if (Array.isArray(s.blockList) && s.blockList.length && !dirty.blockList && !$('blockList').value) $('blockList').value = s.blockList.join(', ');
})();

function badSiteToken(raw) {
  for (const x of String(raw || '').split(/[\s,]+/)) {
    let h = x.trim().toLowerCase();
    if (!h) continue;
    try { if (/^[a-z]+:\/\//.test(h)) h = new URL(h).hostname; } catch (e) { return x; }
    h = h.replace(/^www\./, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return x;
  }
  return '';
}

async function start() {
  const bad = badSiteToken($('blockList').value);
  if (bad) {
    const msg = '“' + bad + '” does not look like a site name (use example.com).';
    $('blockNote').textContent = msg; $('note').textContent = msg; $('blockList').focus();
    return;
  }
  $('blockNote').textContent = ''; $('note').textContent = '';
  const patch = {
    strictness: (document.querySelector('input[name=strictness]:checked') || {}).value || 'standard',
    plan: $('plan').value, blockList: $('blockList').value
  };
  const r = await ask({ type: 'onboard', patch });
  if (!r || !r.ok) { $('note').textContent = 'Could not save. Try again.'; return; }
  const main = document.querySelector('main');
  main.textContent = '';
  const done = document.createElement('section');
  done.className = 'card';
  const h = document.createElement('h2'); h.textContent = 'All set.';
  const p = document.createElement('p'); p.className = 'muted';
  // opened again later, the setup page goes through the cooling-off like Settings does
  p.textContent = r.again ? 'Firmer choices apply now. Stepping back waits out your cooling-off.' :
    'Refresh any tabs that were already open, and pin the 10x Blocker icon to keep it handy.';
  done.append(h, p);
  // Private windows are the biggest everyday gap: browsers only run an extension there if you allow it. One clear
  // button, after Start (never before, so setup stays one tap), and not when the lock is on (private windows are off).
  const privBox = document.createElement('div');
  privBox.hidden = true;
  done.appendChild(privBox);
  (async () => {
    let locked = false;
    try { locked = (await chrome.management.getSelf()).installType === 'admin'; } catch (e) { /* not fatal */ }
    chrome.extension.isAllowedIncognitoAccess((ok) => {
      if (ok || locked) return;
      const edge = /Edg\//.test(navigator.userAgent);
      const b = document.createElement('button'); b.className = 'primary'; b.id = 'coverPriv'; b.textContent = 'Cover private windows too';
      b.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }));
      const n = document.createElement('p'); n.className = 'small muted';
      n.textContent = 'Turn on “' + (edge ? 'Allow in InPrivate' : 'Allow in Incognito') + '” on the page this opens. It keeps nothing from them.';
      privBox.append(b, n); privBox.hidden = false;
    });
  })();
  if (r.tipUrl) { // once, after setup is done: starting stays one tap, with nothing to get past
    const t = document.createElement('p'); t.className = 'small muted';
    const a = document.createElement('a'); a.href = r.tipUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'support it ♥';
    t.append('10x Blocker is free and has no ads. If it ends up helping you, you can ', a, '.');
    done.appendChild(t);
  }
  main.appendChild(done);
}
$('start').addEventListener('click', start);
$('startBottom').addEventListener('click', start);
document.querySelectorAll('input[name=strictness]').forEach((r) => r.addEventListener('change', () => { dirty.strictness = true; }));
$('plan').addEventListener('input', () => { dirty.plan = true; });
$('blockList').addEventListener('input', () => { dirty.blockList = true; $('blockNote').textContent = ''; });
$('blockList').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); start(); } });
$('privacy').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('transparency.html') }));
