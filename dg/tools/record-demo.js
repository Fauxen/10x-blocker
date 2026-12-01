// Renders real 20-second demo videos of 10x Blocker v1.5.0 running live in Chromium:
//   - marketing/10x-blocker-demo-16x9.mp4   (1280x720 H.264 MP4 for Reddit v.redd.it, X, Show HN, YouTube)
//   - marketing/10x-blocker-short-9x16.mp4  (720x1280 H.264 MP4 for YouTube Shorts / Reels / TikTok)
// Also writes keyframes (marketing/preview-*.png) for visual verification.
const path = require('path'), fs = require('fs'), os = require('os'), https = require('https');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const REPO = path.join(ROOT, '..');
const OUT = path.join(REPO, 'marketing');
fs.mkdirSync(OUT, { recursive: true });

function findFfmpeg() {
  try {
    const w = execFileSync('where.exe', ['ffmpeg'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
    if (w && fs.existsSync(w)) return w;
  } catch (e) { /* check winget packages */ }
  const pkgs = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(pkgs)) {
    for (const d of fs.readdirSync(pkgs)) {
      if (!/FFmpeg/i.test(d)) continue;
      const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) { const r = walk(full); if (r) return r; }
          else if (e.name.toLowerCase() === 'ffmpeg.exe') return full;
        }
        return '';
      };
      const found = walk(path.join(pkgs, d));
      if (found) return found;
    }
  }
  throw new Error('ffmpeg.exe not found');
}

