const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
let tab = null, connected = false, connMsg = '', ping = null;
let hoveringWeek = false, todayLineBase = '', lastWeekSig = '', lastPendSig = '';
const fmtWaitPop = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 120 ? Math.round(m / 60) + ' hours' : 'an hour'; };
const NAMES = { limitMin: 'Nudge after', strictness: 'Preset', snoozeMin: '“Keep going” length', overridesPerHour: '“Keep going” per hour',
  budgetMin: 'Daily feed budget', useWaits: 'Repeat “Got it” waits', askIntent: 'Ask what a visit is for', cooloffMin: 'Cooling-off', pause: 'Pause',
  workSites: 'Work sites', shieldAllow: 'Unblurred sites', shieldAdult: 'Blur adult sites', reset: 'Reset what it learned' };
const PRESET_LABELS = { gentle: 'Gentle', standard: 'Standard', strict: 'Strict' };
const fmtPopVal = (k, v) => k === 'strictness' ? (PRESET_LABELS[v] || v) : v === false ? 'off' : v === true ? 'on' : v;
const HOT = 'You asked right after a nudge, so the cooling-off is an hour this time';
const bareHost = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, ''); } catch (e) { return ''; } };

const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtShortDay = (key) => new Date(key + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const mins = (s) => Math.round(s / 60);

async function checkTab() {
  connected = false; connMsg = ''; ping = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !/^https?:/.test(tab.url || '')) { connMsg = '10x Blocker only works on web pages.'; return; }
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'ping' }).catch(() => null);
    if (r && r.ok) { connected = true; ping = r; }
    else connMsg = 'Refresh this tab to use 10x Blocker here.';
  } catch (e) { connMsg = 'Could not check this tab.'; }
}

