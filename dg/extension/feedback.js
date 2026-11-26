// The "Tell us what it got wrong" window: one text box, sent through the same path as the popup's feedback bar.
const $ = (id) => document.getElementById(id);
const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || null); }));
$('t').focus();
$('close').addEventListener('click', () => window.close());
$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('t').value.trim();
  if (!text) { $('t').focus(); return; }
  $('send').disabled = true; $('note').textContent = 'Sending…';
  const r = await ask({ type: 'feedback', text: 'That’s wrong: ' + text });
  $('send').disabled = false;
  if (r && r.ok) {
    $('t').value = '';
    $('note').textContent = r.sent ? 'Sent. Thank you!' : 'Saved. It will be sent as soon as the server can be reached.';
    setTimeout(() => window.close(), r.sent ? 1800 : 3500);
  } else $('note').textContent = (r && r.note) || 'Could not send that.';
});
