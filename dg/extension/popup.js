const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
let tab = null, connected = false, connMsg = '', ping = null;
const NAMES = { limitMin: 'Nudge after', strictness: 'Strictness', snoozeMin: '“Keep going” length', overridesPerHour: '“Keep going” per hour',
  budgetMin: 'Daily feed budget', useWaits: 'Repeat “Got it” waits', askIntent: 'Ask what a visit is for', cooloffMin: 'Cooling-off', pause: 'Pause',
  shieldAdult: 'Blur adult sites', reset: 'Reset what it learned' };
const HOT = 'You asked right after a nudge, so the cooling-off is an hour this time';
const bareHost = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, ''); } catch (e) { return ''; } };

const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const mins = (s) => Math.round(s / 60);

async function checkTab() {
  connected = false; connMsg = ''; ping = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !/^https?:/.test(tab.url || '')) { connMsg = '10x Blocker only works on web pages.'; return; }
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'ping' }).catch(() => null);
    if (r && r.ok) { connected = true; ping = r; }
    else connMsg = 'This tab is not connected yet. Refresh it (F5) once.';
  } catch (e) { connMsg = 'Could not check this tab.'; }
}

function render(s) {
  $('ver').textContent = 'v' + s.version;
  const L = s.learning;
  const net = $('net');
  if (L.mode === 'off' || !L.server) { net.textContent = 'this device only'; net.className = 'pill off'; }
  else { net.textContent = (L.mode === 'share' ? 'sharing' : 'receiving') + ' · model v' + L.model; net.className = 'pill'; }
  net.title = L.error ? 'Last problem: ' + L.error : (L.reports ? L.reports + ' reports from people so far' : '');

  const tl = $('tabline');
  if (s.paused) { tl.textContent = 'Paused until ' + fmtTime(s.pauseUntil) + '.'; tl.className = 'status warn'; }
  else if (!connected) { tl.textContent = connMsg; tl.className = 'status warn'; }
  else if (tab && tab.incognito) { tl.textContent = 'Private window: 10x Blocker works as usual here, from memory only. Nothing about it is saved or learned from, and it is forgotten when the last private window closes.'; tl.className = 'status ok'; }
  else if (s.tab && s.tab.ago < 30) { tl.textContent = 'Watching this tab (' + s.tab.site + '). Nothing leaves this browser unless you turned on learning with others.'; tl.className = 'status ok'; }
  else { tl.textContent = 'Connected. Waiting for a few seconds of activity on this tab.'; tl.className = 'status'; }

  const pct = Math.min(100, Math.round((s.meter.value / s.meter.limit) * 100));
  $('meterBar').style.width = pct + '%';
  $('meterText').textContent = mins(s.meter.value) + ' of ' + mins(s.meter.limit) + ' min';
  $('pText').textContent = s.tab ? (s.tab.rest ? 'This site is closed until ' + fmtTime(s.tab.rest) :
    s.tab.talk ? 'You are chatting or writing here, so this does not count as scrolling' :
    'This page looks ' + (s.tab.p >= 0.7 ? 'like a feed' : s.tab.p >= 0.5 ? 'a bit feed-like' : 'purposeful') + ' (' + Math.round(s.tab.p * 100) + '%)' +
    (s.tab.state === 'habituated' ? ' · last nudge here was tuned out' : s.tab.state === 'back' ? ' · you left it a little while ago' : '')) : '';
  const it = s.intent;
  $('intentText').textContent = it ? (it.kind === 'break' ? 'break until ' + fmtTime(it.until) : it.kind === 'task' ? 'here for one thing' : it.kind === 'browse' ? 'just browsing' : '') : '';

  const t = s.today;
  const used = Math.min(100, Math.round((t.driftMin / t.budgetMin) * 100));
  $('budgetBar').style.width = used + '%';
  $('budgetWrap').classList.toggle('over', t.driftMin > t.budgetMin);
  $('todayText').textContent = Math.round(t.driftMin) + ' of ' + t.budgetMin + ' min of feeds';
  const parts = [Math.round(t.focusMin) + ' min purposeful'];
  if (t.nudges) parts.push('you stopped after ' + Math.min(t.stops, t.nudges) + ' of ' + t.nudges + ' nudges'); // closing a break-over card counts as a stop but is not a nudge
  if (t.rests) parts.push(t.rests === 1 ? 'a site closed once for a while' : 'sites closed ' + t.rests + ' times for a while');
  if (t.breakMin >= 1) parts.push(Math.round(t.breakMin) + ' min of planned breaks');
  if (s.easing) parts.push('easing off today: gentler nudges');
  // the day's free time: breaks, "Keep going", pauses and the like all come out of it
  if (s.free) {
    const used = s.free.allowance - s.free.left;
    parts.push(s.free.left > 0 ? 'free time used: ' + used + ' of ' + s.free.allowance + ' min' : 'today’s ' + s.free.allowance + ' min of free time are used up');
    document.querySelectorAll('[data-break]').forEach((b) => { const m = Number(b.getAttribute('data-break')); b.disabled = s.free.breaks.indexOf(m) < 0; b.title = b.disabled ? 'Not enough free time left today' : ''; });
  }
  $('todayLine').textContent = parts.join(' · ');
  const wk = $('week'); wk.textContent = '';
  const under = s.week.filter((d) => d.used && d.under).length, usedDays = s.week.filter((d) => d.used).length;
  s.week.forEach((d, i) => {
    const e = document.createElement('span');
    e.textContent = new Date(d.key + 'T12:00').toLocaleDateString([], { weekday: 'narrow' });
    if (d.used) e.className = d.under ? 'under' : 'over';
    if (i === s.week.length - 1) e.classList.add('today');
    e.title = d.used ? d.key + ': ' + d.driftMin + ' min of feeds' : d.key + ': no data';
    wk.appendChild(e);
  });
  wk.title = usedDays ? under + ' of ' + usedDays + ' days within budget' : '';

  $('pause').hidden = s.paused; $('resume').hidden = !s.paused;
  $('pause').textContent = s.free && s.free.left <= 0 ? 'Pause 15 min (waits an hour: free time used up)' : s.quickLeft > 0 ? 'Pause 15 min (' + s.quickLeft + ' left today)' : 'Pause 15 min (waits for cooling-off)';
  const pend = $('pending'); pend.textContent = '';
  const items = Object.keys(s.pending).map((k) => ({ k, at: s.pending[k].applyAt, v: s.pending[k].value }));
  if (s.pausePending) items.push({ k: 'pause', at: s.pausePending.applyAt, v: s.pausePending.minutes + ' min' });
  for (const x of items) {
    const row = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = x.k.startsWith('forget:') ? 'Forget ' + x.k.slice(7) + ' at ' + fmtTime(x.at)
      : x.k === 'blockList' ? 'Unblock ' + [].concat(x.v).join(', ') + ' at ' + fmtTime(x.at)
      : x.k === 'blurList' ? 'Stop blurring ' + [].concat(x.v).join(', ') + ' at ' + fmtTime(x.at)
      : x.k === 'reset' ? 'Reset what it learned at ' + fmtTime(x.at)
      : (NAMES[x.k] || x.k) + ' → ' + (x.v === false ? 'off' : x.v === true ? 'on' : x.v) + ' at ' + fmtTime(x.at);
    const c = document.createElement('a'); c.textContent = 'cancel';
    c.addEventListener('click', async () => { await ask({ type: 'settings:cancel', key: x.k }); refresh(); });
    row.append(label, c); pend.appendChild(row);
  }
  renderBlur(s);
  if (s.feedbackRefused && !$('fbNote').dataset.result) { $('fbNote').textContent = s.feedbackRefused; $('fbNote').dataset.result = '1'; ask({ type: 'fbSeen' }); }
  // Only ever a small plain link: not before setup is finished, and not in a private window.
  const tip = $('tip'), showTip = !!s.tipUrl && !!s.onboarded && !(tab && tab.incognito);
  tip.hidden = !showTip;
  if (showTip) { tip.href = s.tipUrl; tip.target = '_blank'; tip.rel = 'noopener noreferrer'; }
  renderPrivWarn(!!s.onboarded);
  renderShare(!!s.onboarded);
  if (!s.onboarded) {
    const tl2 = $('tabline'); tl2.textContent = 'Finish the 1-minute setup first: ';
    const a = document.createElement('a'); a.textContent = 'open setup';
    a.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') }));
    tl2.appendChild(a); tl2.className = 'status warn';
  }
}