function render(s) {
  const tl = $('tabline');
  const onWeb = !!(tab && /^https?:/.test(tab.url || ''));
  if (s.paused) { tl.textContent = 'Paused until ' + fmtTime(s.pauseUntil) + '.'; tl.className = 'status warn'; }
  else if (!connected) { tl.textContent = connMsg; tl.className = 'status warn'; }
  else if (tab && tab.incognito) { tl.textContent = 'Private window: nothing here is saved.'; tl.className = 'status ok'; }
  else { tl.textContent = 'Watching this tab.'; tl.className = s.tab && s.tab.ago < 30 ? 'status ok' : 'status'; }
  $('drifting').disabled = !onWeb;
  $('focused').disabled = !onWeb;

  const pct = Math.min(100, Math.round((s.meter.value / s.meter.limit) * 100));
  $('meterBar').style.width = pct + '%';
  $('meterText').textContent = mins(s.meter.value) + ' of ' + mins(s.meter.limit) + ' min';
  $('pText').textContent = s.tab ? (s.tab.rest ? 'This site is closed until ' + fmtTime(s.tab.rest) :
    s.tab.blocked ? 'This site is on your block list' :
    s.tab.talk ? 'Chatting or writing: not counted' :
    'This page looks ' + (s.tab.still ? 'purposeful' : s.tab.p >= 0.7 ? 'like a feed' : s.tab.p >= 0.5 ? 'a bit feed-like' : 'purposeful')) : '';
  const it = s.intent;
  $('intentText').textContent = it ? (it.kind === 'break' ? 'break until ' + fmtTime(it.until) : it.kind === 'task' ? 'here for one thing' : it.kind === 'work' ? 'working or studying until ' + fmtTime(it.until) : it.kind === 'browse' ? 'just browsing' : '') : '';

  const t = s.today;
  const used = Math.min(100, Math.round((t.driftMin / t.budgetMin) * 100));
  $('budgetBar').style.width = used + '%';
  $('budgetWrap').classList.toggle('over', t.driftMin > t.budgetMin);
  $('todayText').textContent = Math.round(t.driftMin) + ' of ' + t.budgetMin + ' min of feeds';
  const parts = [Math.round(t.focusMin) + ' min focused'];
  if (s.easing) parts.push('easing off today: gentler nudges');
  // the day's free time: breaks, "Keep going", pauses and the like all come out of it
  const closed = !!(s.tab && (s.tab.rest || s.tab.blocked || s.tab.siteClosed));
  if (s.free) {
    if (s.free.left <= 0) parts.push('today’s free time is used up');
    document.querySelectorAll('[data-break]').forEach((b) => {
      const m = Number(b.getAttribute('data-break')), noFree = s.free.breaks.indexOf(m) < 0;
      b.disabled = !onWeb || closed || noFree;
      b.title = !onWeb ? 'Open a web page first' : closed ? 'Not available while this site is closed or blocked' : noFree ? 'Not enough free time left today' : '';
    });
  }
  todayLineBase = parts.join(' · ');
  if (!hoveringWeek) $('todayLine').textContent = todayLineBase;
  const wk = $('week'), under = s.week.filter((d) => d.used && d.under).length, usedDays = s.week.filter((d) => d.used).length;
  const weekSig = JSON.stringify(s.week);
  if (weekSig !== lastWeekSig) {
    lastWeekSig = weekSig;
    wk.textContent = '';
    s.week.forEach((d, i) => {
      const e = document.createElement('span');
      e.textContent = new Date(d.key + 'T12:00').toLocaleDateString([], { weekday: 'narrow' });
      if (d.used) e.className = d.under ? 'under' : 'over';
      if (i === s.week.length - 1) e.classList.add('today');
      const summary = fmtShortDay(d.key) + ': ' + (d.used ? Math.round(d.driftMin) + ' min of feeds' : 'no feeds recorded');
      e.title = summary;
      e.addEventListener('mouseenter', () => { hoveringWeek = true; $('todayLine').textContent = summary; });
      e.addEventListener('mouseleave', () => { hoveringWeek = false; $('todayLine').textContent = todayLineBase; });
      wk.appendChild(e);
    });
  }
  wk.title = usedDays ? under + ' of ' + usedDays + ' days within budget' : '';

  $('pause').hidden = s.paused; $('resume').hidden = !s.paused;
  $('pause').disabled = !!s.pausePending;
  const outH = s.outPauseHours && s.outPauseHours > 1 ? s.outPauseHours + ' hours' : 'an hour';
  $('pause').textContent = s.pausePending ? 'Pause scheduled for ' + fmtTime(s.pausePending.applyAt)
    : s.free && s.free.left <= 0 ? 'Pause 15 min (waits ' + outH + ': free time used up)'
    : s.quickLeft > 0 ? 'Pause 15 min (' + s.quickLeft + ' left today)' : 'Pause 15 min (waits for cooling-off)';
  const items = Object.keys(s.pending).map((k) => ({ k, at: s.pending[k].applyAt, v: s.pending[k].value, rm: s.pending[k].remove, add: s.pending[k].add }));
  if (s.pausePending) items.push({ k: 'pause', at: s.pausePending.applyAt, v: s.pausePending.minutes + ' min' });
  const pendSig = JSON.stringify({ items, strictness: s.strictness });
  if (pendSig !== lastPendSig) {
    lastPendSig = pendSig;
    const pend = $('pending'); pend.textContent = '';
    for (const x of items) {
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = x.k.startsWith('forget:') ? 'Forget ' + x.k.slice(7) + ' at ' + fmtTime(x.at)
        : x.k === 'blockList' ? 'Unblock ' + [].concat(x.rm || x.v).join(', ') + ' at ' + fmtTime(x.at)
        : x.k === 'blurList' ? 'Stop blurring ' + [].concat(x.rm || x.v).join(', ') + ' at ' + fmtTime(x.at)
        : x.k === 'workSites' ? 'Add work site ' + [].concat(x.add || x.v).join(', ') + ' at ' + fmtTime(x.at)
        : x.k === 'shieldAllow' ? 'Allow pictures on ' + [].concat(x.add || x.v).join(', ') + ' at ' + fmtTime(x.at)
        : x.k === 'reset' ? 'Reset what it learned at ' + fmtTime(x.at)
        : x.k === 'strictness' && s.strictness ? 'Preset: ' + fmtPopVal('strictness', s.strictness) + ' → ' + fmtPopVal('strictness', x.v) + ' at ' + fmtTime(x.at)
        : (NAMES[x.k] || x.k) + ' → ' + fmtPopVal(x.k, x.v) + ' at ' + fmtTime(x.at);
      const c = document.createElement('a'); c.href = '#'; c.textContent = 'cancel';
      c.addEventListener('click', async (e) => {
        e.preventDefault();
        await ask({ type: 'settings:cancel', key: x.k });
        if (x.k === 'pause') $('pauseNote').textContent = '';
        if (x.k === 'blurList') { delete $('blurNote').dataset.result; $('blurNote').textContent = ''; }
        refresh();
      });
      row.append(label, c); pend.appendChild(row);
    }
  }
  renderBlur(s);
  if (s.feedbackRefused && !$('fbNote').dataset.result) { $('fbNote').textContent = s.feedbackRefused; $('fbNote').dataset.result = '1'; ask({ type: 'fbSeen' }); }
  // Only ever a small plain link: not before setup is finished, and not in a private window.
  const tip = $('tip'), showTip = !!s.tipUrl && !!s.onboarded && !(tab && tab.incognito);
  tip.hidden = !showTip;
  if (showTip) { tip.href = s.tipUrl; tip.target = '_blank'; tip.rel = 'noopener noreferrer'; }
  renderPrivWarn(!!s.onboarded, !!s.lockUnlocked);
  renderShare(!!s.onboarded);
  if (!s.onboarded) {
    const tl2 = $('tabline'); tl2.textContent = 'Finish setting up: ';
    const a = document.createElement('a'); a.href = '#'; a.textContent = 'open setup';
    a.addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') }); });
    tl2.appendChild(a); tl2.className = 'status warn';
  }
}

