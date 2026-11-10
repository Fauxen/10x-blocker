const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
(async () => {
  const t = await ask({ type: 'transparency' });
  if (!t) return;
  $('mode').textContent = t.mode === 'share' ? 'You chose to receive and contribute. Server: ' + (t.server || 'not set yet') + '.' :
    t.mode === 'download' ? 'You chose to receive improvements only, so nothing is sent. Server: ' + (t.server || 'not set yet') + '.' :
      'You chose to learn only on this device. 10x Blocker makes no network connections.';
  $('epsModel').textContent = 'ε ≈ ' + t.budget.model + ', δ = ' + t.budget.delta;
  $('epsSite').textContent = 'ε = ' + t.budget.site;
  $('epsN').textContent = 'ε = ' + t.budget.perNudge + ' each';
  $('maxN').textContent = t.budget.maxNudges;
  $('bundle').textContent = t.bundle ? 'At ' + new Date(t.bundle.at).toLocaleString() + ': model v' + t.bundle.model + ', priors for ' + t.bundle.priors +
    ' sites, nudge catalog v' + t.bundle.catalog + (t.bundle.rejected ? '. The model in it was refused by this device: ' + t.bundle.rejected : '') + '.' : 'Nothing downloaded yet.';
  const box = $('outbox');
  if (!t.outbox.length) {
    const p = document.createElement('p'); p.className = 'small muted';
    p.textContent = 'Nothing has been sent from this browser.' + (t.mode === 'share' ? ' Answers waiting for the next report: ' + t.pendingGradient + '.' : '');
    box.appendChild(p);
  }
  for (const r of t.outbox) {
    const card = document.createElement('div');
    card.style.cssText = 'border-top:1px solid var(--line);padding:10px 0';
    const h = document.createElement('div');
    h.className = 'small';
    const tries = r.attempts || [];
    const said = (st) => (st ? 'server answered ' + st : 'no answer');
    h.textContent = new Date(r.t).toLocaleString() + ' → ' + r.url + ' (' + (r.status === null || r.status === undefined ? 'not sent yet' : said(r.status)) + '), about ' + r.day +
      (tries.length > 1 ? '. Sent ' + tries.length + ' times, the same bytes each time: ' + tries.map((x) => new Date(x.t).toLocaleTimeString() + ' ' + said(x.status)).join(', ') : '');
    const ul = document.createElement('ul'); ul.className = 'small muted';
    for (const line of r.lines) { const li = document.createElement('li'); li.textContent = line; ul.appendChild(li); }
    const pre = document.createElement('pre'); pre.textContent = JSON.stringify(r.payload, null, 1);
    card.append(h, ul, pre);
    box.appendChild(card);
  }
})();