// "Blur pictures on this site": one tap blurs every picture and video on it (instant, it is stricter); stopping waits
// out the cooling-off like any loosening. On an adult site the shield is already on, so it just says so.
function renderBlur(s) {
  const row = $('blurRow'), b = $('blurBtn'), note = $('blurNote');
  const h = tab && /^https?:/.test(tab.url || '') ? bareHost(tab.url) : '';
  row.hidden = !h || !connected;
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
  else if (on) note.textContent = 'Pictures on ' + r.site + ' are blurred now. Taking it off that list waits out your cooling-off.';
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
  $('labelNote').textContent = r && r.ok ? (which === 'drifting' ? 'Thanks. 10x Blocker learned from that and will nudge you soon on this page.' : 'Thanks. 10x Blocker learned that this kind of page is fine for you.') : (r && r.note) || 'Could not save that.';
  refresh();
}
$('drifting').addEventListener('click', () => label('drifting'));
$('focused').addEventListener('click', () => label('focused'));
document.querySelectorAll('[data-break]').forEach((b) => b.addEventListener('click', async () => {
  const r = await ask({ type: 'breakHere', tabId: tab && tab.id, minutes: Number(b.getAttribute('data-break')) });
  $('labelNote').textContent = r && r.ok ? 'Enjoy it. 10x Blocker will tell you when the break is up.' + (r.line || '') : (r && r.note) || 'Open the page you want the break on first.';
  refresh();
}));
$('pause').addEventListener('click', async () => {
  const r = await ask({ type: 'pause', minutes: 15 });
  $('pauseNote').textContent = (r && r.now ? 'Paused for 15 minutes (pictures on adult sites stay blurred).' : r ? (r.out ? 'Today’s free time is used up, so a pause waits an hour: it starts at ' : r.hot ? HOT + ': the pause starts at ' : 'Both quick pauses are used today, so this one waits out your cooling-off: it starts at ') + fmtTime(r.applyAt) + '. You can cancel it below.' : '') +
    (r && r.easing ? ' After that it eases off for the rest of today: gentler nudges with no waits or typing, though a site you keep returning to can still close for a while.' : '');
  refresh();
});
$('resume').addEventListener('click', async () => { await ask({ type: 'resume' }); $('pauseNote').textContent = ''; refresh(); });
// feedback bar: what is typed goes to the 10x Blocker team as written, so it says so before anything is sent
const FB_PRIVACY = 'Sent to the 10x Blocker team as you typed it, with the version number and nothing else. Leave out anything private.';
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
  if (r && r.ok) { $('fbText').value = ''; $('fbNote').textContent = r.sent ? 'Sent. Thank you!' : 'Saved. It will be sent as soon as the server can be reached.'; }
  else $('fbNote').textContent = (r && r.note) || 'Could not send that.';
});
// a small line until private windows are covered: after setup, never inside a private window (it runs there, so they
// are), and not while the lock is on (private windows are off then)
let privLocked = null;
async function renderPrivWarn(onboarded) {
  const w = $('privWarn');
  if (!onboarded || (tab && tab.incognito)) { w.hidden = true; return; }
  if (privLocked === null) { try { privLocked = (await chrome.management.getSelf()).installType === 'admin'; } catch (e) { privLocked = false; } }
  if (privLocked) { w.hidden = true; return; }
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
$('privFix').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }));
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('transp').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('transparency.html') }));

refresh();
setInterval(refresh, 3000);
