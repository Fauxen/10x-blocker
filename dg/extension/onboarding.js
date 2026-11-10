const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const CFG = self.DG_CONFIG || {};
if (CFG.DEFAULT_SERVER) $('serverUrl').value = CFG.DEFAULT_SERVER;
const paint = () => { const net = !!$('serverUrl').value.trim(); $('withNet').hidden = !net; $('noNet').hidden = net; };
paint();
$('serverUrl').addEventListener('input', paint);

async function start(learning) {
  const url = $('serverUrl').value.trim();
  if (url && !/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(url)) { $('note').textContent = 'The server address must start with https://'; return; }
  const patch = {
    strictness: (document.querySelector('input[name=strictness]:checked') || {}).value || 'standard',
    limitMin: Number($('limitMin').value), budgetMin: Number($('budgetMin').value), cooloffMin: Number($('cooloffMin').value),
    plan: $('plan').value, learning: url ? learning : 'off', serverUrl: url, blockList: $('blockList').value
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
  p.textContent = r.again ? 'You had already set 10x Blocker up, so stricter choices apply now and looser ones wait out your cooling-off' +
    (r.delayed && r.delayed.length ? ' (' + r.delayed.length + ' waiting; see Settings).' : '.') :
    'Tabs that were already open need one refresh before 10x Blocker can see them. Pin the 10x Blocker icon to see your meter, mark “I’m drifting / I’m focused”, plan a break, or pause.';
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
      n.textContent = 'Browsers only run an extension in private windows if you allow it. This opens 10x Blocker’s page: turn on “' + (edge ? 'Allow in InPrivate' : 'Allow in Incognito') + '”. It keeps nothing from them.';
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
$('startShare').addEventListener('click', () => start('share'));
$('startDownload').addEventListener('click', () => start('download'));
$('startOff').addEventListener('click', () => start('off'));
$('startLocal').addEventListener('click', () => start('off'));
