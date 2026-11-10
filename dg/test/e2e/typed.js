// Typed-sentence screen on a hostile page: the page eats the space bar and steals focus on "n", like YouTube / X.
// Runs twice: the real extension, and a copy without keyguard.js, to show the difference.
// usage: node test/e2e/typed.js
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const PORT = 8771;
const PAGE = `<!doctype html><html><body style="height:3000px"><input id="q" placeholder="site search">
<script>
  window.seenCap = 0; window.seenBub = 0;
  window.addEventListener('keydown', (e) => { seenCap++; if (e.key === ' ') e.preventDefault(); }, true);
  document.addEventListener('keydown', (e) => { seenBub++; if (e.key === ' ') e.preventDefault(); if (e.key === 'n') document.getElementById('q').focus(); });
</script></body></html>`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(ext, label) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-typed-'));
  const ctx = await chromium.launchPersistentContext(prof, { channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext] });
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    await sw.evaluate(() => { globalThis.__acts = []; chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'action') globalThis.__acts.push(m); }); });
    const page = await ctx.newPage();
    await page.goto('http://127.0.0.1:' + PORT + '/');
    await page.bringToFront();
    await sleep(800);
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
      await chrome.tabs.sendMessage(t.id, { type: 'nudge', id: 'typedtest', level: 3, typed: true, allowAck: false, overridesLeft: 2, snoozeMin: 5, countdown: 0,
        spec: { kind: 'card', title: 'Test', primary: 'close', primaryLabel: 'Close this tab', delay: 0 } });
    });
    await sleep(300);
    for (let i = 0; i < 5; i++) await page.keyboard.press('Tab'); // primary -> 4 reason chips -> the text box
    await page.keyboard.type('I choose to keep scrolling', { delay: 15 });
    await page.keyboard.press('Enter');
    await sleep(500);
    const acts = await sw.evaluate(() => globalThis.__acts);
    const seen = await page.evaluate(() => ({ cap: window.seenCap, bub: window.seenBub, siteBoxFocused: document.activeElement && document.activeElement.id === 'q', siteBox: document.getElementById('q').value }));
    const keep = acts.find((a) => a.action === 'keep');
    console.log(label + ': keep sent=' + !!keep + (keep ? ' (reasonLen ' + keep.reasonLen + ')' : '') +
      ' | page saw keydowns: capture ' + seen.cap + ', bubble ' + seen.bub + ' | focus stolen=' + seen.siteBoxFocused + ' | text leaked into site box="' + seen.siteBox + '"');
    return !!keep && keep.reasonLen === 26 && seen.cap === 0 && seen.bub === 0 && !seen.siteBoxFocused;
  } finally { await ctx.close(); }
}

(async () => {
  const web = http.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(PAGE); }).listen(PORT);
  const real = path.join(ROOT, 'extension');
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-noguard-'));
  fs.cpSync(real, old, { recursive: true });
  const man = JSON.parse(fs.readFileSync(path.join(old, 'manifest.json'), 'utf8'));
  man.content_scripts = man.content_scripts.filter((c) => !c.js.includes('keyguard.js'));
  fs.writeFileSync(path.join(old, 'manifest.json'), JSON.stringify(man));
  let ok;
  try {
    await run(old, 'without keyguard');
    ok = await run(real, 'with keyguard   ');
  } finally { web.close(); }
  console.log(ok ? 'PASS typed sentence works on a hostile page' : 'FAIL');
  process.exit(ok ? 0 : 1);
})();
