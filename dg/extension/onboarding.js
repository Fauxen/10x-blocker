const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
const dirty = { strictness: false, plan: false, blockList: false };
const IS_EDGE = (((navigator.userAgentData && navigator.userAgentData.brands) || []).some((b) => /Edge/i.test(b.brand))) || /Edg\//.test(navigator.userAgent);
const IS_WIN = /Windows/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.userAgent);

function addStep(ol, boldText, restText) {
  const li = document.createElement('li');
  if (boldText) { const b = document.createElement('b'); b.textContent = boldText; li.appendChild(b); }
  li.appendChild(document.createTextNode(restText));
  ol.appendChild(li);
}

function renderDone(r) {
  document.body.classList.add('done');
  const sc = $('startCard'), rd = $('rulesDetails');
  if (sc) sc.remove();
  if (rd) rd.remove();

  $('heroTitle').textContent = 'All set.';
  const lead = $('heroLead');
  // opened again later, the setup page goes through the cooling-off like Settings does
  if (r.again) {
    const LABEL = { strictness: 'Preset', plan: 'Plan', blockList: 'Block list' };
    const parts = [];
    if (r.applied && r.applied.length) parts.push('Applied now: ' + r.applied.map((k) => LABEL[k] || k).join(', ') + '.');
    if (r.delayed && r.delayed.length) parts.push(r.delayed.map((d) => LABEL[d.key] || d.key).join(', ') + (r.delayed.length === 1 ? ' waits' : ' wait') + ' out your cooling-off (see Settings to cancel).');
    if (r.easing) parts.push('Nudges are gentler for the rest of today, though a site can still close for a while.');
    lead.textContent = parts.length ? parts.join(' ') : 'Nothing changed.';
  } else {
    lead.textContent = 'It’s running now. Browse as usual — you’ll only hear from it when a page turns into a feed.';
  }

  const main = document.querySelector('main');
  const stack = document.createElement('div');
  stack.className = 'done-stack';

  if (!r.again) {
    const quickCard = document.createElement('section');
    quickCard.className = 'done-card';
    const qh = document.createElement('h2');
    qh.textContent = 'Two quick things';
    const qol = document.createElement('ol');
    qol.className = 'onboard-steps';
    addStep(qol, 'Pin the icon: ', IS_EDGE
      ? 'click the Extensions puzzle piece in the top-right toolbar, then click the eye icon next to 10x Blocker.'
      : 'click the puzzle piece in the top-right toolbar, then click the pin next to 10x Blocker.');
    addStep(qol, 'Refresh open tabs: ', 'reload any tabs that were already open so 10x Blocker can watch them.');
    quickCard.append(qh, qol);
    stack.appendChild(quickCard);
  }

  // Private windows + Windows lock: checked asynchronously against browser installType and incognito access
  const privCard = document.createElement('section');
  privCard.className = 'done-card';
  privCard.hidden = true;
  stack.appendChild(privCard);

  const lockCard = document.createElement('section');
  lockCard.className = 'done-card';
  lockCard.hidden = true;
  stack.appendChild(lockCard);

  main.appendChild(stack);

  const foot = document.createElement('div');
  foot.className = 'done-foot';
  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'ghost small';
  settingsBtn.id = 'openSettings';
  settingsBtn.textContent = 'Open Settings';
  settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
  foot.appendChild(settingsBtn);

  if (r.tipUrl && !r.again) { // once, after first setup is done: starting stays one tap, and main keeps exactly one <a>
    const t = document.createElement('p');
    t.className = 'small muted';
    const a = document.createElement('a');
    a.href = r.tipUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'support it ♥';
    t.append('10x Blocker is free and has no ads. If it ends up helping you, you can ', a, '.');
    foot.appendChild(t);
  }
  main.appendChild(foot);

  let locked = false;
  function fillPriv(ok) {
    if (locked) { privCard.hidden = true; return; }
    privCard.textContent = '';
    if (ok) {
      if (!r.covered && !privCard.dataset.shownPrompt) { privCard.hidden = true; return; }
      const box = document.createElement('div');
      box.className = 'priv-ok';
      const inner = document.createElement('div');
      const b = document.createElement('b'); b.textContent = '✓ Covered in private windows';
      const s = document.createElement('span'); s.textContent = 'Private tabs run in memory only — it keeps nothing from them.';
      inner.append(b, s);
      box.appendChild(inner);
      privCard.appendChild(box);
      privCard.hidden = false;
      return;
    }
    privCard.dataset.shownPrompt = '1';
    const h = document.createElement('h2'); h.textContent = 'Cover private windows too';
    const sub = document.createElement('p'); sub.className = 'small muted';
    sub.textContent = 'Private tabs run in memory only — it keeps nothing from them.';
    const ol = document.createElement('ol'); ol.className = 'onboard-steps';
    addStep(ol, '', 'Click “Open extension settings” below (opens a new tab).');
    if (IS_EDGE) addStep(ol, '', 'Scroll down to “Allow in InPrivate” and tick the box.');
    else addStep(ol, '', 'Scroll halfway down to “Allow in Incognito” and turn the switch on.');
    addStep(ol, '', 'Come back here — you’ll see a green checkmark once it’s on.');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'primary'; btn.id = 'coverPriv';
    btn.textContent = 'Open extension settings';
    btn.addEventListener('click', () => {
      try { chrome.storage.local.set({ privPending: { page: 'onboarding', ts: Date.now() } }); } catch (e) { /* ignore */ }
      chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id });
    });
    privCard.append(h, sub, ol, btn);
    privCard.hidden = false;
  }

  function checkPriv() {
    try { chrome.extension.isAllowedIncognitoAccess((ok) => fillPriv(!!ok)); } catch (e) { /* ignore */ }
  }

  (async () => {
    try {
      const me = await chrome.management.getSelf();
      if (me && me.installType === 'admin') {
        const lr = await ask({ type: 'lock:get' });
        locked = !(me.mayDisable === true && lr && lr.lock && lr.lock.unlockAt);
      }
    } catch (e) { locked = false; }
    checkPriv();
    if (IS_WIN && !locked) {
      const lh = document.createElement('h2');
      lh.textContent = 'Lock it on ';
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'Optional · Windows';
      lh.appendChild(tag);
      const lp = document.createElement('p'); lp.className = 'small muted';
      lp.textContent = 'For the days you know you’ll want to switch it off. Locks 10x Blocker on for 1 day, 1 week, or 1 month — your 2 quick pauses a day still work, and unlocking afterwards keeps 10x Blocker and your data.';
      const lb = document.createElement('button');
      lb.type = 'button'; lb.id = 'openLock';
      lb.textContent = 'Set up the lock in Settings →';
      lb.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#lockCard') }));
      lockCard.append(lh, lp, lb);
      lockCard.hidden = false;
    }
  })();

  window.addEventListener('focus', checkPriv);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkPriv(); });
}

(async () => {
  if (location.hash === '#covered') {
    const st = await ask({ type: 'status' });
    renderDone({ ok: true, again: false, covered: true, tipUrl: (st && st.tipUrl) || '' });
    return;
  }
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
    h = h.replace(/^www\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.+$/, '');
    if (!(h === 'localhost' || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h))) return x;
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
  renderDone(r);
}

if ($('start')) $('start').addEventListener('click', start);
if ($('startBottom')) $('startBottom').addEventListener('click', start);
document.querySelectorAll('input[name=strictness]').forEach((r) => r.addEventListener('change', () => { dirty.strictness = true; }));
if ($('plan')) $('plan').addEventListener('input', () => { dirty.plan = true; });
if ($('blockList')) {
  $('blockList').addEventListener('input', () => { dirty.blockList = true; $('blockNote').textContent = ''; });
  $('blockList').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); start(); } });
}
if ($('privacy')) $('privacy').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('transparency.html') }); });