// "Blur pictures on this site": one tap blurs every picture and video on it (instant, it is stricter); stopping waits
// out the cooling-off like any loosening. On an adult site the shield is already on, so it just says so.
function renderBlur(s) {
  const row = $('blurRow'), b = $('blurBtn'), note = $('blurNote');
  const h = tab && /^https?:/.test(tab.url || '') ? bareHost(tab.url) : '';
  row.hidden = !h || !connected || !!(tab && tab.incognito);
  if (row.hidden) return;
  const sh = ping && ping.shield;
  if (sh && sh.reason === 'adult') { b.hidden = true; if (!note.dataset.result) note.textContent = 'Pictures are blurred here: this looks like an adult site.'; return; }
  const listed = (s.blurList || []).find((x) => h === x || h.endsWith('.' + x)) || '';
  const pend = !!(listed && s.pending.blurList && (s.pending.blurList.remove || []).indexOf(listed) >= 0);
  b.hidden = false;
  b.dataset.on = listed ? '0' : '1';
  b.textContent = listed ? (pend ? 'Blurring stops when the cooling-off ends' : 'Stop blurring pictures here') : 'Blur pictures on this site';
  b.disabled = pend;
}
$('blurBtn').addEventListener('click', async () => {
  const on = $('blurBtn').dataset.on === '1';
  const r = await ask({ type: 'blurSite', tabId: tab && tab.id, on });
  const note = $('blurNote'); note.dataset.result = '1';
  if (!r || !r.ok) note.textContent = (r && r.note) || 'Could not change that.';
  else if (on) note.textContent = 'Pictures on ' + r.site + ' are blurred now.';
  else if (r.delayed) note.textContent = (r.delayed.hot ? HOT + '. ' : '') + 'Pictures on ' + r.site + ' stay blurred until ' + fmtTime(r.delayed.applyAt) + '. You can cancel that below.';
  else note.textContent = 'Pictures on ' + r.site + ' are not blurred any more.';
  refresh();
});

async function refresh() {
  await checkTab();
  const s = await ask({ type: 'status', tabId: tab ? tab.id : undefined });
  if (s) render(s);
}

