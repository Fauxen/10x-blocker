// The "Tell a friend" page: the message, editable, and one plain link per app (src/core/share.js builds them).
const $ = (id) => document.getElementById(id);
const SH = (self.DG || {}).Share;
let url = '';
function paint() {
  const text = $('msg').value.trim() || SH.message(url);
  const l = SH.links(text, url);
  $('wa').href = l.whatsapp; $('mail').href = l.email; $('tg').href = l.telegram; $('x').href = l.x; $('fb').href = l.facebook;
}
(async () => {
  let me = null;
  try { me = await chrome.management.getSelf(); } catch (e) { /* no answer: no store link */ }
  url = SH.link(self.DG_CONFIG, me);
  $('ready').hidden = !url; $('none').hidden = !!url;
  if (!url) return;
  $('msg').value = SH.message(url);
  paint();
  $('more').hidden = typeof navigator.share !== 'function'; // the system's own share list, where there is one
  $('msg').addEventListener('input', paint);
})();
$('copy').addEventListener('click', async () => {
  const text = $('msg').value.trim() || SH.message(url);
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    try { $('msg').select(); ok = document.execCommand('copy'); } catch (e2) { ok = false; }
  }
  $('note').textContent = ok ? 'Copied. Paste it anywhere.' : 'Couldn’t copy here: select the message and copy it yourself.';
});
$('more').addEventListener('click', () => {
  navigator.share({ title: '10x Blocker', text: $('msg').value.trim() || SH.message(url) }).catch(() => { /* closed without sharing */ });
});