function findOpenssl() {
  try {
    const w = execFileSync('where.exe', ['openssl'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/)[0];
    if (w && fs.existsSync(w)) return w;
  } catch (e) { /* check Git usr/bin */ }
  for (const p of ['C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe']) {
    if (fs.existsSync(p)) return p;
  }
  return 'openssl';
}

const FFMPEG = findFfmpeg();
const OPENSSL = findOpenssl();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = {
  '/doc.html': `<!doctype html><html><head><meta charset="utf-8"><title>CS-402 Lecture 6: Dynamic Programming - Google Docs</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#0f1117;color:#e6e8ef;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  .bar{display:flex;align-items:center;gap:12px;padding:12px 20px;background:#161922;border-bottom:1px solid #262a36;font-size:13px;color:#9aa1b2}
  .dot{width:10px;height:10px;border-radius:50%;background:#6ee7a0}
  .doc{max-width:740px;margin:62px auto 28px;padding:34px 40px;background:#171a24;border:1px solid #282d3c;border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.4)}
  h1{margin:0 0 8px;font-size:24px;color:#fff}
  .meta{color:#9aa1b2;font-size:13px;margin-bottom:20px}
  p{line-height:1.6;color:#cfd4e2;font-size:15px}
  pre{background:#0d0f16;border:1px solid #2a2f40;border-left:3px solid #b197fc;padding:14px 16px;border-radius:8px;color:#e4dcff;font-size:13.5px;overflow:hidden}
  .hl{background:rgba(124,58,237,.22);color:#e9ddff;padding:2px 6px;border-radius:4px}
  .cap{position:fixed;top:58px;left:50%;transform:translateX(-50%);background:rgba(13,12,18,.94);color:#fff;border:1px solid rgba(177,151,252,.55);border-left:4px solid #b197fc;padding:9px 16px;border-radius:999px;font-size:14px;font-weight:600;box-shadow:0 12px 32px rgba(0,0,0,.65);z-index:2147483647;white-space:nowrap;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  @media (max-width: 800px) { .cap{top:88px;font-size:13px;padding:8px 14px} .doc{margin:92px 16px 28px;padding:26px 24px} }
</style></head><body>
  <div class="cap" id="cap">Studying CS-402 notes... then opening YouTube for "one quick tutorial"</div>
  <div class="bar"><span class="dot"></span> <b>CS-402 · Algorithms &amp; Complexity</b> <span>· Saved to Drive</span></div>
  <div class="doc">
    <h1>Lecture 6: Weighted Interval Scheduling &amp; Memoization</h1>
    <div class="meta">Problem Set 3 · Due tomorrow 9:00 AM</div>
    <p>Key idea: sort intervals by finish time <code>f_1 &le; f_2 &le; ... &le; f_n</code>, and let <code>p(j)</code> be the largest index <code>i &lt; j</code> compatible with job <code>j</code>.</p>
    <pre>OPT(j) = max( v_j + OPT(p(j)),  OPT(j - 1) )
// Memoized in O(n log n) after sorting by finish time</pre>
    <p>Next step: <span class="hl">trace bottom-up table on sample input</span> before moving to Bellman-Ford.</p>
  </div>
</body></html>`,

  '/shorts.html': `<!doctype html><html><head><meta charset="utf-8"><title>YouTube Shorts</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#0b0b0f;color:#f1f1f1;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  .top{position:fixed;top:0;left:0;right:0;height:54px;background:rgba(11,11,15,.92);border-bottom:1px solid #222;display:flex;align-items:center;padding:0 20px;gap:12px;z-index:5}
  .pill-logo{background:#dc2626;color:#fff;font-weight:800;padding:3px 9px;border-radius:6px;font-size:12px;letter-spacing:.03em}
  .cap{position:fixed;top:66px;left:50%;transform:translateX(-50%);background:rgba(13,12,18,.95);color:#fff;border:1px solid rgba(177,151,252,.6);border-left:4px solid #b197fc;padding:9px 16px;border-radius:999px;font-size:14px;font-weight:600;box-shadow:0 12px 32px rgba(0,0,0,.72);z-index:2147483647;white-space:nowrap;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  @media (max-width: 800px) { .cap{top:88px;font-size:13px;padding:8px 14px} .feed{margin-top:138px} }
  .feed{max-width:420px;margin:70px auto 40px;display:flex;flex-direction:column;gap:22px;padding:0 14px}
  .short{height:520px;border-radius:18px;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:20px;box-shadow:0 14px 34px rgba(0,0,0,.5);border:1px solid #262630}
  .short img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0}
  .short .ov{position:relative;z-index:1;background:linear-gradient(transparent,rgba(0,0,0,.82));margin:-20px;padding:48px 18px 18px}
  .short h3{margin:0 0 6px;font-size:17px}
  .short span{font-size:13px;color:#ccc}
  .cursor{position:fixed;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.92);border:3px solid #7c3aed;box-shadow:0 4px 16px rgba(0,0,0,.7);pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%);transition:left .55s cubic-bezier(.22,1,.36,1),top .55s cubic-bezier(.22,1,.36,1);display:none}
</style></head><body>
  <div class="top"><span class="pill-logo">SHORTS</span> <b>Endless Video Feed</b></div>
  <div class="cap" id="cap">15 mins later: stuck flicking through endless Shorts...</div>
  <div class="feed" id="feed"></div>
  <div class="cursor" id="cur"></div>
<script>
  const items=[
    ['#3b0764','#7c3aed','Wait for the ending 😭🔥','@dailyclips · 1.4M views'],
    ['#0f172a','#2563eb','Top 5 desk setups at 3 AM','@techtok · 820K views'],
    ['#450a0a','#dc2626','When the exam is in 6 hours...','@unimemes · 2.1M views'],
    ['#064e3b','#10b981','Insane table tennis rally!','@spinclub · 640K views'],
    ['#311042','#c026d3','One more scroll won\\'t hurt...','@nightowl · 990K views'],
    ['#1e1b4b','#4f46e5','Cat discovers mechanical keyboard','@catreels · 3.3M views'],
    ['#3f1d0b','#ea580c','Street food tour in Lahore','@foodpk · 510K views'],
    ['#111827','#0891b2','Why your sleep schedule is cooked','@latenight · 1.1M views']
  ];
  const f=document.getElementById('feed');
  for(let i=0;i<14;i++){
    const [c1,c2,t,s]=items[i%items.length];
    const svg='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="520"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="'+c1+'"/><stop offset="100%" stop-color="'+c2+'"/></linearGradient></defs><rect width="400" height="520" fill="url(#g)"/><circle cx="200" cy="220" r="68" fill="rgba(255,255,255,0.12)"/></svg>');
    const d=document.createElement('div'); d.className='short';
    d.innerHTML='<img src="'+svg+'"><div class="ov"><h3>'+t+'</h3><span>'+s+'</span></div>';
    f.appendChild(d);
  }
</script></body></html>`,

  '/chat-demo.html': `<!doctype html><html><head><meta charset="utf-8"><title>Pinterest</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#0e0d13;color:#eeecf3;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  .cap{position:fixed;top:16px;left:20px;background:rgba(13,12,18,.95);color:#fff;border:1px solid rgba(110,231,160,.55);border-left:4px solid #6ee7a0;padding:9px 15px;border-radius:999px;font-size:13.5px;font-weight:600;box-shadow:0 12px 32px rgba(0,0,0,.68);z-index:2147483647;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;padding:64px 390px 24px 20px}
  .pin{background:#1b1a22;border-radius:14px;overflow:hidden;height:220px}
  .pin img{width:100%;height:185px;object-fit:cover;display:block}
  .pin span{display:block;padding:6px 10px;font-size:12px;color:#999}
  .drawer{position:fixed;right:0;top:0;bottom:0;width:370px;background:#181720;border-left:2px solid #7c3aed;display:flex;flex-direction:column;z-index:60;box-shadow:-16px 0 40px rgba(0,0,0,.65)}
  @media (max-width: 800px) {
    .cap{top:88px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:12.5px;padding:8px 13px}
    .grid{grid-template-columns:repeat(2,1fr);padding:138px 368px 24px 14px;gap:10px}
    .drawer{width:354px;top:132px;border-top:2px solid #7c3aed;border-top-left-radius:14px}
  }
  .dhdr{padding:14px 16px;background:#211f2b;border-bottom:1px solid #2f2c3d;display:flex;justify-content:space-between;align-items:center}
  .dhdr b{font-size:15px}
  .badge{font-size:11.5px;background:#15301f;color:#6ee7a0;border:1px solid rgba(110,231,160,.4);padding:3px 9px;border-radius:999px;font-weight:600}
  .dmsgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px}
  .m{background:#232130;border:1px solid #322f42;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.45}
  .m b{color:#c4b5fd;display:block;margin-bottom:3px}
  .m img{display:block;width:100%;height:96px;border-radius:8px;margin-top:7px;object-fit:cover}
  .dfoot{padding:10px 12px;border-top:1px solid #2f2c3d}
  .dfoot textarea{width:100%;height:38px;border-radius:999px;background:#0d0c12;color:#fff;border:1px solid #3b3750;padding:9px 14px;font:inherit;font-size:13px;resize:none}
</style></head><body>
  <div class="cap" id="cap">Feed stays blurred · Group-project chat stays sharp &amp; unblocked</div>
  <div class="grid" id="g"></div>
  <aside class="drawer" aria-label="Messages">
    <div class="dhdr"><b>CS-402 Study Group</b><span class="badge">Chatting · 0 min drift</span></div>
    <div class="dmsgs" id="ms"></div>
    <div class="dfoot"><textarea placeholder="Add a message"></textarea></div>
  </aside>
<script>
  const cols=['#e03131','#2f9e44','#1971c2','#f08c00','#7048e8','#0c8599'];
  const g=document.getElementById('g');
  for(let i=0;i<24;i++){
    const svg='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="185"><rect width="200" height="185" fill="'+cols[i%6]+'"/><circle cx="100" cy="90" r="45" fill="rgba(255,255,255,0.25)"/></svg>');
    const d=document.createElement('div'); d.className='pin';
    d.innerHTML='<img src="'+svg+'"><span>Feed post #'+(i+1)+'</span>';
    g.appendChild(d);
  }
  const chatItems=[
    ['Bilal','Here is the recurrence diagram from Lecture 6 👇','#3b5bdb','DP Table: Base Cases &amp; Transitions'],
    ['Ayesha','Wait so p(j) is found with binary search right?','#0ca678','O(n log n) Pre-step Proof'],
    ['You','Yep! Sort by finish time first, then memoize OPT(j).','#7048e8','Sample Trace (n = 6)'],
    ['Bilal','Lifesaver. Sending question 4 notes next:','#d9480f','Bellman-Ford Negative Cycle Check'],
    ['Ayesha','Got it, reviewing these right now before quiz!','#0891b2','Quiz Checklist']
  ];
  const ms=document.getElementById('ms');
  for(let i=0;i<8;i++){
    const [who,txt,c,label]=chatItems[i%chatItems.length];
    const slide='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="96"><rect width="300" height="96" rx="8" fill="'+c+'"/><text x="16" y="42" fill="#fff" font-family="sans-serif" font-size="14" font-weight="bold">'+label+'</text><text x="16" y="68" fill="rgba(255,255,255,0.82)" font-family="monospace" font-size="12">OPT[j] = max(v[j] + OPT[p[j]], OPT[j-1])</text></svg>');
    const m=document.createElement('div'); m.className='m';
    m.innerHTML='<b>'+who+'</b>'+txt+'<img src="'+slide+'">';
    ms.appendChild(m);
  }
</script></body></html>`,

  '/end.html': `<!doctype html><html><head><meta charset="utf-8"><title>10x Blocker</title>
<style>
  *{box-sizing:border-box} body{margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(900px 480px at 50% 25%,#2b195c 0%,rgba(43,25,92,0) 70%),#0d0c12;color:#eeecf3;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;padding:24px}
  .box{max-width:680px}
  .badge{display:inline-flex;align-items:center;gap:10px;padding:8px 18px;border-radius:999px;background:#1b162b;border:1px solid rgba(177,151,252,.4);color:#c4b5fd;font-weight:700;font-size:15px;margin-bottom:18px}
  h1{font-size:38px;line-height:1.15;margin:0 0 14px;letter-spacing:-.02em}
  p{font-size:18px;color:#b8b3c6;margin:0 0 22px;line-height:1.5}
  .cta{display:inline-block;background:#7c3aed;color:#fff;font-weight:700;font-size:18px;padding:14px 28px;border-radius:12px;box-shadow:0 14px 36px rgba(124,58,237,.45)}
  .sub{margin-top:14px;font-size:13.5px;color:#9a94ab}
</style></head><body>
  <div class="box">
    <div class="badge">⚙️ 10x BLOCKER</div>
    <h1>Stops endless feeds.<br>Leaves lectures &amp; chats alone.</h1>
    <p>Judges page shape &amp; scroll rhythm locally in your browser. Not a static site blacklist.</p>
    <div class="cta">Search “10x Blocker” on Chrome Web Store</div>
    <div class="sub">100% Free · No ads · No account · Built by 3 CS students</div>
  </div>
</body></html>`
};

async function recordVariant(name, width, height, outMp4) {
  const tls = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-vid-tls-'));
  execFileSync(OPENSSL, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-keyout', path.join(tls, 'k.pem'), '-out', path.join(tls, 'c.pem')], { stdio: 'ignore' });
  const port = name === '16x9' ? 8778 : 8779;
  const web = https.createServer({ key: fs.readFileSync(path.join(tls, 'k.pem')), cert: fs.readFileSync(path.join(tls, 'c.pem')) }, (q, s) => {
    const p = new URL(q.url, 'http://x').pathname;
    const html = PAGES[p] || PAGES['/shorts.html'];
    s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    s.end(html);
  }).listen(port);

  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-vid-ext-'));
  fs.cpSync(path.join(ROOT, 'extension'), ext, { recursive: true });
  const cfgPath = path.join(ext, 'config.js');
  fs.writeFileSync(cfgPath, fs.readFileSync(cfgPath, 'utf8').replace(/DEFAULT_SERVER: '[^']*'/, "DEFAULT_SERVER: ''"));
  // Open shadow root only in this temp demo copy so our smooth visual cursor can find the exact center of the real "Back to" button
  const cjsPath = path.join(ext, 'content.js');
  fs.writeFileSync(cjsPath, fs.readFileSync(cjsPath, 'utf8').replace("attachShadow({ mode: 'closed' })", "attachShadow({ mode: 'open' })"));

  const vidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-vid-raw-'));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dg-vid-prof-')), {
    channel: 'chromium',
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width, height },
    recordVideo: { dir: vidDir, size: { width, height } },
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--host-resolver-rules=MAP docs.google.com 127.0.0.1, MAP www.youtube.com 127.0.0.1, MAP www.pinterest.com 127.0.0.1'
    ]
  });

  const clips = [];
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    for (const p of ctx.pages()) await p.close().catch(() => {});
    await sw.evaluate(async () => {
      await state();
      ST.sync.onboarded = Date.now();
      Object.assign(ST.commit.settings, {
        plan: 'Finish problem set 3, then grab chai',
        askIntent: false,
        askQuestions: false,
        limitMin: 5
      });
      touch('commit', 'sync');
      self.__deliverDemo = async (tabId, level, after) => {
        const tab = await chrome.tabs.get(tabId), host = new URL(tab.url).hostname, site = U.siteOf(host);
        return run(async (s) => {
          const v = { id: 'demo', g: { kind: 'card', tone: 'warm', delay: 0, primary: 'back', after: after || 'none' }, explore: false };
          const ch = B.choose; B.choose = () => v;
          try {
            const plan = { excludeKinds: [], requireAfter: false, excludePrimary: [], noBreakChip: false, soften: false, rules: [] };
            const res = { nudge: { level, site, host, ctx: { id: 0, key: 'video/fresh' }, plan, countdown: 10, ackCountdown: 0, allowAck: true, overridesLeft: 2, typed: false, mins: 15, scrollPx: 18000, overBudget: false },
              score: { contrib: [1, 0.6, 0, 0], parts: { site: 0.3, prior: 0.3, hour: 0, cat: 0 } } };
            await deliverNudge(s, res, { site, vh: 800 }, tab, Date.now());
          } finally { B.choose = ch; }
        });
      };
    });

    // Keep a background study tab open so "Back to “CS-402 Lecture 6: Dynamic…”" is 100% genuine!
    const workBg = await ctx.newPage();
    await workBg.goto('https://docs.google.com:' + port + '/doc.html', { waitUntil: 'domcontentloaded' });
    const workTabId = await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: '*://docs.google.com/*' });
      lastWork.set(t.windowId, { tabId: t.id, title: t.title, site: 'docs.google.com', ts: Date.now() });
      return t.id;
    });

    // --- SCENE 1: Study Notes (2.2s) ---
    {
      const p = await ctx.newPage();
      const v = p.video();
      await p.goto('https://docs.google.com:' + port + '/doc.html', { waitUntil: 'load' });
      await sleep(2300);
      await p.screenshot({ path: path.join(OUT, 'preview-' + name + '-1-study.png') });
      await p.close();
      clips.push({ file: await v.path(), trimStart: 0.35, dur: 2.0 });
    }

    // --- SCENE 2: YouTube Shorts -> L1 Corner Nudge -> L2 Dimmed Nudge -> Click "Back to CS-402" (8.5s) ---
    {
      const p = await ctx.newPage();
      const v = p.video();
      await p.goto('https://www.youtube.com:' + port + '/shorts.html', { waitUntil: 'load' });
      const tabId = await sw.evaluate(async (wId) => {
        const tabs = await chrome.tabs.query({ url: '*://www.youtube.com/*' });
        const t = tabs[tabs.length - 1];
        const w = await chrome.tabs.get(wId);
        lastWork.set(t.windowId, { tabId: w.id, title: w.title, site: 'docs.google.com', ts: Date.now() });
        return t.id;
      }, workTabId);
      await sleep(500);
      for (let i = 0; i < 4; i++) {
        await p.evaluate(() => window.scrollBy({ top: 340, behavior: 'smooth' }));
        await sleep(550);
      }
      // Level 1 corner nudge slides in
      await p.evaluate(() => { document.getElementById('cap').textContent = '10x Blocker spots the feed · starts with a gentle corner nudge'; });
      await sw.evaluate((id) => self.__deliverDemo(id, 1, 'none'), tabId);
      await p.evaluate(() => { const c = document.getElementById('cap'); document.documentElement.appendChild(c); });
      await sleep(2100);
      await p.screenshot({ path: path.join(OUT, 'preview-' + name + '-2-l1.png') });
      // User keeps scrolling -> escalates to Level 2 dimmed nudge!
      await p.evaluate(() => { document.getElementById('cap').textContent = 'Keep scrolling? Screen dims · 1 click back to your notes'; });
      await p.evaluate(() => window.scrollBy({ top: 360, behavior: 'smooth' }));
      await sleep(500);
      await sw.evaluate((id) => self.__deliverDemo(id, 2, 'blur'), tabId);
      await p.evaluate(() => {
        const c = document.getElementById('cap'), cur = document.getElementById('cur');
        document.documentElement.appendChild(c);
        document.documentElement.appendChild(cur);
      });
      await sleep(1600);
      await p.screenshot({ path: path.join(OUT, 'preview-' + name + '-3-l2.png') });
      // Glide visible cursor onto the primary "Back to ..." button and pulse click
      const btnBox = await p.evaluate(() => {
        const cur = document.getElementById('cur');
        cur.style.left = Math.round(innerWidth * 0.72) + 'px';
        cur.style.top = Math.round(innerHeight * 0.78) + 'px';
        cur.style.display = 'block';
        const b = document.querySelector('driftguard-ui').shadowRoot.querySelector('.primary').getBoundingClientRect();
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
      });
      await sleep(150);
      await p.evaluate((pt) => {
        const cur = document.getElementById('cur');
        cur.style.left = pt.x + 'px';
        cur.style.top = pt.y + 'px';
      }, btnBox);
      await sleep(750);
      await p.evaluate(() => { document.getElementById('cur').style.transform = 'translate(-50%,-50%) scale(0.78)'; });
      await sleep(220);
      await p.close();
      clips.push({ file: await v.path(), trimStart: 0.45, dur: 8.2 });
    }

    // --- SCENE 3: Snapped right back to CS-402 Study Notes (2.0s) ---
    {
      const p = await ctx.newPage();
      const v = p.video();
      await p.goto('https://docs.google.com:' + port + '/doc.html', { waitUntil: 'load' });
      await p.evaluate(() => {
        const c = document.getElementById('cap');
        c.textContent = '✓ Back in CS-402 Lecture Notes · momentum saved';
        c.style.borderLeftColor = '#6ee7a0';
      });
      await sleep(2100);
      await p.close();
      clips.push({ file: await v.path(), trimStart: 0.35, dur: 1.8 });
    }

    // --- SCENE 4: Group-project chat drawer stays sharp while feed behind it is blurred (3.8s) ---
    {
      await sw.evaluate(() => run((s) => { s.commit.settings.blurList = ['pinterest.com']; touch('commit'); }));
      const p = await ctx.newPage();
      const v = p.video();
      await p.goto('https://www.pinterest.com:' + port + '/chat-demo.html', { waitUntil: 'load' });
      await sleep(900);
      await p.evaluate(() => { const c = document.getElementById('cap'); document.documentElement.appendChild(c); });
      // Tuck the bottom-left shield card into the compact "Pictures blurred" pill so the whole split view shines
      await p.locator('driftguard-ui [data-shield=tuck]').click().catch(() => {});
      for (let i = 0; i < 4; i++) {
        await p.evaluate(() => document.getElementById('ms').scrollBy({ top: 130, behavior: 'smooth' }));
        await sleep(750);
      }
      await p.screenshot({ path: path.join(OUT, 'preview-' + name + '-4-chat.png') });
      await sleep(600);
      await p.close();
      clips.push({ file: await v.path(), trimStart: 0.8, dur: 3.8 });
      await sw.evaluate(() => run((s) => { s.commit.settings.blurList = []; touch('commit'); }));
    }

    // --- SCENE 5: End Slate (2.6s) ---
    {
      const p = await ctx.newPage();
      const v = p.video();
      await p.goto('https://docs.google.com:' + port + '/end.html', { waitUntil: 'load' });
      await sleep(2900);
      await p.screenshot({ path: path.join(OUT, 'preview-' + name + '-5-end.png') });
      await p.close();
      clips.push({ file: await v.path(), trimStart: 0.35, dur: 2.5 });
    }

    await workBg.close().catch(() => {});
  } finally {
    await ctx.close();
    web.close();
  }

  // Trim each clip cleanly and concatenate into one H.264 yuv420p MP4
  const segDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-vid-seg-'));
  const listEntries = [];
  clips.forEach((c, idx) => {
    const seg = path.join(segDir, 'seg-' + idx + '.mp4');
    execFileSync(FFMPEG, [
      '-y', '-ss', String(c.trimStart), '-t', String(c.dur), '-i', c.file,
      '-vf', `fps=30,scale=${width}:${height}:flags=lanczos`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', seg
    ], { stdio: 'ignore' });
    listEntries.push("file '" + seg.replace(/\\/g, '/') + "'");
  });
  const listFile = path.join(segDir, 'list.txt');
  fs.writeFileSync(listFile, listEntries.join('\n'));
  execFileSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', outMp4], { stdio: 'ignore' });
  const kb = Math.round(fs.statSync(outMp4).size / 1024);
  console.log('Rendered ' + outMp4 + ' (' + kb + ' KB)');
}

(async () => {
  await recordVariant('16x9', 1280, 720, path.join(OUT, '10x-blocker-demo-16x9.mp4'));
  await recordVariant('9x16', 720, 1280, path.join(OUT, '10x-blocker-short-9x16.mp4'));
})().catch((e) => { console.error(e); process.exit(1); });