async function label(which) {
  const r = await ask({ type: 'label', label: which, tabId: tab && tab.id });
  $('labelNote').textContent = r && r.ok ? 'Thanks, noted.' : (r && r.note) || 'Could not save that.';
  refresh();
}
$('drifting').addEventListener('click', () => label('drifting'));
$('focused').addEventListener('click', () => label('focused'));
document.querySelectorAll('[data-break]').forEach((b) => b.addEventListener('click', async () => {
  const r = await ask({ type: 'breakHere', tabId: tab && tab.id, minutes: Number(b.getAttribute('data-break')) });
  $('labelNote').textContent = r && r.ok ? 'Enjoy it.' + (r.line || '') : (r && r.note) || 'Open the page you want the break on first.';
  refresh();
}));
$('pause').addEventListener('click', async () => {
  const r = await ask({ type: 'pause', minutes: 15 });
  $('pauseNote').textContent = (r && r.now ? 'Paused for 15 minutes.' : r ? (r.out ? 'Today’s free time is used up, so a pause waits ' + fmtWaitPop(r.applyAt - Date.now()) + ': it starts at ' : r.hot ? HOT + ': the pause starts at ' : 'Both quick pauses are used today, so this one waits out your cooling-off: it starts at ') + fmtTime(r.applyAt) + '. You can cancel it below.' : '') +
    (r && r.easing ? ' Nudges are gentler for the rest of today, though a site can still close for a while.' : '');
  refresh();
});
$('resume').addEventListener('click', async () => { await ask({ type: 'resume' }); $('pauseNote').textContent = ''; refresh(); });
// feedback bar: what is typed goes to the 10x Blocker team as written, so it says so before anything is sent
const FB_PRIVACY = 'Sent to the 10x Blocker team as you typed it. Leave out anything private.';
$('fbText').addEventListener('focus', () => { if (!$('fbNote').dataset.result) $('fbNote').textContent = FB_PRIVACY; });
$('fbText').addEventListener('input', () => { delete $('fbNote').dataset.result; $('fbNote').textContent = FB_PRIVACY; });
$('fb').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('fbText').value.trim();
  if (!text) { $('fbText').focus(); return; }
  $('fbSend').disabled = true; $('fbNote').textContent = 'Sending…';
  const r = await ask({ type: 'feedback', text });
  $('fbSend').disabled = false;
  $('fbNote').dataset.result = '1';
  if (r && r.ok) { $('fbText').value = ''; $('fbNote').textContent = r.sent ? 'Sent. Thank you!' : 'Saved. It will be sent shortly.'; }
  else $('fbNote').textContent = (r && r.note) || 'Could not send that.';
});
// a small line until private windows are covered: after setup, never inside a private window (it runs there, so they
// are), and not while the lock is on (private windows are off then)
const IS_WIN = /Windows/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.userAgent);
let selfMeta = null;
async function renderPrivWarn(onboarded, lockUnlocked) {
  const w = $('privWarn'), lk = $('lockLink');
  if (selfMeta === null) { try { selfMeta = await chrome.management.getSelf(); } catch (e) { selfMeta = false; } }
  const privLocked = !!(selfMeta && selfMeta.installType === 'admin' && !(selfMeta.mayDisable === true && lockUnlocked));
  if (lk) {
    lk.hidden = !onboarded || !IS_WIN || !!(tab && tab.incognito);
    lk.classList.toggle('locked', privLocked);
    if ($('lockLabel')) $('lockLabel').textContent = privLocked ? 'Locked' : 'Lock';
    lk.title = privLocked ? '10x Blocker is locked on — view date or extend' : 'Lock 10x Blocker on (Windows)';
  }
  if (!onboarded || (tab && tab.incognito) || privLocked) { w.hidden = true; return; }
  try { chrome.extension.isAllowedIncognitoAccess((ok) => { w.hidden = !!ok; }); } catch (e) { w.hidden = true; }
}
// "Share": the same rules as "Support ♥" (after setup, never in a private window), shown when there is a link to share
let shareUrl = null;
async function renderShare(onboarded) {
  const a = $('share');
  if (shareUrl === null) { let me = null; try { me = await chrome.management.getSelf(); } catch (e) { /* none */ } shareUrl = (self.DG && self.DG.Share) ? self.DG.Share.link(self.DG_CONFIG, me) : ''; }
  const show = !!shareUrl && onboarded && !(tab && tab.incognito);
  a.hidden = !show;
  if (show) { a.href = chrome.runtime.getURL('share.html'); a.target = '_blank'; a.rel = 'noopener noreferrer'; }
}
$('privFix').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('options.html#privCard') }); });
if ($('lockLink')) $('lockLink').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('options.html#lockCard') }); });
$('settings').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

refresh();
setInterval(refresh, 3000);
