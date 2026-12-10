// 10x Blocker content script.
// 1) Measures HOW a page is being used, every 5 seconds, exactly as the v0.4.3 tester did (so the model trained on
//    those recordings stays valid): scroll / click / key COUNTS, mouse movement, video playing, and the page's shape
//    on screen (how many card-like items, how much of the screen is pictures or video versus text, how many new items
//    appear). It never reads or stores page text, which keys you press, or the URL (only the hostname goes to
//    10x Blocker's background, and it stays on your device). On a YouTube watch page it reads only the video's
//    category word, from YouTube's fixed list. Two more yes/no facts go with each window, so a chat is never taken
//    for a feed: "this is a messaging page" (DMs on a feed site, WhatsApp Web, Discord, email; worked out here from the
//    address, which is not sent) and "you were typing into a text box" (a count of key presses in text boxes, never
//    which keys).
// 2) Draws 10x Blocker's own UI on the page (nudges, blocks, the one-tap intent question, the occasional learning
//    question, the picture shield's card) inside a closed shadow root, using text only, and applies a nudge's
//    after-effect if you stay (colour off, or new posts blurred).
(() => {
  'use strict';
  if (window.top !== window) return;
  if (window.__driftguardV1) return;
  window.__driftguardV1 = true;

  const VER = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return ''; } })();
  // A private window (InPrivate / Incognito, only if you allowed 10x Blocker there) sends its windows like any other:
  // the background runs them on memory-only state that is never saved and never learned from (background.js, PV).
  const WINDOW_SECS = 5;
  // When 10x Blocker is updated, restarted or switched off, this copy of the script is cut off from it: it can no
  // longer ask the background for anything. Whatever it put on the page then comes down at once and scrolling is
  // unlocked, instead of leaving a screen whose buttons silently do nothing until the page is reloaded.
  let dead = false;
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  function orphaned() {
    if (dead) return;
    dead = true;
    const shown = !!(blockEl || nudgeEl || shieldEl);
    try { hideBlock(); hideNudge(); hideBar(); hideAsk(); hideSupport(); hideWrongOffer(); hideShield(); hideShieldPill(); setAfter('none'); } catch (e) { /* best effort */ }
    try { if (window.__dgShield) window.__dgShield.update({ adult: false, blurList: [], offUntil: 0 }); } catch (e) { /* best effort */ }
    if (shown) toast('10x Blocker is off on this page until you reload it.', 6000); // it asks for something, so it stays a little longer
  }
  const send = (msg) => new Promise((resolve) => {
    if (!alive()) { orphaned(); resolve(null); return; }
    try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; resolve(r || null); }); }
    catch (e) { orphaned(); resolve(null); }
  });

  // ---------------------------------------------------------------- UI host (created lazily, promoted to top layer so fullscreen video cannot hide nudges)
  let host = null, root = null;
  function promoteTopLayer(reStack) {
    if (!host || !host.isConnected || typeof host.showPopover !== 'function') return;
    if (reStack && !(document.fullscreenElement || document.webkitFullscreenElement)) return;
    const f = reStack && root ? root.activeElement : null;
    const sel = f && 'selectionStart' in f ? [f.selectionStart, f.selectionEnd] : null;
    if (reStack) { try { host.hidePopover(); } catch (e) { /* not open yet */ } }
    try { host.showPopover(); } catch (e) { /* already open or unsupported */ }
    if (f && f.isConnected) { try { f.focus({ preventScroll: true }); if (sel && sel[0] !== null) f.setSelectionRange(sel[0], sel[1]); } catch (e) { /* ignore */ } }
  }
  function exitMediaModes() {
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { /* ignore */ }
    try { if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen(); } catch (e) { /* ignore */ }
    try { if (document.pictureInPictureElement && document.exitPictureInPicture) document.exitPictureInPicture().catch(() => {}); } catch (e) { /* ignore */ }
  }
  function ui() {
    // a page that rebuilds itself can throw our host element away; put it back rather than draw into nothing
    if (root) {
      if (!host.isConnected) { (document.documentElement || document.body).appendChild(host); promoteTopLayer(false); }
      return root;
    }
    host = document.createElement('driftguard-ui');
    host.setAttribute('data-driftguard', 'ui');
    try { host.setAttribute('popover', 'manual'); } catch (e) { /* older browser */ }
    host.style.cssText = 'all: initial; position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: transparent; overflow: visible; z-index: 2147483647; pointer-events: none; display: block;';
    root = host.attachShadow({ mode: 'closed' });
    const st = document.createElement('style');
    st.textContent = CSS;
    root.appendChild(st);
    (document.documentElement || document.body).appendChild(host);
    promoteTopLayer(false);
    window.__dgHost = host; // keyguard.js stops key events inside this host before the page can see them
    return root;
  }
  const onFsChange = () => { if (saved || shieldStops()) exitMediaModes(); else promoteTopLayer(true); };
  document.addEventListener('fullscreenchange', onFsChange, true);
  document.addEventListener('webkitfullscreenchange', onFsChange, true);
  // Enter in a typed box presses its button (keyguard.js stops the key before it reaches the box's own listeners)
  const submits = new WeakMap();
  window.__dgKey = (e) => {
    if (e.type !== 'keydown' || e.key !== 'Enter' || e.isComposing || !root) return;
    const f = submits.get(root.activeElement);
    if (f) { e.preventDefault(); f(); }
  };
  const isOurs = (el) => !!host && !!el && (el === host || host.contains(el));
  // events inside 10x Blocker's own UI are not browsing activity
  const inUI = (e) => !!(host && e && e.composedPath && e.composedPath().indexOf(host) >= 0);

  // ---------------------------------------------------------------- measuring (v0.4.3 definitions)
  const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|brave|yahoo|ecosia|kagi|startpage|yandex|baidu)\.|(^|\.)(perplexity\.ai|phind\.com|you\.com)$/i;
  const fresh = () => ({
    scrollPx: 0, scrollEvents: 0, dirChanges: 0, scrollSecs: 0, activeSecs: 0, focusSecs: 0,
    clicks: 0, keys: 0, editKeys: 0, moves: 0, copies: 0, grows: 0,
    videoSecs: 0, videoStarts: 0, videoAutoStarts: 0, videoEnds: 0, urlChanges: 0, urlAutoChanges: 0,
    navClick: 0, navScroll: 0, navNone: 0, vstartClick: 0, vstartScroll: 0, vstartNone: 0,
    itemsSeen: 0, itemsInViewSum: 0, mediaSum: 0, textSum: 0, shapeSamples: 0, shapeMsSum: 0
  });
  let acc = fresh();
  let lastGesture = 0, lastClickKey = 0, lastScrollIn = 0, lastDir = 0, secScroll = false, secInput = false;
  let lastHref = location.href, secsInWindow = 0, editTimes = [], talkBurst = false, drawerChatUntil = 0, lastDrawerScroll = 0;
  const lastTop = new WeakMap(), lastHeight = new WeakMap();
  const now = () => Date.now();
  const evTarget = (e) => (e && e.composedPath && e.composedPath()[0]) || (e && e.target) || null;
  const gesture = (e) => {
    if (inUI(e)) return;
    const t = now(), trg = evTarget(e);
    lastGesture = t; lastClickKey = t; secInput = true;
    if (inChatDrawer(trg)) drawerChatUntil = t + 45000;
    else { if (e && e.type !== 'keydown') drawerChatUntil = 0; setTimeout(tagChatDrawers, 140); }
  };
  const scrollInput = (e) => {
    if (inUI(e)) return;
    const t = now();
    lastScrollIn = t; secInput = true;
    if (e && inChatDrawer(evTarget(e))) drawerChatUntil = t + 45000;
  };
  const inputKind = (ms) => { const t = now(); if (t - lastClickKey <= ms) return 'Click'; if (t - lastScrollIn <= ms) return 'Scroll'; return 'None'; };

  function refCategory() {
    const r = document.referrer;
    if (!r) return 'none';
    try { const h = new URL(r).hostname; if (!/^news\.google\./i.test(h) && SEARCH_HOSTS.test(h)) return 'search'; if (h === location.hostname) return 'same'; return 'other'; }
    catch (e) { return 'none'; }
  }

  function onScroll(e) {
    const t = evTarget(e) || e.target;
    const isDoc = t === document || t === document.documentElement || t === document.body || t === window;
    const el = isDoc ? (document.scrollingElement || document.documentElement) : t;
    if (!el || isOurs(el)) return;
    if (!isDoc && inChatDrawer(el)) {
      lastDrawerScroll = now();
      drawerChatUntil = lastDrawerScroll + 45000;
      secInput = true;
      return;
    }
    const top = isDoc ? window.scrollY : el.scrollTop;
    const prevTop = lastTop.has(el) ? lastTop.get(el) : top;
    const delta = top - prevTop;
    lastTop.set(el, top);
    if (delta === 0 || (isDoc && now() - lastDrawerScroll < 450)) return;
    acc.scrollPx += Math.abs(delta);
    if (acc.scrollPx >= 240) drawerChatUntil = 0;
    acc.scrollEvents++;
    secScroll = true;
    scrollInput();
    const dir = delta > 0 ? 1 : -1;
    if (lastDir !== 0 && dir !== lastDir) acc.dirChanges++;
    lastDir = dir;
    const h = el.scrollHeight, prevH = lastHeight.has(el) ? lastHeight.get(el) : h;
    if (h - prevH > 150) acc.grows++;
    lastHeight.set(el, h);
  }
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('click', (e) => { if (inUI(e)) return; acc.clicks++; gesture(e); }, { capture: true, passive: true });
  // a key pressed in a text box (a message, a comment, an email): counted, never which key
  const editable = (e) => {
    const t = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable || t.tagName === 'TEXTAREA') return true;
    return t.tagName === 'INPUT' && /^(text|search|email|url|tel|)$/i.test(t.getAttribute('type') || '');
  };
  // a key held down repeats by itself: those repeats are not writing (holding one down in a comment box while
  // scrolling would otherwise make any feed count as a chat)
  window.addEventListener('keydown', (e) => { if (inUI(e)) return; acc.keys++; if (editable(e) && !e.repeat) { const t = Date.now(); acc.editKeys++; lastEdit = t; editTimes.push(t); const cut = t - WINDOW_SECS * 1000; while (editTimes.length && editTimes[0] <= cut) editTimes.shift(); if (editTimes.length > 64) editTimes.shift(); if (editTimes.length >= TALK_KEYS) talkBurst = true; } gesture(e); }, { capture: true, passive: true }); // a count, never the key
  window.addEventListener('pointerdown', gesture, { capture: true, passive: true });
  window.addEventListener('touchstart', gesture, { capture: true, passive: true });
  window.addEventListener('touchmove', scrollInput, { capture: true, passive: true });
  window.addEventListener('wheel', scrollInput, { capture: true, passive: true });
  window.addEventListener('copy', (e) => { if (inUI(e)) return; acc.copies++; gesture(e); }, { capture: true, passive: true });
  let lastMove = 0;
  window.addEventListener('mousemove', (e) => {
    if (inUI(e)) return;
    const t = now();
    if (t - lastMove > 150) {
      lastMove = t; acc.moves++; secInput = true;
    }
  }, { capture: true, passive: true });
  document.addEventListener('play', (e) => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    acc.videoStarts++;
    if (now() - lastGesture > 2500) acc.videoAutoStarts++;
    acc['vstart' + inputKind(2500)]++;
  }, true);
  document.addEventListener('ended', (e) => { if (e.target instanceof HTMLVideoElement) acc.videoEnds++; }, true);

  function visibleVideoPlaying() {
    const vids = document.getElementsByTagName('video');
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i];
      if (v.paused || v.ended || v.readyState < 3) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 100 || r.height < 60) continue;
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      return true;
    }
    return false;
  }
  function audibleVideoPlaying() {
    const vids = document.getElementsByTagName('video');
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i];
      if (v.paused || v.ended || v.readyState < 3 || v.muted || v.volume <= 0.01) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 100 || r.height < 60) continue;
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      return true;
    }
    return false;
  }
  let audibleSecs = 0;

  // Page shape (structure only, no text is read).
  const MEDIA_SEL = 'img,video,canvas,picture,svg';
  const TEXT_SEL = 'p,li,h1,h2,h3,h4,blockquote,pre';
  // Tags that are text flow, not "cards": paragraphs of an article must not count as feed items.
  const TEXTY = /^(P|LI|H[1-6]|BLOCKQUOTE|PRE|SPAN|A|B|I|EM|STRONG|TD|TR|DT|DD|LABEL|BUTTON|FIGCAPTION|CODE|SVG|IMG|PICTURE)$/;
  const seenItems = new WeakSet();
  let shapeEvery = 1, shapeTick = 0;
  function visArea(r) {
    const w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }
  function areaShare(sel, cap) {
    const list = document.querySelectorAll(sel);
    const n = Math.min(list.length, cap);
    let a = 0;
    for (let i = 0; i < n; i++) a += visArea(list[i].getBoundingClientRect());
    return Math.min(1, a / Math.max(1, window.innerWidth * window.innerHeight));
  }
  function cardLike(el) {
    if (TEXTY.test(el.tagName)) return false;
    const r = el.shadowRoot || el;
    if (r.querySelector && r.querySelector('img,video,picture,canvas')) return true;
    return !!(r.getElementsByTagName && r.getElementsByTagName('a').length >= 2);
  }
  // Is this element one of a run of similar siblings? Only the 8 neighbours on each side are checked, so an
  // endless feed with thousands of cards costs the same as a short one.
  function similar(a, b) { return b.tagName === a.tagName && b.offsetHeight > 40 && Math.abs(b.offsetWidth - a.offsetWidth) <= a.offsetWidth * 0.15; }
  function inRepeatedRun(cur) {
    let same = 1, s = cur.previousElementSibling;
    for (let i = 0; i < 8 && s; i++, s = s.previousElementSibling) if (similar(cur, s)) same++;
    s = cur.nextElementSibling;
    for (let i = 0; i < 8 && s; i++, s = s.nextElementSibling) if (similar(cur, s)) same++;
    return same >= 3;
  }
  // Walk up from a point on screen to the first element that is one of >=3 similar siblings and looks like a card.
  function findItem(el) {
    let cur = el;
    for (let depth = 0; cur && cur !== document.body && cur !== document.documentElement && depth < 12; depth++) {
      if (cur.offsetHeight > 60 && cur.offsetHeight < window.innerHeight * 1.6 && inRepeatedRun(cur) && cardLike(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  function sampleShape() {
    const t0 = performance.now();
    const vw = window.innerWidth, vh = window.innerHeight;
    const items = new Set();
    // five columns so a grid's gutters can't swallow every sample point
    for (const fx of [0.13, 0.31, 0.5, 0.69, 0.87]) {
      for (let k = 0; k < 6; k++) {
        const el = document.elementFromPoint(vw * fx, vh * (0.1 + 0.16 * k));
        if (!el || isOurs(el) || inChatDrawer(el)) continue;
        const it = findItem(el);
        if (it) items.add(it);
      }
    }
    items.forEach((it) => { if (!seenItems.has(it)) { seenItems.add(it); acc.itemsSeen++; } });
    acc.itemsInViewSum += items.size;
    acc.mediaSum += areaShare(MEDIA_SEL, 300);
    acc.textSum += areaShare(TEXT_SEL, 400);
    acc.shapeSamples++;
    const cost = performance.now() - t0;
    acc.shapeMsSum += cost;
    shapeEvery = cost > 30 ? 3 : 1; // back off on very heavy pages
    if (afterMode === 'blur') items.forEach(blurItem);
  }

  // YouTube watch pages: the video's category word from the page's own metadata, only if that metadata is for the
  // video in the address bar (YouTube changes videos without reloading) and only one of YouTube's fixed names.
  const YT_CATS = ['Film & Animation', 'Autos & Vehicles', 'Music', 'Pets & Animals', 'Sports', 'Travel & Events', 'Gaming', 'People & Blogs',
    'Comedy', 'Entertainment', 'News & Politics', 'Howto & Style', 'Education', 'Science & Technology', 'Nonprofits & Activism'];
  let catCache = { vid: null, cat: null, tries: 0, asked: false, done: false };
  function extractYtCat(text, vid) {
    if (!text) return null;
    let pos = 0;
    while ((pos = text.indexOf('"playerMicroformatRenderer":{', pos)) >= 0) {
      const slice = text.slice(pos, pos + 16000);
      pos += 29;
      if (vid && slice.indexOf(vid) < 0) continue;
      const cm = slice.match(/"category":"([^"]+)"/);
      if (cm) {
        const c = cm[1].replace(/\\u0026/g, '&');
        if (YT_CATS.indexOf(c) >= 0) return c;
      }
    }
    return null;
  }
  function currentYtVid() {
    if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return '';
    if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v') || '';
    const lm = location.pathname.match(/^\/live\/([a-zA-Z0-9_-]{6,})/);
    return lm ? lm[1] : '';
  }
  function ytCategory(passive) {
    const vid = currentYtVid();
    if (!vid) return null;
    if (catCache.vid !== vid) {
      if (passive) return null;
      catCache = { vid, cat: null, tries: 0, asked: false, done: false };
    }
    if (passive || catCache.cat || catCache.tries >= 12) return catCache.cat;
    catCache.tries++;
    let found = null;
    try {
      const mv = document.querySelector('meta[itemprop="videoId"], meta[itemprop="identifier"]'), mg = document.querySelector('meta[itemprop="genre"]');
      if (mv && mg && mv.content === vid) found = mg.content;
      if (!found) {
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
          let j; try { j = JSON.parse(s.textContent); } catch (e) { continue; }
          for (const o of (Array.isArray(j) ? j : [j])) {
            if (o && o.genre && typeof o.embedUrl === 'string' && o.embedUrl.indexOf(vid) >= 0) { found = Array.isArray(o.genre) ? o.genre[0] : o.genre; break; }
          }
          if (found) break;
        }
      }
      if (!found && document.scripts) {
        for (const s of document.scripts) {
          const tx = s.textContent;
          if (tx && tx.indexOf('playerMicroformatRenderer') >= 0) { found = extractYtCat(tx, vid); if (found) break; }
        }
      }
    } catch (e) { /* page structure can be odd; no category then */ }
    if (typeof found === 'string' && YT_CATS.indexOf(found) >= 0) { catCache.cat = found; catCache.done = true; }
    else if (!catCache.asked && document.visibilityState === 'visible') askYouTubeCat(vid);
    return catCache.cat;
  }
  // A video reached by clicking around YouTube has no category tags on the page: they are only there on a full load. So
  // read that video's own page once. It is the site already open asking itself; nothing goes to 10x Blocker.
  function askYouTubeCat(vid) {
    catCache.asked = true;
    fetch('/watch?v=' + encodeURIComponent(vid), { credentials: 'same-origin' }).then((r) => r.text()).then((html) => {
      if (currentYtVid() !== vid) return;
      const pc = extractYtCat(html, vid);
      if (pc && catCache.vid === vid) catCache.cat = pc;
    }).catch(() => { /* no category then */ }).finally(() => { if (catCache.vid === vid) catCache.done = true; });
  }

  // Messaging pages & in-page chat drawers: talking/reading a chat is not drifting, a resting site stays open on these,
  // and messages are never blurred (rule-talk). Only the yes/no answer leaves this script.
  const CHAT = [
    [/(^|\.)instagram\.com$/, /^\/direct(\/|$)/], [/(^|\.)facebook\.com$/, /^\/(messages|e2ee)(\/|$)/], [/(^|\.)messenger\.com$/, null],
    [/(^|\.)(x|twitter)\.com$/, /^\/(messages|i\/chat)(\/|$)/], [/^chat\.(x|twitter)\.com$/, null],
    [/(^|\.)reddit\.com$/, /^\/(chat|messages?|notifications)(\/|$)/], [/^chat\.reddit\.com$/, null],
    [/(^|\.)linkedin\.com$/, /^\/messaging(\/|$)/], [/(^|\.)tiktok\.com$/, /^\/messages(\/|$)/], [/(^|\.)snapchat\.com$/, /^\/web(\/|$)/],
    [/^web\.snapchat\.com$/, null], [/^web\.whatsapp\.com$/, null], [/^web[a-z]*\.telegram\.org$/, null], [/(^|\.)discord\.com$/, /^\/channels(\/|$)/],
    [/^app\.slack\.com$/, null], [/(^|\.)slack\.com$/, /^\/(client|messages|archives)(\/|$)/],
    [/^teams\.(microsoft|live)\.com$/, null], [/^teams\.cloud\.microsoft$/, null], [/^(mail|chat)\.google\.com$/, null],
    [/^outlook\.(live|office|office365)\.com$/, null], [/^outlook\.cloud\.microsoft$/, null], [/^web\.skype\.com$/, null],
    [/(^|\.)pinterest\.[a-z.]+$/, /^\/(messages|inbox)(\/|$)/], [/(^|\.)tumblr\.com$/, /^\/(messages|inbox)(\/|$)/],
    [/(^|\.)threads\.(net|com)$/, /^\/messages(\/|$)/], [/(^|\.)bsky\.app$/, /^\/messages(\/|$)/]
  ];
  const chatUrlStr = (raw) => { try { const u = new URL(raw, location.href), hn = u.hostname.toLowerCase(); return CHAT.some(([hr, pr]) => hr.test(hn) && (!pr || pr.test(u.pathname))); } catch (e) { return false; } };
  const chatPage = () => { const hn = location.hostname.toLowerCase(), p = location.pathname; return CHAT.some(([hr, pr]) => hr.test(hn) && (!pr || pr.test(p))); };
  const trackedChats = new Set();
  const CHAT_ATTR_RE = /\b(messages|inbox|direct[-_\s]?messages?|messenger|dm[-_]?drawer|chat[-_]?drawer|chat[-_]?window|conversation[-_\s]?with|conversation[-_]?list|conversations)\b/i;
  const CHAT_CLS_RE = /\b(dm[-_]?drawer|chat[-_]?drawer|chat[-_]?window|msg[-_]?overlay|messenger)\b/i;
  const NOT_CHAT_BOX_RE = /\b(comments?|replies|(?:live|stream)[-_\s]?chat|pin[-_\s]?builder)\b/i;
  const NOT_CHAT_INPUT_RE = /\b(comments?|replies|(?:live|stream)[-_\s]?chat|search|filter|find)\b/i;
  const MSG_INPUT_SEL = 'textarea, input[type="text"], input:not([type]), [contenteditable="true"], [role="textbox"]';
  const MSG_HINT_RE = /\b((?:send|write|add|type|start(?:\s+a)?(?:\s+new)?)\s+(?:a\s+)?message|reply\s+to\s+message)\b|^message([.…]{0,3}|\s+@?\S.*)?$|^aa[.…]{0,3}$/i;
  const CHAT_HEADING_RE = /^(messages|inbox|chats?|direct|threads|rooms|direct messages|conversations)$/i;
  const CHAT_HOST_RE = /(^|[-_])(rs|chat|msg|message|dm|inbox|messenger|conversation)([-_]|$)/i;
  const CHAT_CAND_SEL = 'aside,[role="dialog"],[role="complementary"],[role="region"][aria-label*="conversation" i],[role="region"][aria-label*="chat" i],[role="region"][aria-label*="message" i],[data-testid="DMDrawer"],[data-test-id*="inbox" i],[data-test-id*="conversation" i],[aria-label*="messages" i],[aria-label*="inbox" i],[aria-label*="conversation" i],[aria-label*="chat" i],textarea[placeholder*="message" i],input[placeholder*="message" i],[contenteditable="true"][aria-label*="message" i],[contenteditable="true"][aria-placeholder*="message" i],[contenteditable="true"][data-placeholder*="message" i],[role="textbox"][aria-label*="message" i],[role="textbox"][aria-placeholder*="message" i],rs-app,rs-room-overlay-manager,rs-room,iframe[src*="chat."],iframe[src*="messenger.com"],iframe[src*="teams."]';
  function parentOrHost(el) {
    if (!el) return null;
    if (el.parentElement) return el.parentElement;
    const r = el.getRootNode && el.getRootNode();
    return (r && r.host) || null;
  }
  function deepActiveElement() {
    let a = document.activeElement;
    for (let d = 0; a && a.shadowRoot && a.shadowRoot.activeElement && d < 8; d++) a = a.shadowRoot.activeElement;
    return a;
  }
  function queryInBox(box, sel, cap) {
    const out = [];
    const seenRoots = new Set();
    const walk = (root, depth) => {
      if (!root || out.length >= cap || depth > 4 || seenRoots.size >= 24 || seenRoots.has(root)) return;
      seenRoots.add(root);
      const list = root.querySelectorAll(sel);
      for (let i = 0; i < list.length && out.length < cap; i++) out.push(list[i]);
      if (out.length >= cap || depth === 4) return;
      const all = root.querySelectorAll('*');
      for (let i = 0, lim = Math.min(all.length, 160); i < lim && out.length < cap; i++) {
        if (all[i].shadowRoot) walk(all[i].shadowRoot, depth + 1);
      }
    };
    walk(box, 0);
    if (box.shadowRoot) walk(box.shadowRoot, 1);
    return out;
  }
  function isChatIframe(el) {
    if (!el || el.nodeType !== 1 || el.tagName !== 'IFRAME') return false;
    const src = el.getAttribute('src') || el.src || '';
    if (!src || !chatUrlStr(src)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 180 && r.height >= 160;
  }
  function hasFixedAncestor(el) {
    let p = parentOrHost(el);
    for (let i = 0; p && p !== document.body && p !== document.documentElement && i < 8; i++, p = parentOrHost(p)) {
      try { if (getComputedStyle(p).position === 'fixed') return true; } catch (e) { /* ignore */ }
    }
    return false;
  }
  function markChatEl(el) {
    const was = trackedChats.has(el);
    trackedChats.add(el);
    if (el.getAttribute('data-dg-chat') !== '1') el.setAttribute('data-dg-chat', '1');
    if (!was && now() - lastClickKey < 4000 && acc.scrollPx < 240) drawerChatUntil = Math.max(drawerChatUntil, now() + 45000);
    return true;
  }
  function unmarkChatEl(el) {
    trackedChats.delete(el);
    if (el && el.nodeType === 1 && el.hasAttribute('data-dg-chat')) el.removeAttribute('data-dg-chat');
    return false;
  }
  function isChatPanel(box) {
    if (!box || box.nodeType !== 1 || box === document.body || box === document.documentElement || isOurs(box)) return false;
    if (isChatIframe(box)) return markChatEl(box);
    const tag = box.tagName;
    if (tag === 'MAIN' || box.getAttribute('role') === 'main' || box.querySelector('main, [role="main"]')) return unmarkChatEl(box);
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = box.getBoundingClientRect();
    if (r.width < 200 || r.height < 180) return unmarkChatEl(box);
    const maxW = vw <= 820 ? vw : Math.max(580, vw * 0.68);
    if (r.width > maxW) return unmarkChatEl(box);
    const cls = typeof box.className === 'string' ? box.className : '';
    const dt = (box.getAttribute('data-testid') || '') + ' ' + (box.getAttribute('data-test-id') || '') + ' ' + (box.id || '');
    if (/msg-overlay-(list|conversation)-bubble|\bDMDrawer\b/i.test(cls + ' ' + dt) || /^RS-(APP|ROOM-OVERLAY-MANAGER|ROOM|CHAT)$/i.test(tag)) return markChatEl(box);
    const role = box.getAttribute('role') || '';
    let pos = '';
    try { pos = getComputedStyle(box).position; } catch (e) { return unmarkChatEl(box); }
    const edgeDocked = r.right >= vw - 40 || r.left <= 96 || r.bottom >= vh - 40;
    const shell = pos === 'fixed' || tag === 'ASIDE' || role === 'dialog' || role === 'complementary' || role === 'region' || (edgeDocked && hasFixedAncestor(box));
    if (!shell) return unmarkChatEl(box);
    const attrLabel = ((box.getAttribute('aria-label') || '') + ' ' + dt).trim();
    if (NOT_CHAT_BOX_RE.test(attrLabel)) return unmarkChatEl(box);
    if (CHAT_ATTR_RE.test(attrLabel) || CHAT_CLS_RE.test(cls)) return markChatEl(box);
    const inputs = queryInBox(box, MSG_INPUT_SEL, 8);
    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      const hints = [inp.getAttribute('placeholder'), inp.getAttribute('aria-placeholder'), inp.getAttribute('data-placeholder'), inp.getAttribute('aria-label')];
      for (let j = 0; j < hints.length; j++) {
        const s = (hints[j] || '').trim();
        if (s && !NOT_CHAT_INPUT_RE.test(s) && MSG_HINT_RE.test(s)) return markChatEl(box);
      }
    }
    const heads = queryInBox(box, 'h1, h2, h3, [role="heading"]', 6);
    for (let i = 0; i < heads.length; i++) {
      const ht = (heads[i].textContent || '').trim();
      if (ht && ht.length <= 24 && CHAT_HEADING_RE.test(ht)) return markChatEl(box);
    }
    if (queryInBox(box, '[data-test-id*="inbox" i], [data-test-id*="conversation" i], [data-testid*="conversation" i], [data-testid="DMDrawer"]', 1).length) return markChatEl(box);
    return unmarkChatEl(box);
  }
  function inChatDrawer(el) {
    let cur = el && el.nodeType === 1 ? el : parentOrHost(el);
    for (let d = 0; cur && cur !== document.body && cur !== document.documentElement && d < 24; d++, cur = parentOrHost(cur)) {
      if (isChatPanel(cur)) { unblurInChat(cur); return true; }
    }
    return false;
  }
  function unblurInChat(rootEl) {
    if (!blurred.size || !rootEl) return;
    blurred.forEach((v, el) => {
      if (rootEl === el || rootEl.contains(el)) {
        try { if (v[0]) el.style.setProperty('filter', v[0], v[1]); else el.style.removeProperty('filter'); } catch (e) { /* gone */ }
        blurred.delete(el);
      }
    });
  }
  function tagChatDrawers() {
    try {
      const spoofed = document.querySelectorAll('[data-dg-chat]');
      for (let i = 0; i < spoofed.length; i++) if (!trackedChats.has(spoofed[i])) spoofed[i].removeAttribute('data-dg-chat');
      trackedChats.forEach((el) => { if (!el.isConnected || !isChatPanel(el)) unmarkChatEl(el); });
      const roots = [document];
      const collectShadows = (node, depth) => {
        if (!node || depth > 5 || roots.length >= 50) return;
        const children = node.children;
        if (!children) return;
        for (let i = 0; i < children.length && roots.length < 50; i++) {
          const ch = children[i];
          if (isOurs(ch)) continue;
          const tag = ch.tagName || '';
          const isMain = tag === 'MAIN' || ch.getAttribute('role') === 'main';
          const chatNamed = CHAT_HOST_RE.test(tag + ' ' + (ch.id || '') + ' ' + (ch.getAttribute('bundlename') || ''));
          if (ch.shadowRoot && (!isMain || chatNamed)) {
            roots.push(ch.shadowRoot);
            collectShadows(ch.shadowRoot, depth + 1);
          }
          if (!isMain && depth < 4) collectShadows(ch, depth + 1);
        }
      };
      if (document.body) collectShadows(document.body, 0);
      let seen = 0;
      for (let r = 0; r < roots.length && seen < 80; r++) {
        const cand = roots[r].querySelectorAll(CHAT_CAND_SEL);
        for (let i = cand.length - 1; i >= 0 && seen < 80; i--, seen++) inChatDrawer(cand[i]);
      }
    } catch (e) { /* ignore */ }
  }
  function activeChatOpen() {
    if (acc.scrollPx >= 240) return false;
    if (now() < drawerChatUntil) return true;
    const ae = deepActiveElement();
    if (ae && ae !== document.body && ae !== document.documentElement && inChatDrawer(ae)) return true;
    if (visibleVideoPlaying()) return false;
    let hovered = false;
    trackedChats.forEach((el) => {
      if (hovered) return;
      if (!el.isConnected) { unmarkChatEl(el); return; }
      try {
        let h = el.matches(':hover');
        if (!h) {
          const rn = el.getRootNode && el.getRootNode();
          if (rn && rn.host && rn.host.matches && rn.host.matches(':hover') && el.getBoundingClientRect().width >= 200) h = true;
        }
        if (h && isChatPanel(el)) hovered = true;
      } catch (e) { /* ignore */ }
    });
    return hovered;
  }
  tagChatDrawers();
  const TALK_KEYS = 6; // key presses in text boxes within one 5-second window that count as writing something

  function flush() {
    const doc = document.scrollingElement || document.documentElement;
    const n = acc.shapeSamples;
    const inDrawer = activeChatOpen();
    const chat = chatPage() || inDrawer;
    const burst = talkBurst;
    talkBurst = false;
    const rec = Object.assign({}, acc, {
      // writing means typing while the page stays put: typing a few keys while scrolling a feed is still scrolling
      chat: chat ? 1 : 0, talk: chat || ((acc.editKeys >= TALK_KEYS || burst) && acc.scrollPx < window.innerHeight) ? 1 : 0,
      ver: VER, t: now(), dur: WINDOW_SECS, host: location.hostname, ref: refCategory(),
      isPdfPage: document.contentType === 'application/pdf' ? 1 : 0,
      pageScreens: Math.round((doc.scrollHeight / Math.max(1, window.innerHeight)) * 10) / 10,
      depth: Math.round((window.scrollY / Math.max(1, doc.scrollHeight - window.innerHeight)) * 100) / 100,
      itemsInView: n ? Math.round((acc.itemsInViewSum / n) * 100) / 100 : 0,
      mediaShare: n ? Math.round((acc.mediaSum / n) * 100) / 100 : 0,
      textShare: n ? Math.round((acc.textSum / n) * 100) / 100 : 0,
      shapeMs: n ? Math.round((acc.shapeMsSum / n) * 10) / 10 : 0,
      vh: window.innerHeight,
      overlay: !!(nudgeEl && nudgeLevel >= 2), blocked: !!blockEl, after: afterMode
    });
    try {
      const cat = ytCategory(false);
      if (cat) rec.cat = cat;
      else if (currentYtVid() && !catCache.done && catCache.tries <= 5) rec.catPending = 1;
    } catch (e) { /* ignore */ }
    delete rec.itemsInViewSum; delete rec.mediaSum; delete rec.textSum; delete rec.shapeMsSum;
    rec.audibleVideo = audibleSecs >= 3 ? 1 : 0;
    audibleSecs = 0;
    acc = fresh();
    if (document.visibilityState !== 'visible') return;
    send({ type: 'win', rec });
  }

  const tickId = setInterval(() => {
    if (dead || !alive()) { orphaned(); clearInterval(tickId); return; }
    if (host && !host.isConnected && (blockEl || nudgeEl || shieldEl || shieldPillEl || barEl || askEl || supEl || wrongEl)) {
      (document.documentElement || document.body).appendChild(host);
      promoteTopLayer();
    }
    if (document.visibilityState === 'visible') {
      if (secScroll) acc.scrollSecs++;
      if (secInput) acc.activeSecs++;
      if (document.hasFocus()) acc.focusSecs++;
      if (visibleVideoPlaying()) acc.videoSecs++;
      if (audibleVideoPlaying()) audibleSecs++;
      shapeTick++;
      if (shapeTick % 2 === 0) tagChatDrawers();
      if (shapeTick % shapeEvery === 0) { try { sampleShape(); } catch (e) { /* page structure can be odd; skip */ } }
    }
    secScroll = false; secInput = false;
    if (saved || shieldStops()) { exitMediaModes(); pauseVideos(); } // autoplay, looping shorts, fullscreen or PiP must not run on behind a dimmed nudge, a block or the adult shield
    if (location.href !== lastHref) {
      lastHref = location.href;
      if (chatPage()) { setAfter('none'); hideBar(); hideAsk(); if (nudgeEl && nudgeLevel === 1) hideNudge(); }
      acc.urlChanges++;
      if (now() - lastGesture > 3000) acc.urlAutoChanges++;
      acc['nav' + inputKind(3000)]++;
    }
    if (++secsInWindow >= WINDOW_SECS) { secsInWindow = 0; flush(); }
  }, 1000);

  // ---------------------------------------------------------------- after-effects (if you stay after a nudge)
  let afterMode = 'none', afterTimer = null, greyEl = null;
  const blurred = new Map(); // element -> its own inline filter before 10x Blocker touched it
  function blurItem(el) {
    if (blurred.has(el) || isOurs(el) || chatPage() || inChatDrawer(el)) return;
    blurred.set(el, [el.style.getPropertyValue('filter'), el.style.getPropertyPriority('filter')]);
    el.style.setProperty('filter', 'blur(9px) grayscale(1)', 'important');
  }
  function setAfter(mode, until) {
    if (chatPage()) mode = 'none';
    if (afterTimer) { clearTimeout(afterTimer); afterTimer = null; }
    if (mode !== 'grey' && greyEl) { greyEl.remove(); greyEl = null; }
    if (mode !== 'blur') { blurred.forEach((v, el) => { try { if (v[0]) el.style.setProperty('filter', v[0], v[1]); else el.style.removeProperty('filter'); } catch (e) { /* gone */ } }); blurred.clear(); }
    afterMode = mode === 'grey' || mode === 'blur' ? mode : 'none';
    if (afterMode === 'grey' && !greyEl) { greyEl = h('div', { class: 'grey', 'aria-hidden': 'true' }); ui().appendChild(greyEl); }
    if (afterMode !== 'none' && until) afterTimer = setTimeout(() => setAfter('none'), Math.max(1000, until - now()));
  }

  // ---------------------------------------------------------------- page lock (level 2 and 3 nudges, blocks)
  let saved = null;
  const blockScroll = (e) => { if (!inUI(e)) e.preventDefault(); };
  const SCROLL_KEYS = new Set([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'j', 'k']);
  const blockKeys = (e) => { if (!inUI(e) && SCROLL_KEYS.has(e.key)) { e.preventDefault(); e.stopPropagation(); } };
  // a site that starts its videos again the moment they are paused (Instagram does) gets them paused again at once
  document.addEventListener('play', (e) => { if ((saved || shieldStops()) && e.target instanceof HTMLMediaElement) { try { e.target.pause(); } catch (err) { /* ignore */ } } }, true);
  // the shield (shield.js) on an adult site also stops its videos: a blurred video would still play its sound
  const shieldStops = () => !!(window.__dgShield && window.__dgShield.mode === 'all' && (window.__dgShield.reason === 'adult' || window.__dgShield.reason === 'search'));
  function pauseVideos() { const vids = document.getElementsByTagName('video'); for (let i = 0; i < vids.length; i++) if (!vids[i].paused) { try { vids[i].pause(); } catch (e) { /* ignore */ } } }
  function lock() {
    exitMediaModes();
    if (saved) return;
    const hEl = document.documentElement, b = document.body;
    saved = { h: hEl.style.getPropertyValue('overflow'), hp: hEl.style.getPropertyPriority('overflow'), b: b ? b.style.getPropertyValue('overflow') : '', bp: b ? b.style.getPropertyPriority('overflow') : '' };
    hEl.style.setProperty('overflow', 'hidden', 'important');
    if (b) b.style.setProperty('overflow', 'hidden', 'important');
    window.addEventListener('wheel', blockScroll, { capture: true, passive: false });
    window.addEventListener('touchmove', blockScroll, { capture: true, passive: false });
    window.addEventListener('keydown', blockKeys, true);
    pauseVideos();
  }
  function unlock() {
    if (!saved || blockEl || (nudgeEl && nudgeLevel >= 2)) return;
    const hEl = document.documentElement, b = document.body;
    if (saved.h) hEl.style.setProperty('overflow', saved.h, saved.hp); else hEl.style.removeProperty('overflow');
    if (b) { if (saved.b) b.style.setProperty('overflow', saved.b, saved.bp); else b.style.removeProperty('overflow'); }
    window.removeEventListener('wheel', blockScroll, { capture: true });
    window.removeEventListener('touchmove', blockScroll, { capture: true });
    window.removeEventListener('keydown', blockKeys, true);
    saved = null;
  }

  // ---------------------------------------------------------------- small DOM helper (text only, never HTML)
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'on') for (const ev in attrs.on) e.addEventListener(ev, attrs.on[ev]);
      else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return e;
  }
  // Text the website must not be able to read. A closed shadow root stops the page's scripts from walking our DOM,
  // but not window.find(), which searches every text node on screen. CSS-generated text is not searchable, so the
  // title of your other tab and your plan are shown that way.
  // Its direction follows most of its letters: an Urdu or Arabic title reads right to left (its "…" at its own end),
  // while a mostly-English plan with a few Urdu words stays left to right, so its English is not reordered.
  const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/g, LTR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/g;
  const dirOf = (t) => ((t.match(RTL) || []).length > (t.match(LTR) || []).length ? 'rtl' : 'ltr');
  const hidden = (text) => { const t = String(text || ''); return h('span', { class: 'gx', dir: dirOf(t), 'data-t': t }); };
  // "Back to “title”": the tab's title in quotes, drawn so the page cannot read it. The quotes sit outside the title,
  // so an Urdu or Arabic title keeps its own direction (and its "…" at its own end) inside them.
  const backTo = (title) => ['Back to “', hidden(title), '”'];
  const planLine = (text) => h('p', { class: 'plan' }, 'Your plan: “', hidden(text), '”');
  // the "Back to" tab vanished: the big button becomes "Close this tab", and the nudge stays until you choose
  function toClose(btn, alsoHide) {
    btn.setAttribute('data-action', 'close'); btn.setAttribute('data-block', 'close'); btn.setAttribute('data-shield', 'close');
    btn.replaceChildren('Close this tab');
    if (alsoHide) alsoHide.hidden = true;
  }
  // Typing to continue: a fixed sentence, because keystrokes typed into the page can be watched by the website.
  const PHRASE = 'I choose to keep scrolling', SEE_PHRASE = 'I choose to see this';
  const phraseOk = (v, phrase) => v.trim().toLowerCase().replace(/[.!\s]+$/, '').replace(/\s+/g, ' ') === (phrase || PHRASE).toLowerCase();
  function typedBox(placeholder, phrase) {
    let kind = 'other';
    const ph = phrase || PHRASE;
    const input = h('input', { class: 'reason', type: 'text', maxlength: '60', autocomplete: 'off', spellcheck: 'false', placeholder: 'Type: ' + ph, 'aria-label': 'Type: ' + ph });
    const why = placeholder ? h('div', { class: 'chips small' }, h('span', { class: 'sep' }, placeholder),
      [['work', 'Work or study'], ['break', 'A break'], ['social', 'A message'], ['other', 'Something else']].map(([k, label]) =>
        h('button', { class: 'chip', 'data-why': k, 'aria-pressed': 'false', on: { click: (e) => { kind = k; why.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } } }, label))) : null;
    return { el: h('div', { class: 'typed' }, why, input), input, kind: () => kind };
  }
  const RULE_NOTE = {
    'rule-relapse': 'You left this site a little while ago.'
  };
  const fmtClockLocal = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const noKeepLine = (at) => h('p', { class: 'why', 'data-no-keep': '1' }, 'No more “Keep going” this hour, back at ' + fmtClockLocal(at || (Date.now() + 3600000)) + '.');

  // ---------------------------------------------------------------- nudges
  let nudgeEl = null, nudgeLevel = 0, nudgeTimer = null, nudgeId = null;
  function hideNudge() {
    if (nudgeTimer) { clearInterval(nudgeTimer); nudgeTimer = null; }
    if (nudgeEl) { nudgeEl.remove(); nudgeEl = null; }
    nudgeLevel = 0; nudgeId = null;
    unlock();
  }

  function showNudge(m) {
    if (nudgeEl && m.id && nudgeId === m.id) return; // the same nudge again: keep what was typed and the countdown
    hideNudge(); hideBar(); hideAsk(); hideWrongOffer();
    nudgeId = m.id || null;
    const r = ui(), s = m.spec, hasKeep = (m.overridesLeft || 0) > 0;
    nudgeLevel = m.level;
    const note = h('p', { class: 'note', 'aria-live': 'polite' });
    const typed = hasKeep && m.typed ? typedBox('Here for:') : null;
    let backGone = false;
    const act = async (action, extra) => {
      if (action === 'back' && backGone) action = 'close';
      const res = await send(Object.assign({ type: 'action', id: m.id, action }, extra || {}));
      if (res && res.ok === false) {
        note.textContent = res.note || 'That is not available right now.';
        if (res.gone) { backGone = true; toClose(primary); }
        return false;
      }
      const fromCenter = m.level >= 2;
      hideNudge();
      if (res && res.toast && res.offer) showWrongOffer(res.toast, fromCenter);
      else if (res && res.toast) toast(res.toast);
      return true;
    };
    const primary = h('button', { class: 'primary', 'data-action': s.primary, on: { click: () => act(backGone ? 'close' : s.primary) } },
      s.primary === 'back' && s.backTitle ? backTo(s.backTitle) : s.primaryLabel);
    // On an "intent" nudge, answering one of the chips IS the answer, so duplicate "Got it" is omitted.
    const bAck = m.allowAck !== false && s.kind !== 'intent' ? h('button', { class: 'ghost', 'data-action': 'ack', on: { click: () => act('ack') } }, 'Got it') : null;
    const keepLabel = 'Keep going for ' + m.snoozeMin + ' min';
    const bKeep = hasKeep ? h('button', { class: 'ghost', 'data-action': 'keep', on: { click: () => {
      if (typed) {
        const v = typed.input.value;
        if (!phraseOk(v)) { note.textContent = 'Type “' + PHRASE + '” first.'; typed.input.focus(); return; }
        act('keep', { reasonLen: v.trim().length, reasonKind: typed.kind() });
      } else act('keep');
    } } }, keepLabel) : null;
    if (typed && bKeep) submits.set(typed.input, () => { if (bKeep.disabled) note.textContent = bKeep.textContent + '.'; else bKeep.click(); });
    // gone after two taps on this site today (m.allowWrong false), so it is neither a loop nor a way out
    const bWrong = m.allowWrong === false ? null : h('button', { class: 'link', 'data-action': 'wrong', on: { click: () => act('wrong') } }, 'That’s wrong, this isn’t a feed for me');
    const chips = s.chips ? h('div', { class: 'chips' }, s.chips.map((c) => h('button', { class: 'chip', 'data-chip': c.id, on: { click: () => act(c.action, { chip: c.id }) } }, c.label))) : null;
    const breath = s.breathSec ? h('div', { class: 'breath', style: '--dur:' + s.breathSec + 's' }, h('span', {}, 'in'), h('span', {}, 'out')) : null;
    const ruleNote = (m.rules || []).map((x) => RULE_NOTE[x]).filter(Boolean)[0] || '';

    const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': m.level >= 2 ? 'true' : 'false', 'aria-labelledby': 'dgt' },
      h('div', { class: 'brand' }, '10x Blocker'),
      h('h2', { id: 'dgt' }, s.title),
      s.body ? h('p', { class: 'body' }, s.body) : null,
      breath,
      s.planText ? planLine(s.planText) : null,
      chips,
      primary,
      typed ? typed.el : null,
      bAck || bKeep ? h('div', { class: 'row' }, bAck, bKeep) : null,
      !hasKeep ? noKeepLine(m.nextOverrideAt) : null,
      s.afterLine ? h('p', { class: 'after' }, s.afterLine) : null,
      bWrong,
      ruleNote ? h('p', { class: 'why' }, ruleNote) : null,
      note);
    const wrap = h('div', { class: 'wrap L' + Math.min(3, m.level) + ' k-' + s.kind }, m.level >= 2 ? h('div', { class: 'dim' }) : null, card);
    nudgeEl = wrap;
    r.appendChild(wrap);
    if (m.level >= 2) lock();

    // timers: the healthy button never waits; the others run their delay/breath and countdown in parallel so timers never appear frozen
    let delay = Math.max(s.delay || 0, s.breathSec || 0);
    let keepLeft = hasKeep && (m.countdown || 0) > 0 ? Math.max(delay, m.countdown) : 0;
    let ackLeft = bAck && (m.ackCountdown || 0) > 0 ? Math.max(delay, m.ackCountdown) : 0;
    const paint = () => {
      const d = delay > 0;
      if (bAck) { bAck.disabled = d || ackLeft > 0; bAck.textContent = ackLeft > 0 ? 'Got it (' + ackLeft + 's)' : 'Got it'; }
      if (bWrong) bWrong.disabled = d;
      if (chips) chips.querySelectorAll('button').forEach((b) => { if (b.getAttribute('data-chip') !== 'done' && b.getAttribute('data-chip') !== 'nothing') b.disabled = d; });
      if (bKeep) {
        bKeep.disabled = d || keepLeft > 0;
        bKeep.textContent = keepLeft > 0 ? keepLabel + ' (' + keepLeft + 's)' : keepLabel;
      }
    };
    paint();
    if (delay || keepLeft || ackLeft) {
      nudgeTimer = setInterval(() => {
        if (delay > 0) delay--;
        if (keepLeft > 0) keepLeft--;
        if (ackLeft > 0) ackLeft--;
        paint();
        if (!delay && !keepLeft && !ackLeft) { clearInterval(nudgeTimer); nudgeTimer = null; }
      }, 1000);
    }
    // never the work tab's title here: this note is page text the website can read
    if (bAck && ackLeft) note.textContent = 'It waits ' + ackLeft + ' seconds this time.';
    if (m.level >= 2) setTimeout(() => {
      const ae = document.activeElement;
      const inInput = !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.tagName === 'IFRAME' || ae.isContentEditable);
      if (inInput) { card.tabIndex = -1; card.focus(); }
      else primary.focus();
    }, 50);
  }

  // ---------------------------------------------------------------- blocks: a resting site, or one on your block list
  let blockEl = null, blockTimer = null;
  function hideBlock() {
    if (blockTimer) { clearInterval(blockTimer); blockTimer = null; }
    if (blockEl) { blockEl.remove(); blockEl = null; }
    unlock();
  }
  function showBlock(m) {
    const b = m.block;
    if (blockEl && blockEl.getAttribute('data-site') === b.site && blockEl.getAttribute('data-kind') === b.kind && !blockEl.hasAttribute('data-ended')) return;
    hideBlock(); hideNudge(); hideBar(); hideAsk();
    const r = ui(), hasKeep = (m.overridesLeft || 0) > 0;
    const note = h('p', { class: 'note', 'aria-live': 'polite' });
    const typed = hasKeep ? typedBox('Need it for:') : null;
    let backGone = !m.backTitle;
    const go = async (choice, extra) => {
      if (choice === 'back' && backGone) choice = 'close';
      const res = await send(Object.assign({ type: 'blockAction', choice }, extra || {}));
      if (res && res.ok === false) {
        note.textContent = res.note || 'That is not available right now.';
        if (res.gone && choice === 'back') { backGone = true; toClose(primary, second && second.parentNode); }
        return;
      }
      if (choice === 'keep' || (res && res.gone)) { hideBlock(); if (res && res.toast) toast(res.toast); }
    };
    const clock = h('p', { class: 'clock' });
    const primary = h('button', { class: 'primary', 'data-block': m.backTitle ? 'back' : 'close', on: { click: () => go(backGone ? 'close' : 'back') } },
      m.backTitle ? backTo(m.backTitle) : 'Close this tab');
    const second = m.backTitle ? h('button', { class: 'ghost', 'data-block': 'close', on: { click: () => go('close') } }, 'Close this tab') : null;
    const bKeep = hasKeep ? h('button', { class: 'ghost', 'data-block': 'keep', on: { click: () => {
      const v = typed.input.value;
      if (!phraseOk(v)) { note.textContent = 'Type “' + PHRASE + '” first.'; typed.input.focus(); return; }
      go('keep', { reasonLen: v.trim().length, reasonKind: typed.kind() });
    } } }, 'Open it for ' + m.snoozeMin + ' min (' + m.overridesLeft + ' “Keep going” left)') : null;
    if (typed && bKeep) submits.set(typed.input, () => { if (bKeep.disabled) note.textContent = bKeep.textContent + '.'; else bKeep.click(); });
    // A site closed for a while (a "rest") says which rule closed it, and how long is left. When the time is up it does
    // not reappear by itself in front of someone who sat waiting for it: the screen asks, with the way out still first.
    const rest = b.kind === 'rest';
    const TIMES = { 1: 'once', 2: 'twice', 3: 'three times', 4: 'four times' };
    const CARDINAL = { 1: 'one', 2: 'two', 3: 'three', 4: 'four' };
    const tl = b.tuneLimit || 3, bl = b.backLimit || 2;
    const WHY = {
      back: 'You came back to it ' + (TIMES[bl] || bl + ' times') + ' this hour after leaving it.',
      tuned: 'You kept scrolling past ' + (CARDINAL[tl] || tl) + ' of its nudges this hour.'
    };
    // One-tap setup leaves the plan empty, and leaving a feed with nothing to do next is when people go straight back.
    // So a closed site with no plan offers something small, as a question. A message works: messaging pages stay open.
    const IDEA = 'A glass of water, a short walk, or a message to someone?';
    const title = h('h2', { id: 'dgb' }, rest ? b.site + ' is closed for ' + b.minutes + ' minutes' : b.site + ' is on your block list');
    const body = h('p', { class: 'body' }, rest ? (WHY[b.why] || 'You came back to it, or kept scrolling past its nudges, a few times this hour.') : 'You chose to block it.');
    const caption = rest ? h('p', { class: 'after', style: 'margin:0' }, 'You can open it again in') : null;
    const keepRow = bKeep ? h('div', { class: 'row' }, bKeep) : null;
    const noKeep = !hasKeep ? noKeepLine(m.nextOverrideAt) : null;
    const bOpen = rest ? h('button', { class: 'ghost', 'data-block': 'open', hidden: true, on: { click: () => go('open') } }, 'Open ' + b.site) : null;
    const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dgb' },
      h('div', { class: 'brand' }, '10x Blocker'),
      title, body, caption, rest ? clock : null,
      m.planText ? planLine(m.planText) : rest ? h('p', { class: 'idea' }, IDEA) : null,
      primary,
      second ? h('div', { class: 'row' }, second) : null,
      typed ? typed.el : null, keepRow, noKeep, bOpen ? h('div', { class: 'row' }, bOpen) : null,
      note);
    blockEl = h('div', { class: 'wrap L3 block', 'data-site': b.site, 'data-kind': b.kind }, h('div', { class: 'wall' }), card);
    r.appendChild(blockEl);
    lock();
    if (rest && b.until) {
      const ended = () => {
        if (blockTimer) { clearInterval(blockTimer); blockTimer = null; }
        if (blockEl) blockEl.setAttribute('data-ended', '1'); // the background's "unblock" no longer takes it down: you choose
        title.textContent = b.site + ' is open again';
        body.textContent = 'Its ' + b.minutes + ' minutes are up. Open it if you need it, or leave it closed.';
        caption.hidden = true; clock.hidden = true;
        if (typed) typed.el.hidden = true;
        if (keepRow) keepRow.hidden = true;
        if (noKeep) noKeep.hidden = true;
        note.textContent = '';
        bOpen.hidden = false;
      };
      const tick = () => {
        const left = Math.max(0, Math.ceil((b.until - now()) / 1000));
        clock.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
        if (left <= 0) ended();
      };
      tick();
      if (blockEl && !blockEl.hasAttribute('data-ended')) blockTimer = setInterval(tick, 1000);
    }
    setTimeout(() => primary.focus(), 50);
  }

  // ---------------------------------------------------------------- the picture shield's card (shield.js does the blurring)
  // Not a block: the page stays usable, only its pictures and videos are blurred. The card says why, offers the way out
  // first, and "Show pictures" costs what "Keep going" costs everywhere else: the typed sentence and one "Keep going".
  let shieldEl = null, shieldPillEl = null, shieldTucked = false, shieldDismissed = false, shieldUrl = '';
  let shieldInfo = { backTitle: '', snoozeMin: 5, overridesLeft: 1, nextOverrideAt: 0, allowWrong: false };
  function hideShield() {
    if (shieldEl) { shieldEl.remove(); shieldEl = null; }
  }
  function hideShieldPill() {
    if (shieldPillEl) { shieldPillEl.remove(); shieldPillEl = null; }
  }
  function showShieldPill() {
    if (shieldPillEl || shieldDismissed || blockEl) return;
    shieldPillEl = h('div', { class: 'shield-pill', role: 'region', 'aria-label': 'Pictures blurred' },
      h('button', { class: 'pill-open', 'data-shield': 'untuck', type: 'button',
        on: { click: () => { shieldTucked = false; hideShieldPill(); paintShield(); } } }, 'Pictures blurred'),
      h('button', { class: 'pill-x', 'data-shield': 'dismissPill', type: 'button', 'aria-label': 'Dismiss notice',
        on: { click: () => { shieldDismissed = true; hideShieldPill(); } } }, '×'));
    ui().appendChild(shieldPillEl);
  }
  function paintShield() {
    const sh = window.__dgShield;
    if (location.href !== shieldUrl) { shieldUrl = location.href; shieldTucked = false; shieldDismissed = false; hideShieldPill(); }
    if (!sh || sh.mode !== 'all') { hideShield(); hideShieldPill(); shieldTucked = false; shieldDismissed = false; return; }
    if (blockEl) { hideShield(); hideShieldPill(); return; }
    if (shieldStops()) { exitMediaModes(); pauseVideos(); }
    if (shieldTucked) { showShieldPill(); return; }
    if (shieldEl) return;
    hideShieldPill();
    const r = ui(), site = sh.key(), hasKeep = (shieldInfo.overridesLeft || 0) > 0;
    const note = h('p', { class: 'note', 'aria-live': 'polite' });
    const typed = hasKeep ? typedBox('', SEE_PHRASE) : null;
    let backGone = !shieldInfo.backTitle, closeRow = null;
    const go = async (choice, extra) => {
      if (choice === 'back' && backGone) choice = 'close';
      const res = await send(Object.assign({ type: 'shieldAction', choice }, extra || {}));
      if (res && res.ok === false) {
        note.textContent = res.note || 'That is not available right now.';
        if (res.gone && choice === 'back') { backGone = true; toClose(primary, closeRow); }
        return;
      }
      if (choice === 'show') {
        if (res && res.info) shieldInfo = res.info;
        hideShield();
        if (res && res.cfg) sh.update(res.cfg);
        if (res && res.toast) toast(res.toast);
      }
    };
    const primary = h('button', { class: 'primary', 'data-shield': shieldInfo.backTitle ? 'back' : 'close', on: { click: () => go(backGone ? 'close' : 'back') } },
      shieldInfo.backTitle ? backTo(shieldInfo.backTitle) : 'Close this tab');
    const bShow = hasKeep ? h('button', { class: 'ghost', 'data-shield': 'show', on: { click: () => {
      if (!phraseOk(typed.input.value, SEE_PHRASE)) { note.textContent = 'Type “' + SEE_PHRASE + '” first.'; typed.input.focus(); return; }
      go('show', { reasonLen: typed.input.value.trim().length });
    } } }, 'Show pictures for ' + shieldInfo.snoozeMin + ' min (uses a “Keep going”)') : null;
    if (typed && bShow) submits.set(typed.input, () => { if (bShow.disabled) note.textContent = bShow.textContent + '.'; else bShow.click(); });
    const adult = sh.reason === 'adult', search = sh.reason === 'search';
    const isHard = !!(sh.hardAdult && sh.hardAdult());
    const bWrong = adult && !isHard && shieldInfo.allowWrong ? h('button', { class: 'link', 'data-shield': 'wrong', on: { click: async () => {
      const res = await send({ type: 'shieldAction', choice: 'wrong' });
      if (res && res.info) shieldInfo = res.info;
      if (res && res.ok) {
        if (res.learned) { hideShield(); if (res.cfg) sh.update(res.cfg); }
        else bWrong.remove();
        if (res.toast) toast(res.toast);
      } else note.textContent = (res && res.note) || 'Not available right now.';
    } } }, 'That’s wrong') : null;
    const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'dgs' },
      h('button', { class: 'x corner', 'data-shield': 'tuck', 'aria-label': 'Hide this card (the pictures stay blurred)', on: { click: () => { shieldTucked = true; hideShield(); showShieldPill(); } } }, '×'),
      h('div', { class: 'brand' }, '10x Blocker'),
      h('h2', { id: 'dgs' }, adult || search ? 'Pictures are blurred here' : 'Pictures on ' + site + ' are blurred'),
      h('p', { class: 'body' }, adult ? 'This site looks like adult content.'
        : sh.safeRefused ? 'SafeSearch could not be confirmed for this search.'
        : search ? 'This search looks like it is for adult content.'
        : 'You asked 10x Blocker to blur the pictures on this site.'),
      primary,
      (closeRow = shieldInfo.backTitle ? h('div', { class: 'row' }, h('button', { class: 'ghost', 'data-shield': 'close', on: { click: () => go('close') } }, 'Close this tab')) : null),
      typed ? typed.el : null,
      bShow ? h('div', { class: 'row' }, bShow) : noKeepLine(shieldInfo.nextOverrideAt),
      bWrong,
      note);
    shieldEl = h('div', { class: 'wrap shield', 'data-reason': sh.reason }, card);
    r.appendChild(shieldEl);
    hideAsk();
  }
  // NSFW-marked posts on ordinary sites: keep text wrappers readable & press-and-hold 1.5s to reveal false-positive items (uses a "Keep going")
  const MEDIA_LEAF = 'img,video,picture,canvas,iframe,embed,object,image,[style*="background-image" i],[style*="background:" i][style*="url(" i]';
  function tagMarkedWrappers() {
    const sh = window.__dgShield;
    if (!sh || sh.mode !== 'marked' || !sh.markedSel) return;
    try {
      const nodes = document.querySelectorAll(sh.markedSel);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.hasAttribute('data-dg-wrap') || n.matches(MEDIA_LEAF)) continue;
        const mc = n.querySelectorAll('img,video,picture,canvas,iframe').length;
        if (mc > 1 || (mc >= 1 && (n.textContent || '').trim().length > 240)) n.setAttribute('data-dg-wrap', '1');
      }
    } catch (e) { /* ignore */ }
  }
  if (window.__dgShield) window.__dgShield.onChange = () => { tagMarkedWrappers(); paintShield(); };
  tagMarkedWrappers();
  setInterval(tagMarkedWrappers, 2500);

  let holdTimer = null, holdTarget = null, holdStart = 0, holdXY = null, hintedMarked = false, suppressClickUntil = 0;
  function findMarkedBlurred(el) {
    const sh = window.__dgShield;
    if (!sh || sh.mode !== 'marked' || !sh.markedSel || !(el instanceof Element) || isOurs(el)) return null;
    const m = el.closest(sh.markedSel);
    if (!m || m.getAttribute('data-dg-revealed') === '1') return null;
    if (m.hasAttribute('data-dg-wrap') || m.matches('html,body,main,[role="main"]')) {
      const leaf = el.closest(MEDIA_LEAF);
      if (!leaf || leaf.getAttribute('data-dg-revealed') === '1') return null;
      try { if (!/blur/.test(getComputedStyle(leaf).filter)) return null; } catch (e) { return null; }
      return leaf;
    }
    try { if (!/blur/.test(getComputedStyle(m).filter)) return null; } catch (e) { return null; }
    return m;
  }
  function clearHold(early, evTarget) {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (early && holdTarget && !hintedMarked && Date.now() - holdStart < 600) {
      const onLinkText = evTarget instanceof Element && evTarget.closest('a,button') && !evTarget.closest(MEDIA_LEAF) && !holdTarget.matches(MEDIA_LEAF);
      if (!onLinkText) {
        hintedMarked = true;
        toast('Marked NSFW by the site — press and hold 1.5s to unblur.');
      }
    }
    holdTarget = null; holdXY = null;
  }
  function startHold(m, x, y) {
    clearHold(false);
    holdTarget = m; holdStart = Date.now();
    holdXY = typeof x === 'number' ? [x, y] : null;
    holdTimer = setTimeout(async () => {
      const target = holdTarget; holdTarget = null; holdTimer = null; holdXY = null;
      if (!target) return;
      suppressClickUntil = Date.now() + 1400;
      const res = await send({ type: 'revealMarked' });
      if (res && res.ok) {
        target.setAttribute('data-dg-revealed', '1');
        toast('Shown (' + res.left + ' “Keep going” left this hour).');
      } else toast((res && res.note) || 'No more “Keep going” this hour.');
    }, 1500);
  }
  document.addEventListener('pointerdown', (e) => { if (e.button === 0) { const m = findMarkedBlurred(e.target); if (m) startHold(m, e.clientX, e.clientY); } }, true);
  document.addEventListener('pointermove', (e) => { if (holdTimer && holdXY && Math.hypot(e.clientX - holdXY[0], e.clientY - holdXY[1]) > 12) clearHold(false); }, true);
  document.addEventListener('pointerup', (e) => { clearHold(true, e.target); if (suppressClickUntil) setTimeout(() => { suppressClickUntil = 0; }, 80); }, true);
  document.addEventListener('pointercancel', () => clearHold(false), true);
  window.addEventListener('scroll', () => { if (holdTimer) clearHold(false); }, { capture: true, passive: true });
  document.addEventListener('contextmenu', (e) => { if (holdTimer && holdTarget) e.preventDefault(); }, true);
  document.addEventListener('click', (e) => { if (suppressClickUntil && Date.now() < suppressClickUntil) { e.preventDefault(); e.stopImmediatePropagation(); suppressClickUntil = 0; } }, true);
  document.addEventListener('keydown', (e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { const m = findMarkedBlurred(e.target); if (m) startHold(m); } }, true);
  document.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') clearHold(false); }, true);

  // Auto-dismiss timer for non-modal dock prompts: pauses while hovered, focused, or while the tab is in the background
  function autoDismiss(el, ms, fn) {
    let left = ms, last = now();
    const id = setInterval(() => {
      const t = now(), dt = Math.min(1000, Math.max(0, t - last));
      last = t;
      if (!el || !el.isConnected) { clearInterval(id); return; }
      let busy = document.visibilityState !== 'visible';
      if (!busy) { try { busy = el.matches(':hover') || !!(root && root.activeElement && el.contains(root.activeElement)); } catch (e) { /* ignore */ } }
      if (busy) return;
      left -= dt;
      if (left <= 0) { clearInterval(id); fn(); }
    }, 250);
    return () => clearInterval(id);
  }

  // ---------------------------------------------------------------- one-tap intent question when arriving
  let barEl = null, barStop = null;
  function hideBar() { if (barStop) { barStop(); barStop = null; } if (barEl) { barEl.remove(); barEl = null; } }
  function showIntentBar(m) {
    if (nudgeEl || barEl || blockEl || wrongEl) return;
    hideAsk();
    const r = ui();
    const pick = async (choice, minutes) => {
      hideBar();
      const r = await send({ type: 'intent', choice, minutes });
      if (choice === 'dismiss' || !r) return;
      if (r.ok === false) { if (r.note) toast(r.note); return; }
      toast(choice === 'break' ? minutes + '-minute break.' + (r.line || '') : choice === 'task' ? 'Got it — nudges come sooner if this turns into a feed.' : 'Got it.');
    };
    // at most 3 choices plus ×: one thing, one preset break chip (only when free time fits it), just browsing
    const breaks = Array.isArray(m.breaks) ? m.breaks.slice(0, 1) : [5];
    barEl = h('div', { class: 'bar', role: 'region', 'aria-label': '10x Blocker' },
      h('span', { class: 'tag' }, '10x Blocker'),
      h('span', { class: 'q' }, 'What’s this visit for?'),
      h('button', { class: 'chip', 'data-intent': 'task', on: { click: () => pick('task') } }, 'One specific thing'),
      breaks.map((n) => h('button', { class: 'chip', 'data-intent': 'break' + n, on: { click: () => pick('break', n) } }, 'A break: ' + n + ' min')),
      h('button', { class: 'chip', 'data-intent': 'browse', on: { click: () => pick('browse') } }, 'Just browsing'),
      h('button', { class: 'x', 'aria-label': 'Dismiss', on: { click: () => pick('dismiss') } }, '×'));
    r.appendChild(barEl);
    barStop = autoDismiss(barEl, 25000, () => { if (barEl) pick('dismiss'); });
  }

  // ---------------------------------------------------------------- occasional learning question
  let askEl = null, askStop = null;
  function hideAsk() { if (askStop) { askStop(); askStop = null; } if (askEl) { askEl.remove(); askEl = null; } }
  function showAsk() {
    if (nudgeEl || askEl || barEl || blockEl || shieldEl || supEl || wrongEl) return;
    const r = ui();
    // "Thanks, it learns from that" only when it did: an answer can come too late (the moment it asked about is gone)
    const answer = async (a) => {
      hideAsk();
      const r = await send({ type: 'ask', answer: a });
      if (a !== 'dismiss' && r && r.learned) toast('Thanks, noted.');
    };
    askEl = h('div', { class: 'ask', role: 'region', 'aria-label': '10x Blocker question' },
      h('span', { class: 'tag' }, '10x Blocker'),
      h('span', { class: 'q' }, 'Quick one: is this scrolling on purpose?'),
      h('span', { class: 'act-group' },
        h('button', { class: 'chip', 'data-ask': 'yes', on: { click: () => answer('yes') } }, 'Yes'),
        h('button', { class: 'chip', 'data-ask': 'no', on: { click: () => answer('no') } }, 'Not really'),
        h('button', { class: 'x', 'aria-label': 'Dismiss', on: { click: () => answer('dismiss') } }, '×')));
    r.appendChild(askEl);
    askStop = autoDismiss(askEl, 20000, () => { if (askEl) answer('dismiss'); });
  }

  // ---------------------------------------------------------------- now and then, on the tab you went back to: is it helping?
  // The background decides when (rarely, on good days only); this page can still say no: on a chat, while typing in the
  // last 20 seconds, in the background, or with anything else of 10x Blocker's up. "Not really" gets thanks, no ask.
  let supEl = null, supStop = null, lastEdit = 0;
  function hideSupport() { if (supStop) { supStop(); supStop = null; } if (supEl) { supEl.remove(); supEl = null; } }
  function showSupportAsk(m) {
    if (nudgeEl || askEl || barEl || blockEl || shieldEl || supEl || wrongEl || chatPage() || activeChatOpen() || Date.now() - lastEdit < 20000 || document.visibilityState !== 'visible') return false;
    const wins = Math.floor(Number(m.wins) || 0);
    if (wins < 10) return false;
    const say = (a) => send({ type: 'supportAsk', answer: a });
    const later = (ms) => { if (supStop) supStop(); supStop = autoDismiss(supEl, ms, hideSupport); };
    const fill = (...kids) => { supEl.textContent = ''; for (const k of kids) if (k) supEl.appendChild(k); };
    const x = () => h('button', { class: 'x', 'aria-label': 'Dismiss', on: { click: hideSupport } }, '×');
    const tag = () => h('span', { class: 'tag' }, '10x Blocker');
    supEl = h('div', { class: 'ask sup', role: 'region', 'aria-label': '10x Blocker question' });
    fill(tag(), h('span', { class: 'q' }, 'You’ve stepped away from a feed ' + wins + ' times. Is it helping?'),
      h('span', { class: 'act-group' },
        h('button', { class: 'chip', 'data-sup': 'yes', on: { click: () => {
          say('yes');
          // two ways to help: paying, and passing it on (free, for anyone who can't pay); each only if this copy has it
          const tip = m.tip !== false, share = !!m.share;
          fill(tag(), h('span', { class: 'q' }, 'Glad it is. It’s free, made by three students. If you’d like to help keep it going:'),
            tip ? h('button', { class: 'chip love', 'data-sup': 'support', on: { click: () => { say('support'); hideSupport(); } } }, 'Support ♥') : null,
            share ? h('button', { class: 'chip' + (tip ? '' : ' love'), 'data-sup': 'share', on: { click: () => { say('share'); hideSupport(); } } }, 'Tell a friend') : null,
            // 10x Blocker can't see payments, so it takes their word: this is what stops the asks for good
            tip ? h('button', { class: 'chip', 'data-sup': 'did', on: { click: () => { say('supported'); hideSupport(); toast('Thank you!'); } } }, 'Already supported') : null, x());
          later(25000);
        } } }, 'Yes'),
        h('button', { class: 'chip', 'data-sup': 'no', on: { click: () => {
          say('no'); hideSupport();
          toast('Thanks for saying. You can make it gentler in Settings.');
        } } }, 'Not really'),
        x()));
    ui().appendChild(supEl);
    later(20000);
    return true;
  }

  // ---------------------------------------------------------------- after "That's wrong": what it did, and a way to say why
  // Appears in the exact spot you clicked (bottom-right after L1, centered after L2/L3) so your eye never jumps corners.
  let wrongEl = null, wrongStop = null;
  function hideWrongOffer() { if (wrongStop) { wrongStop(); wrongStop = null; } if (wrongEl) { wrongEl.remove(); wrongEl = null; } }
  function showWrongOffer(text, centered) {
    hideWrongOffer(); hideBar(); hideAsk(); hideSupport();
    wrongEl = h('div', { class: 'ask wrongnote' + (centered ? ' centered' : ''), role: 'status' },
      h('span', { class: 'tag' }, '10x Blocker'),
      h('span', { class: 'q' }, text),
      h('button', { class: 'chip', 'data-wrong': 'site', on: { click: async () => { hideWrongOffer(); const r = await send({ type: 'wrongSite' }); toast(r && r.ok ? 'Sent. Thank you!' : 'Not sent.'); } } }, 'Send this site’s name'),
      h('button', { class: 'chip', 'data-wrong': 'tell', on: { click: () => { send({ type: 'wrongNote' }); hideWrongOffer(); } } }, 'Tell us what it got wrong'),
      h('button', { class: 'x', 'aria-label': 'Dismiss', on: { click: hideWrongOffer } }, '×'));
    ui().appendChild(wrongEl);
    wrongStop = autoDismiss(wrongEl, 30000, hideWrongOffer);
  }

  // ---------------------------------------------------------------- planned break is over
  function showBreakOver(m) {
    hideNudge(); hideBar(); hideAsk(); hideWrongOffer();
    const r = ui();
    const note = h('p', { class: 'note', 'aria-live': 'polite' });
    const done = async (choice) => {
      const r = await send({ type: 'breakOver', choice });
      if (r && r.ok === false) { note.textContent = r.note || 'That is not available right now.'; if (r.ended) extendBtn && (extendBtn.hidden = true); return; }
      hideNudge();
      if (r && r.toast) toast(r.toast);
    };
    let extendBtn = null;
    const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'dgbo' },
      h('div', { class: 'brand' }, '10x Blocker'),
      h('h2', { id: 'dgbo' }, 'Your ' + m.mins + '-minute break is over'),
      h('p', { class: 'body' }, 'Nice one for planning it. Ready to get back?'),
      m.planText ? planLine(m.planText) : null,
      h('button', { class: 'primary', 'data-break': 'close', on: { click: () => done('close') } }, 'Close this tab'),
      h('div', { class: 'row' },
        (extendBtn = m.canExtend ? h('button', { class: 'ghost', 'data-break': 'extend', on: { click: () => done('extend') } }, '2 more minutes') : null),
        h('button', { class: 'ghost', 'data-break': 'browse', on: { click: () => done('browse') } }, 'It’s not a break any more')),
      note);
    nudgeEl = h('div', { class: 'wrap L1 k-break' }, card);
    nudgeLevel = 1;
    r.appendChild(nudgeEl);
  }

  // ---------------------------------------------------------------- toast
  function toast(text, ms) {
    const r = ui();
    const dockBusy = !!(nudgeEl && nudgeLevel === 1) || !!barEl || !!askEl || !!supEl || !!(wrongEl && !wrongEl.classList.contains('centered'));
    const t = h('div', { class: 'toast' + (dockBusy ? ' above-dock' : ''), role: 'status' }, text);
    r.appendChild(t);
    // a quick acknowledgement: gone in 2.5 seconds, a little longer only if there is more to read
    setTimeout(() => t.remove(), ms || Math.min(6000, Math.max(2500, String(text).length * 50)));
  }

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (!m || !m.type) return;
    if (m.type === 'supportAsk') { let shown = false; try { shown = showSupportAsk(m); } catch (e) { /* never break the page */ } reply({ ok: true, shown }); return; }
    if (m.type === 'ping') {
      const sh = window.__dgShield;
      reply({ ok: true, ver: VER, host: location.hostname, cat: ytCategory(true), watch: location.pathname === '/watch', chat: chatPage(),
        shield: sh ? { mode: sh.mode, reason: sh.reason } : null });
      return;
    }
    try {
      if (m.type === 'nudge') { if (!blockEl) { hideSupport(); showNudge(m); } }
      else if (m.type === 'shield') {
        if (m.nav && m.nav !== shieldUrl) { shieldUrl = m.nav; shieldTucked = false; }
        if (m.info) shieldInfo = m.info;
        if (window.__dgShield && m.cfg) window.__dgShield.update(m.cfg);
        if (shieldEl) {
          const inp = shieldEl.querySelector && shieldEl.querySelector('input.reason');
          if (!inp || !inp.value) { hideShield(); paintShield(); }
        } else paintShield();
      }
      else if (m.type === 'block') { hideShield(); hideShieldPill(); hideSupport(); showBlock(m); }
      else if (m.type === 'unblock') { if (!(blockEl && blockEl.hasAttribute('data-ended'))) { hideBlock(); paintShield(); } } // a finished closed site waits for your choice
      else if (m.type === 'after') setAfter(m.mode, m.until);
      else if (m.type === 'intentAsk') { hideSupport(); showIntentBar(m); }
      else if (m.type === 'ask') showAsk();
      else if (m.type === 'breakOver') { hideSupport(); showBreakOver(m); }
      else if (m.type === 'toast') toast(m.text);
      else if (m.type === 'hideNudge') { if (!m.id || m.id === nudgeId) hideNudge(); }
      else if (m.type === 'hideBreakOver') { if (nudgeEl && nudgeEl.classList.contains('k-break')) hideNudge(); }
      else if (m.type === 'hide') { hideNudge(); hideBar(); hideAsk(); hideSupport(); hideWrongOffer(); }
      else if (m.type === 'clear') { hideBlock(); hideNudge(); hideBar(); hideAsk(); hideSupport(); hideWrongOffer(); setAfter('none'); } // 10x Blocker was paused
    } catch (e) { /* never let 10x Blocker break the page */ }
    reply({ ok: true });
  });
  // a page that should be blocked, or is in an after-effect, shows it right away instead of after the first window;
  // the shield gets the settings from the background too (shield.js read them from storage already) and its card
  send({ type: 'hello', chat: chatPage() }).then((r) => {
    if (r && r.after) setAfter(r.after.mode, r.after.until);
    if (r && r.shield) { shieldInfo = r.shield.info || shieldInfo; if (window.__dgShield) window.__dgShield.update(r.shield.cfg); if (shieldEl) hideShield(); }
    paintShield();
  });

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .wrap { position: fixed; inset: 0; pointer-events: none; }
  .gx { unicode-bidi: isolate; } /* its direction comes from hidden() (dir), and it cannot reorder the words around it */
  [hidden] { display: none !important; } /* a hidden .row (display: flex) must stay hidden */
  .gx::before { content: attr(data-t); }
  .typed { margin: 10px 0 2px; }
  .typed .chips { margin: 0 0 6px; }
  .typed .sep { font-size: 12.5px; align-self: center; }
  .chip[aria-pressed="true"], .chip[aria-pressed="true"]:hover { background: #b197fc; border-color: #b197fc; color: #140d26; }
  .chip[aria-pressed="true"]::before { content: "✓ "; }
  .dim { position: absolute; inset: 0; background: rgba(8, 8, 12, .66); backdrop-filter: blur(3px); pointer-events: auto; animation: fade .25s ease-out; }
  .wall { position: absolute; inset: 0; background: radial-gradient(900px 420px at 50% 30%, #24164c 0%, rgba(36, 22, 76, 0) 70%) no-repeat, #0d0c12; pointer-events: auto; animation: fade .2s ease-out; }
  .grey { position: fixed; inset: 0; pointer-events: none; backdrop-filter: grayscale(1); -webkit-backdrop-filter: grayscale(1); }
  .card { pointer-events: auto; position: absolute; width: min(380px, calc(100vw - 32px)); background: #211f29; color: #eeecf3;
    border-radius: 16px; padding: 18px 18px 14px; box-shadow: 0 18px 50px rgba(0,0,0,.68), 0 0 0 1px rgba(177,151,252,.28); animation: rise .18s ease-out;
    /* a small window or 200% zoom: the card scrolls inside itself (the page behind it is locked), so no button is ever out of reach */
    max-height: calc(100vh - 24px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #36343f transparent; overflow-wrap: anywhere; }
  .card:focus { outline: none; }
  .L1 .card { right: 16px; bottom: 16px; border-left: 3px solid #b197fc; }
  .shield .card { left: 16px; bottom: 16px; border-left: 3px solid #b197fc; }
  .shield-pill { pointer-events: auto; position: fixed; left: 16px; bottom: 16px; display: inline-flex; align-items: center; border-radius: 999px; background: #211f29; color: #eeecf3;
    border-left: 3px solid #b197fc; box-shadow: 0 12px 30px rgba(0,0,0,.62), 0 0 0 1px rgba(177,151,252,.28); animation: rise .18s ease-out; }
  .shield-pill .pill-open { background: none; color: #eeecf3; padding: 8px 6px 8px 13px; font-size: 12.5px; font-weight: 600; border-radius: 999px 0 0 999px; }
  .shield-pill .pill-open:hover { color: #fff; }
  .shield-pill .pill-x { background: none; color: #b8b3c6; padding: 6px 10px 6px 4px; font-size: 15px; line-height: 1; border-radius: 0 999px 999px 0; }
  .shield-pill .pill-x:hover { color: #fff; }
  .card .x.corner { position: absolute; top: 8px; right: 8px; }
  .tag { font-size: 11px; font-weight: 800; letter-spacing: .03em; color: #b197fc; margin-right: 2px; white-space: nowrap; }
  .L2 .card, .L3 .card { left: 50%; top: 50%; transform: translate(-50%, -50%); animation: pop .3s ease-out; }
  .block .card { width: min(420px, calc(100vw - 32px)); }
  .brand { font-size: 11.5px; letter-spacing: .03em; color: #b197fc; font-weight: 800; margin-bottom: 6px; }
  h2 { margin: 0 0 6px; font-size: 19px; line-height: 1.25; font-weight: 700; }
  .body { margin: 0 0 10px; font-size: 14px; line-height: 1.45; color: #d4d1dc; }
  .clock { margin: 0 0 12px; font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; color: #eeecf3; }
  .plan { margin: 0 0 12px; font-size: 13px; line-height: 1.4; padding: 8px 10px; border-left: 3px solid #b197fc; background: #221b33; border-radius: 6px; color: #e4dcff; }
  .idea { margin: 0 0 12px; font-size: 13px; line-height: 1.4; color: #b8b3c6; }
  .after { margin: 8px 0 0; font-size: 12px; color: #b8b3c6; }
  .why { margin: 8px 0 0; font-size: 11.5px; color: #a6a1b4; }
  .note { margin: 6px 0 0; font-size: 12px; color: #fbbf77; min-height: 0; }
  button { font: inherit; cursor: pointer; border: 0; }
  button:disabled { cursor: default; opacity: .45; }
  .primary { display: block; width: 100%; padding: 12px 14px; border-radius: 11px; background: #7c3aed; color: #fff; font-weight: 700; font-size: 15px; margin: 4px 0 8px; }
  .primary:hover { background: #6d28d9; }
  .primary:focus-visible, .ghost:focus-visible, .chip:focus-visible, .link:focus-visible { outline: 3px solid #c4b5fd; outline-offset: 2px; }
  .row { display: flex; gap: 8px; }
  .row + .row { margin-top: 8px; }
  .ghost { flex: 1; padding: 9px 10px; border-radius: 10px; background: #201f26; color: #eeecf3; font-size: 13px; }
  .ghost:hover:not(:disabled) { background: #2a2931; }
  .link { background: none; color: #b8b3c6; font-size: 12px; text-decoration: underline; padding: 8px 0 0; }
  .reason { width: 100%; margin: 8px 0; padding: 9px 10px; border-radius: 9px; border: 1px solid #36343f; font-size: 13px; color: #eeecf3; background: #0d0c12; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 10px; }
  .chip { padding: 7px 11px; border-radius: 999px; background: #16151b; color: #eeecf3; border: 1px solid #36343f; font-size: 13px; }
  .chip:hover:not(:disabled) { border-color: #b197fc; }
  .chip.love { background: #7c3aed; border-color: #7c3aed; color: #fff; font-weight: 700; }
  .chip.love:hover { background: #6d28d9; border-color: #6d28d9; }
  .breath { position: relative; height: 92px; display: grid; place-items: center; margin: 4px 0 10px; }
  .breath::before { content: ""; width: 84px; height: 84px; border-radius: 50%; background: radial-gradient(circle, #8b6cf0, #4a2fa8); animation: breathe var(--dur) ease-in-out 1 forwards; transform: scale(.45); }
  .breath span { position: absolute; font-size: 12px; color: #f4f0ff; opacity: 0; }
  .breath span:first-child { animation: word var(--dur) ease-in-out 1; }
  .breath span:last-child { animation: word var(--dur) ease-in-out 1; animation-delay: calc(var(--dur) / 2); }
  .bar, .ask { pointer-events: auto; position: fixed; right: 16px; bottom: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
    max-width: min(460px, calc(100vw - 32px)); background: #211f29; color: #eeecf3; padding: 10px 12px 10px 13px; border-left: 3px solid #b197fc;
    border-radius: 14px; box-shadow: 0 16px 42px rgba(0,0,0,.66), 0 0 0 1px rgba(177,151,252,.28); animation: rise .18s ease-out; font-size: 13px; }
  .ask.sup { max-width: min(560px, calc(100vw - 32px)); }
  .ask.wrongnote .q { font-weight: 500; max-width: 420px; }
  .ask.wrongnote.centered { right: auto; bottom: auto; left: 50%; top: 50%; transform: translate(-50%, -50%); max-width: min(440px, calc(100vw - 32px)); animation: pop .18s ease-out; }
  .q { font-weight: 600; margin-right: 4px; flex: 1 1 180px; }
  .act-group { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; margin-left: auto; }
  .act-group .x { margin-left: 0; }
  .sep { color: #b8b3c6; margin-left: 4px; }
  .x { background: none; color: #b8b3c6; font-size: 18px; padding: 0 4px; line-height: 1; margin-left: auto; }
  .toast { pointer-events: none; position: fixed; right: 16px; bottom: 20px; background: #26242d; color: #fff; padding: 9px 14px; border-left: 3px solid #b197fc; border-radius: 10px; font-size: 13px; box-shadow: 0 10px 28px rgba(0,0,0,.6), 0 0 0 1px rgba(177,151,252,.28); animation: rise .18s ease-out; max-width: min(420px, calc(100vw - 32px)); }
  .toast.above-dock { bottom: 108px; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; translate: 0 10px; } }
  @keyframes pop { from { opacity: 0; scale: .96; } }
  @keyframes breathe { 0% { transform: scale(.45); } 50% { transform: scale(1); } 100% { transform: scale(.45); } }
  @keyframes word { 0%, 100% { opacity: 0; } 20%, 40% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } .breath::before { transform: scale(.8); } .breath span { opacity: 1; position: static; } }
  `;
})();
