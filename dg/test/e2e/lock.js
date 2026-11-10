// "Lock it on" in a real Chromium: the policies from the lock file (src/core/lockfile.js), applied the way Linux reads
// them (a JSON file under /etc instead of the Windows registry), with 10x Blocker force-installed from a local update
// server (on Windows it comes from the store). The checks read Chrome's own pages (chrome://extensions-internals,
// chrome://extensions, chrome://policy), because Playwright doesn't hand over the pages or background of an extension
// it didn't load itself. The Settings card's states are checked in audit.js ("lock"). Run as root, from dg/:
//   docker run --rm --ipc=host -v "${PWD}:/app:ro" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/lock.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const LF = require('../../extension/src/core/lockfile.js');
const ROOT = path.join(__dirname, '..', '..'), PORT = 8799, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra).slice(0, 300))); };
const deepText = () => { const walk = (r) => [...r.childNodes].map((n) => n.nodeType === 3 ? n.textContent : n.shadowRoot ? walk(n.shadowRoot) + walk(n) : n.childNodes ? walk(n) : '').join(' '); return walk(document); };

(async () => {
  // pack the extension, and work out its id from the key, as the browser does
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-')), ext = path.join(work, 'ext');
  fs.cpSync(path.join(ROOT, 'extension'), ext, { recursive: true });
  execFileSync(chromium.executablePath(), ['--no-sandbox', '--headless=new', '--pack-extension=' + ext], { stdio: 'ignore', timeout: 60000 });
  const der = crypto.createPublicKey(crypto.createPrivateKey(fs.readFileSync(ext + '.pem', 'utf8'))).export({ type: 'spki', format: 'der' });
  const id = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  const version = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8')).version, crx = fs.readFileSync(ext + '.crx');
  const asked = [];
  const srv = http.createServer((q, s) => {
    asked.push(q.url.split('?')[0]);
    if (q.url.startsWith('/updates.xml')) { s.writeHead(200, { 'Content-Type': 'text/xml' }); return s.end("<?xml version='1.0' encoding='UTF-8'?><gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'><app appid='" + id + "'><updatecheck codebase='http://127.0.0.1:" + PORT + "/ext.crx' version='" + version + "' /></app></gupdate>"); }
    if (q.url.startsWith('/ext.crx')) { s.writeHead(200, { 'Content-Type': 'application/x-chrome-extension' }); return s.end(crx); }
    s.writeHead(404); s.end();
  }).listen(PORT);

  // the lock file's own values, as policies (only the download address is the local one)
  const reg = LF.lockReg({ browser: 'chrome', id });
  const val = (name) => (reg.match(new RegExp('^"' + name + '"=(.*)$', 'm')) || [])[1];
  const settings = JSON.parse(val('ExtensionSettings').slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  settings[id].update_url = 'http://127.0.0.1:' + PORT + '/updates.xml';
  const dword = (v) => parseInt(String(v).replace('dword:', ''), 16);
  const policy = { ExtensionSettings: settings, IncognitoModeAvailability: dword(val('IncognitoModeAvailability')),
    BrowserGuestModeEnabled: !!dword(val('BrowserGuestModeEnabled')), BrowserAddPersonEnabled: !!dword(val('BrowserAddPersonEnabled')) };
  for (const d of ['/etc/chromium/policies/managed', '/etc/opt/chrome/policies/managed', '/etc/opt/chrome_for_testing/policies/managed']) {
    fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '10x-blocker-lock.json'), JSON.stringify(policy));
  }

  // (Playwright switches extensions and background networking off by default; a policy install needs both)
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'lockprof-')), { channel: 'chromium', headless: true,
    ignoreDefaultArgs: ['--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-default-apps'] });
  try {
    const p = await ctx.newPage();
    let info = null;
    for (let i = 0; i < 30 && !info; i++) {
      await p.goto('chrome://extensions-internals'); await sleep(1000);
      try { info = JSON.parse(await p.evaluate(() => document.body.innerText.slice(document.body.innerText.indexOf('[')))).find((x) => x.id === id) || null; } catch (e) { info = null; }
    }
    check('the policy installs 10x Blocker by itself, from the update address it names', !!info && /POLICY/.test(String(info.location)) && asked.includes('/ext.crx'), info && { location: info.location, asked });
    check('...switched on, with nothing disabling it', !!info && Array.isArray(info.disable_reasons) && info.disable_reasons.length === 0, info && info.disable_reasons);
    await p.goto('chrome://extensions/?id=' + id); await sleep(1500);
    const ui = await p.evaluate(() => {
      const deep = (root, sel) => { const f = root.querySelector(sel); if (f) return f; for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const x = deep(el.shadowRoot, sel); if (x) return x; } return null; };
      const t = deep(document, '#enableToggle'), rm = deep(document, '#removeButton');
      return { toggle: !!t, toggleDisabled: !!t && (t.disabled || t.hasAttribute('disabled')), remove: !!rm && !rm.hidden && getComputedStyle(rm).display !== 'none' };
    });
    const etext = (await p.evaluate(deepText)).replace(/\s+/g, ' ');
    check('on chrome://extensions its on-switch is locked, there is no Remove, and it says an administrator installed it', ui.toggle && ui.toggleDisabled && !ui.remove && /administrator|organization|policy/i.test(etext), ui);
    await p.goto('chrome://policy'); await sleep(2000);
    const ptext = (await p.evaluate(deepText)).replace(/\s+/g, ' ');
    const ok = (n) => new RegExp(n + ' .{0,400}?Status OK').test(ptext);
    check('Chrome takes all four of the lock\'s policies, each with status OK', ['ExtensionSettings', 'IncognitoModeAvailability', 'BrowserGuestModeEnabled', 'BrowserAddPersonEnabled'].every(ok),
      ['ExtensionSettings', 'IncognitoModeAvailability', 'BrowserGuestModeEnabled', 'BrowserAddPersonEnabled'].map((n) => n + ':' + ok(n)));
  } catch (e) { check('ran to the end', false, String(e && e.message || e)); }
  finally { await ctx.close().catch(() => {}); srv.close(); }
  console.log(fails ? 'LOCK FAILED (' + fails + ')' : 'LOCK OK');
  process.exit(fails ? 1 : 0);
})();
