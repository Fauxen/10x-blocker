const $ = (id) => document.getElementById(id);
let qrBroken = false; // a QR named in config.js but missing from the build: hide it rather than show a broken picture
// Two views on one page: the choice ("International" / "From PK"), and #pk. From PK offers, in this order: the Raast QR
// (scan with any bank or wallet app, type rupees), a rupee checkout, or else the international one, charged in dollars.
function render() {
  const t = DG_TIP(self.DG_CONFIG), qr = qrBroken ? '' : t.qr, card = t.pkUrl || t.abroad;
  const any = !!(card || qr), pk = any && location.hash === '#pk';
  $('choose').hidden = !any || pk;
  $('pkView').hidden = !pk;
  $('intl').hidden = !t.abroad;
  if (t.abroad) $('intl').href = t.abroad;
  $('pkSub').textContent = qr ? 'Scan a QR, pay in rupees' : t.pkUrl ? 'In rupees' : 'Card, charged in dollars';
  $('pkQr').hidden = !qr;
  if (qr && $('qrImg').getAttribute('src') !== qr) $('qrImg').src = qr;
  // their app shows the account title before they send; say so, so a stranger's name is not a surprise, without
  // printing it here unless TIP_PK_NAME is set
  $('pkName').textContent = !qr ? '' : t.name ? ' Before you send, your app shows the name “' + t.name + '”.'
    : ' Before you send, your app shows the account holder’s name: one of the three students who make 10x Blocker.';
  $('pkCard').hidden = !card;
  $('pkCardHead').hidden = !qr; // with a QR, the card is the second way, for anyone without their phone
  $('pkRupees').hidden = !t.pkUrl || !!qr;
  $('pkDollars').hidden = !!t.pkUrl;
  $('pkLink').href = card || '';
  $('pkLink').textContent = t.pkUrl ? 'Pay in rupees' : 'Pay by card';
  $('pkLink').classList.toggle('primary', !qr);
  $('pkCardGuide').hidden = !card || !!t.pkUrl; // on Gumroad (the card checkout) the guide comes with the receipt
  $('other').hidden = !card;
  $('none').hidden = any;
  $('did').hidden = !any;
}
// for anyone who can't pay: passing it on is the other way to help (src/core/share.js says whether there is a link)
(async () => {
  let me = null;
  try { me = await chrome.management.getSelf(); } catch (e) { /* none */ }
  const ok = !!(self.DG && self.DG.Share && self.DG.Share.link(self.DG_CONFIG, me));
  $('shareLine').hidden = !ok;
  if (ok) $('shareLink').href = chrome.runtime.getURL('share.html');
})();
// A Raast transfer has no store to send the guide, so it comes from here, on their word, like "Already supported"; and
// saying they sent it is saying they supported, so the rare "Is it helping?" stops
$('guide').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'supported' }, () => { void chrome.runtime.lastError; });
  $('guideNote').textContent = 'Thank you! The guide opened in a new tab. 10x Blocker won’t ask again.';
});
// 10x Blocker can't see payments, so someone who has paid says so here, and the occasional "Is it helping?" stops
$('didBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'supported' }, () => {
    void chrome.runtime.lastError;
    $('did').textContent = 'Thank you! 10x Blocker won’t ask again.';
  });
});
$('qrImg').addEventListener('error', () => { qrBroken = true; render(); });
addEventListener('hashchange', () => { render(); const h = document.querySelector('section:not([hidden]) h1'); if (h) h.focus(); });
render();
