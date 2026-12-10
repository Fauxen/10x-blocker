// 10x Blocker picture shield. It runs at document_start, before the page draws anything, so the pictures on an adult
// site, or on a site you chose to blur, are blurred from the very first frame instead of flashing up first.
//  - Adult sites are recognised in the browser, from genuine adult-industry rating tags (RTA-5042 and rating=adult, never
//    generic og:restrictions:age="18+" used on YouTube playlists or Steam games) and from explicit adult domain tokens.
//    Nothing about it is sent anywhere, and adult sites are not on the public site list, so they never reach saved history.
//  - On every other site, posts the site itself marks NSFW (old Reddit's over18, nsfw attributes and classes) are
//    blurred while the setting is on (with 1.5s press-and-hold in content.js spending a "Keep going", and
//    media-only targeting when a page puts .nsfw on a large text post or body wrapper).
//  - Sites on your "always blur" list have all their pictures and videos blurred; soft rating-tag false alarms learn
//    locally after "That's wrong" on 2 separate days (never overriding hard adult hosts, RTA-5042, blurList, or searches).
//  - Search engines (Google, Bing, DuckDuckGo): their own SafeSearch is switched on in the address before the results
//    load, and unambiguously adult search queries have their results' pictures blurred too, on any site.
(() => {
  'use strict';

  const TOKENS = new Set(['porn', 'porno', 'pornhub', 'xxx', 'nsfw', 'hentai', 'xvideos', 'xnxx', 'xhamster', 'redtube', 'youporn',
    'spankbang', 'eporner', 'tnaflix', 'txxx', 'beeg', 'hqporner', 'porntrex', 'onlyfans', 'fansly', 'chaturbate', 'stripchat',
    'bongacams', 'camsoda', 'livejasmin', 'cam4', 'myfreecams', 'rule34', 'nhentai', 'hanime', 'e621', 'brazzers', 'motherless',
    'erome', 'thothub', 'fapello', 'literotica', 'xvideos2', 'xhamsterlive']);
  const ADULT_SUBSTR = /porn|hentai|xvideos|xhamster|xnxx|onlyfans|chaturbate|stripchat|spankbang/;
  const RTA_RE = /RTA-5042-1996-1400-1577-RTA/i;
  const SOFT_RATING_RE = /^\s*(adult|xxx|mature\s+adult)\s*$/i;
  const CAPTCHA_EX = ':not([src^="https://www.google.com/recaptcha/"]):not([src^="https://www.recaptcha.net/recaptcha/"]):not([src^="https://challenges.cloudflare.com/"]):not([src^="https://hcaptcha.com/"]):not([src^="https://newassets.hcaptcha.com/"]):not([src^="https://iframe.arkoselabs.com/"]):not([src^="https://js.stripe.com/"]):not([src^="https://hooks.stripe.com/"]):not([src^="https://www.paypal.com/"]):not([src^="https://checkout.paypal.com/"]):not([src^="https://accounts.google.com/"]):not([src^="https://appleid.apple.com/"]):not([src^="https://login.microsoftonline.com/"]):not([src^="https://chat.reddit.com/"]):not([src^="https://chat.google.com/"]):not([src^="https://mail.google.com/"]):not([src^="https://www.messenger.com/"]):not([src^="https://messenger.com/"]):not([src^="https://teams.cloud.microsoft/"]):not([src^="https://teams.microsoft.com/"])';
  const MEDIA_SEL = 'img,video,picture,canvas,iframe' + CAPTCHA_EX + ',embed,object,image,[style*="background-image" i],[style*="background:" i][style*="url(" i]';
  const NO_CHAT = ':not([data-dg-chat="1"]):not([data-dg-chat="1"] *)';
  const MARKED_SEL = '.over18,.nsfw,[nsfw]:not([nsfw="false"]):not([nsfw="0"]):not([nsfw="no"]):not([nsfw="off"]),[data-nsfw="true"],[data-is-nsfw="true"],[data-over18="true"]';
  const ALL = MEDIA_SEL + ',:root :is(' + MEDIA_SEL + '):not(#_dg1):not(#_dg2){filter:blur(28px) grayscale(1) !important}';
  const ALL_LISTED = ':is(' + MEDIA_SEL + ')' + NO_CHAT + ',:root :is(' + MEDIA_SEL + ')' + NO_CHAT + ':not(#_dg1):not(#_dg2){filter:blur(28px) grayscale(1) !important}';
  const MARKED = ':is(' + MARKED_SEL + '):not(html):not(body):not(main):not([role="main"]):not([data-dg-wrap="1"]):not([data-dg-revealed="1"])' + NO_CHAT + '{filter:blur(18px) grayscale(1) !important}' +
    ':is(html,body,main,[role="main"],[data-dg-wrap="1"]):is(' + MARKED_SEL + ') :is(' + MEDIA_SEL + '):not([data-dg-revealed="1"]):not([data-dg-revealed="1"] *)' + NO_CHAT + '{filter:blur(18px) grayscale(1) !important}';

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
  function isChatUrl(hostname, pathname) {
    const hn = String(hostname || '').toLowerCase(), p = String(pathname || '/');
    return CHAT.some(([hr, pr]) => hr.test(hn) && (!pr || pr.test(p)));
  }

  const STRONG_QUERY = new Set([...TOKENS].filter((t) => t !== 'nsfw').concat(['nudes', 'boobs', 'titties', 'milf', 'blowjob', 'handjob',
    'cumshot', 'creampie', 'gangbang', 'bdsm', 'camgirl', 'camgirls', 'pornstar', 'pornstars']));
  const WEAK_QUERY = new Set(['sex', 'sexy', 'nude', 'naked', 'nudity', 'fetish', 'tits', 'pussy', 'horny', 'nsfw', 'r34']);
  const MEDIA_CONTEXT = new Set(['pic', 'pics', 'picture', 'pictures', 'photo', 'photos', 'video', 'videos', 'vid', 'vids',
    'clip', 'clips', 'gif', 'gifs', 'img', 'image', 'images', 'babe', 'babes', 'tape', 'scene', 'scenes']);
  const EDU_NEG = new Set(['education', 'educational', 'health', 'ed', 'differences', 'chromosome', 'chromosomes',
    'determination', 'therapy', 'research', 'study', 'studies', 'offender', 'mole', 'rat', 'eye', 'lipstick', 'palette',
    'makeup', 'willow', 'toad', 'bird', 'birds', 'blue', 'great', 'coal', 'birdwatching', 'riot', 'biological', 'biology', 'medical', 'anatomy', 'prime', 'primes',
    'heels', 'dress', 'dresses', 'shoes', 'flats', 'sandals', 'fashion', 'shade', 'shades', 'tone', 'nail', 'nails', 'polish', 'cake', 'cakes',
    'baking', 'recipe', 'recipes', 'goat', 'weed', 'herb', 'herbal', 'supplement', 'cancer', 'mammogram', 'screening',
    'trafficking', 'assault', 'abuse', 'survivor', 'awareness', 'news', 'documentary', 'article', 'report', 'art',
    'painting', 'sculpture', 'statue', 'museum', 'portrait', 'skyline', 'gtr', 'nissan', 'jdm', 'godzilla', 'vspec', 'wallpaper', 'car', 'cars',
    'detection', 'detector', 'classifier', 'filter', 'moderation', 'model', 'models', 'dataset', 'datasets', 'paper', 'benchmark', 'api', 'js', 'github', 'code', 'python']);
  const ACADEMIC_HOST = /\.(edu|ac\.[a-z]{2})$|(^|\.)(scholar\.google\.[a-z.]+|pubmed\.ncbi\.nlm\.nih\.gov|wikipedia\.org|docs\.[a-z0-9.-]+)$/i;
  const ALWAYS_Q = new Set(['q', 'query', 'search', 'search_query', 'keyword', 'keywords', 'term']);
  const SEARCH_PATH = /(^|\/)(search|results|images|videos|find|browse|tag|tags)(\/|$)/i;
  const SEARCH_HOST = /(^|\.)(google\.[a-z]{2,3}(\.[a-z]{2})?|bing\.com|duckduckgo\.com|yandex\.[a-z.]+|search\.yahoo\.com)$/i;

  function hostHasAdultToken(hostname) {
    return String(hostname || '').toLowerCase().split(/[.-]/).some((t) => TOKENS.has(t) || ADULT_SUBSTR.test(t));
  }
  function classifyQueryUrl(href) {
    try {
      const u = new URL(href), h = u.hostname.toLowerCase(), p = u.pathname;
      let hit = '';
      for (const [rawKey, v] of u.searchParams) {
        if (!v) continue;
        const k = rawKey.toLowerCase();
        const ok = ALWAYS_Q.has(k) ||
          (k === 'p' && /(^|\.)search\.yahoo\./i.test(h)) ||
          (k === 'k' && (/(^|\.)amazon\.[a-z.]+$/i.test(h) || SEARCH_PATH.test(p))) ||
          ((k === 's' || k === 'text' || k === 'tags') && (SEARCH_PATH.test(p) || SEARCH_HOST.test(h)));
        if (!ok) continue;
        const words = v.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        if (!words.length) continue;
        if (words.some((w) => STRONG_QUERY.has(w))) return 'strong';
        if (ACADEMIC_HOST.test(h)) continue;
        const weak = new Set(words.filter((w) => WEAK_QUERY.has(w)));
        if (weak.size === 1 && words.some((w) => EDU_NEG.has(w))) continue;
        if (weak.size >= 2 || (weak.size === 1 && words.some((w) => MEDIA_CONTEXT.has(w)))) hit = 'weak';
      }
      return hit;
    } catch (e) { return ''; }
  }
  function isAdultQueryUrl(href) { return !!classifyQueryUrl(href); }

  function classifyMetaTags(metas) {
    let rta = false, soft = false;
    for (const m of metas || []) {
      const name = String(m.name || '').toLowerCase();
      const httpEquiv = String(m.httpEquiv || '').toLowerCase();
      // Never inspect og:restrictions:age (YouTube playlists and game stores emit "18+" on non-adult content)
      if (name !== 'rating' && name !== 'rating-label' && httpEquiv !== 'pics-label') continue;
      const c = String(m.content || '');
      if (RTA_RE.test(c)) rta = true;
      else if (SOFT_RATING_RE.test(c)) soft = true;
    }
    return { rta, soft };
  }
  function canonHost(h) { return h.replace(/(^|\.)twitter\.com$/, '$1x.com').replace(/(^|\.)threads\.com$/, '$1threads.net'); }
  function matchHostList(list, hostname) {
    const h = String(hostname || '').toLowerCase().replace(/\.+$/, '').replace(/^www\./, ''), hc = canonHost(h);
    return (list || []).some((b) => { const bc = canonHost(String(b || '')); return h === b || h.endsWith('.' + b) || hc === bc || hc.endsWith('.' + bc); });
  }
  function decideShield(opts) {
    const c = opts.cfg || {}, chat = !!opts.chat || isChatUrl(opts.hostname, opts.pathname);
    if ((c.offUntil || 0) > opts.now) return { mode: '', reason: '' };
    if (!chat && matchHostList(c.blurList, opts.hostname)) return { mode: 'all', reason: 'listed' };
    if (c.adult) {
      if (opts.hardAdult) return { mode: 'all', reason: 'adult' };
      if (opts.searchKind === 'strong') return { mode: 'all', reason: 'search' };
      if (opts.softAdult && !matchHostList(c.shieldLearned, opts.hostname)) return { mode: 'all', reason: 'adult' };
      if (opts.adultSearch || opts.unsafeSearch) return { mode: 'all', reason: 'search' };
      if (chat) return { mode: '', reason: '' };
      return { mode: 'marked', reason: '' };
    }
    return { mode: '', reason: '' };
  }

  // Export pure classifiers for fast Node unit testing without touching browser globals
  if (typeof module === 'object' && module.exports) {
    module.exports = { TOKENS, ADULT_SUBSTR, RTA_RE, SOFT_RATING_RE, MARKED_SEL, MEDIA_SEL, hostHasAdultToken, classifyQueryUrl, isAdultQueryUrl, isChatUrl, classifyMetaTags, decideShield };
    return;
  }

  if (window.top !== window || window.__dgShield) return;

  // SafeSearch by address, for the engines whose setting is one plain address word (each checked in a browser)
  const ENGINES = [
    { host: /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/, path: /^\/search$/, key: 'safe', value: 'active' },
    { host: /^(www\.|cn\.)?bing\.com$/, path: /^\/(search|images\/search|videos\/search)$/, key: 'adlt', value: 'strict' },
    { host: /^(html\.|lite\.|safe\.)?duckduckgo\.com$/, path: /^\/((html|lite)\/?)?$/, key: 'kp', value: '1' }
  ];
  function hasQueryParam(u, name) {
    for (const [k, v] of u.searchParams) if (k.toLowerCase() === name && v) return true;
    return false;
  }
  function unsafeSearch() {
    try {
      const h = location.hostname.toLowerCase(), e = ENGINES.find((x) => x.host.test(h) && x.path.test(location.pathname));
      if (!e) return null;
      const u = new URL(location.href);
      if (!hasQueryParam(u, 'q')) return null;
      let count = 0, exact = false, rawNames = [];
      for (const [k, v] of u.searchParams) {
        if (k.toLowerCase() === e.key) { count++; rawNames.push(k); if (k === e.key && v === e.value) exact = true; }
      }
      if (count === 1 && exact) return null;
      for (const rk of new Set(rawNames)) u.searchParams.delete(rk);
      u.searchParams.set(e.key, e.value);
      return u.toString();
    } catch (e) { return null; }
  }
  let safeRefused = false, lastHref = location.href;
  function forceSafe() {
    const to = unsafeSearch();
    if (!to) return false;
    let last = null;
    try { last = JSON.parse(sessionStorage.getItem('dg-safe') || 'null'); } catch (e) { /* storage blocked */ }
    if (last && last.to === to && Date.now() - last.t < 10000) { safeRefused = true; return false; }
    try { sessionStorage.setItem('dg-safe', JSON.stringify({ to, t: Date.now() })); } catch (e) { safeRefused = true; return false; }
    location.replace(to);
    return true;
  }

  const bare = () => location.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  const adultHost = () => hostHasAdultToken(location.hostname);
  // Latch detected <meta> rating flags per URL so a page script removing <meta> after load cannot unblur itself
  let metaHref = '', latchedMeta = { rta: false, soft: false };
  function readMetaFlags() {
    try {
      if (metaHref !== location.href) { metaHref = location.href; latchedMeta = { rta: false, soft: false }; }
      const els = document.querySelectorAll('meta[name="rating" i], meta[name="rating-label" i], meta[http-equiv="pics-label" i]');
      const arr = [];
      for (const m of els) arr.push({ name: m.getAttribute('name'), httpEquiv: m.getAttribute('http-equiv'), content: m.getAttribute('content') });
      const cur = classifyMetaTags(arr);
      latchedMeta = { rta: latchedMeta.rta || cur.rta, soft: latchedMeta.soft || cur.soft };
      return latchedMeta;
    } catch (e) { return latchedMeta; }
  }
  const hardAdult = () => adultHost() || readMetaFlags().rta;
  const adultPage = () => { const f = readMetaFlags(); return adultHost() || f.rta || f.soft; };

  let style = null;
  const sh = window.__dgShield = {
    mode: '', reason: '', searchKind: '', safeRefused: false, cfg: null,
    update, adultPage, hardAdult, markedSel: MARKED_SEL, mediaSel: MEDIA_SEL, key: bare, onChange: null
  };
  function tagMarked() {
    if (sh.mode !== 'marked') return;
    try {
      const nodes = document.querySelectorAll(MARKED_SEL);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.hasAttribute('data-dg-wrap') || n.matches(MEDIA_SEL)) continue;
        const mc = n.querySelectorAll('img,video,picture,canvas,iframe').length;
        if (mc > 1 || (mc >= 1 && (n.textContent || '').trim().length > 240)) n.setAttribute('data-dg-wrap', '1');
      }
    } catch (e) { /* ignore */ }
  }
  function paint() {
    if (sh.mode === 'marked') tagMarked();
    const css = sh.mode === 'all' ? (sh.reason === 'listed' ? ALL_LISTED : ALL) + MARKED : sh.mode === 'marked' ? MARKED : '';
    if (!css) { if (style) { style.remove(); style = null; } return; }
    if (!style) { style = document.createElement('style'); style.setAttribute('data-dg', 'shield'); }
    if (style.textContent !== css) style.textContent = css;
    const parent = document.head || document.documentElement;
    if (parent && style.parentNode !== parent) parent.appendChild(style);
    try { if (style.disabled) style.disabled = false; if (style.sheet && style.sheet.disabled) style.sheet.disabled = false; } catch (e) { /* ignore */ }
  }
  function update(cfg) {
    if (location.href !== lastHref) { lastHref = location.href; safeRefused = false; }
    if (cfg) sh.cfg = cfg;
    const c = sh.cfg;
    if (!c) return;
    if (c.adult && !safeRefused && unsafeSearch()) forceSafe();
    const mf = readMetaFlags();
    const qKind = classifyQueryUrl(location.href);
    const uSafe = !!unsafeSearch();
    sh.searchKind = qKind;
    sh.safeRefused = safeRefused && uSafe && !qKind;
    const dec = decideShield({
      cfg: c,
      hostname: location.hostname,
      pathname: location.pathname,
      now: Date.now(),
      hardAdult: adultHost() || mf.rta,
      softAdult: mf.soft,
      adultSearch: !!qKind,
      searchKind: qKind,
      unsafeSearch: uSafe
    });
    const changed = dec.mode !== sh.mode || dec.reason !== sh.reason;
    sh.mode = dec.mode; sh.reason = dec.reason;
    paint();
    if (changed && sh.onChange) { try { sh.onChange(); } catch (e) { /* the card is optional */ } }
  }

  const initQ = classifyQueryUrl(location.href);
  if (adultHost()) { sh.mode = 'all'; sh.reason = 'adult'; paint(); }
  else if (initQ || unsafeSearch()) { sh.mode = 'all'; sh.reason = 'search'; sh.searchKind = initQ; paint(); }
  chrome.storage.local.get(['commit', 'fx', 'learner']).then((o) => {
    const st = (o.commit && o.commit.settings) || {}, off = (o.fx && o.fx.shieldOff) || {};
    const sw = (o.learner && o.learner.personal && o.learner.personal.shieldWrong) || {};
    const learned = Object.keys(sw).filter((k) => Array.isArray(sw[k]) && sw[k].length >= 2);
    const incog = !!(chrome && chrome.extension && chrome.extension.inIncognitoContext);
    update({ adult: st.shieldAdult !== false, blurList: Array.isArray(st.blurList) ? st.blurList : [], shieldLearned: learned, offUntil: incog ? 0 : (off[bare()] || 0) });
  }).catch(() => update({ adult: true, blurList: [], shieldLearned: [], offUntil: 0 }));
  let mutTimer = 0;
  function startMarkedObserver() {
    tagMarked();
    if (!document.documentElement || typeof MutationObserver !== 'function') return;
    new MutationObserver(() => {
      if (sh.mode !== 'marked' || mutTimer) return;
      mutTimer = setTimeout(() => { mutTimer = 0; tagMarked(); }, 150);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { update(); startMarkedObserver(); }, { once: true });
  else startMarkedObserver();
  window.addEventListener('popstate', () => update());
  window.addEventListener('hashchange', () => update());
  setInterval(() => {
    update();
    if (style && sh.mode) {
      if (!style.isConnected) paint();
      else { try { if (style.disabled) style.disabled = false; if (style.sheet && style.sheet.disabled) style.sheet.disabled = false; } catch (e) { /* ignore */ } }
    }
  }, 2000);
})();
