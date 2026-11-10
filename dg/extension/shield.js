// 10x Blocker picture shield. It runs at document_start, before the page draws anything, so the pictures on an adult
// site, or on a site you chose to blur, are blurred from the very first frame instead of flashing up first.
//  - Adult sites are recognised in the browser, from the page's own rating tags (the "Restricted To Adults" RTA label
//    and rating=adult that adult sites publish so filters can find them) and from the site's name. Nothing about it is
//    sent anywhere, and adult sites are not on the public site list, so they never reach the saved daily history.
//  - On every other site, posts the site itself marks NSFW (old Reddit's over18, nsfw attributes and classes) are
//    blurred while the setting is on.
//  - Sites on your "always blur" list have all their pictures and videos blurred.
//  - Search engines (Google, Bing, DuckDuckGo): their own SafeSearch is switched on in the address before the results
//    load, because they judge pictures far better than any word list could. A search whose words are plainly adult has
//    its results' pictures blurred too, on any site. Both follow the same setting, so turning them off waits out the
//    cooling-off like any other loosening. (User, 10 Nov 2026: "no porno should be available from the get-go".)
// It only adds one <style> element; the page's own content is never read or changed. content.js draws the card that
// goes with it (what this is, Close or Back, and "Show them" with the typed sentence and a "Keep going"), and passes
// on changes from the background (window.__dgShield.update). Pausing 10x Blocker does not unblur: the shield has its own
// way through, so pausing is not a shortcut around it.
(() => {
  'use strict';
  if (window.top !== window || window.__dgShield) return;

  // Whole parts of the site's name (split at dots and dashes), so "essex" or "sexualhealth" do not match "sex".
  const TOKENS = new Set(['porn', 'porno', 'pornhub', 'xxx', 'sex', 'nsfw', 'hentai', 'xvideos', 'xnxx', 'xhamster', 'redtube', 'youporn',
    'spankbang', 'eporner', 'tnaflix', 'txxx', 'beeg', 'hqporner', 'porntrex', 'onlyfans', 'fansly', 'chaturbate', 'stripchat',
    'bongacams', 'camsoda', 'livejasmin', 'cam4', 'myfreecams', 'rule34', 'nhentai', 'hanime', 'e621', 'brazzers', 'motherless',
    'erome', 'thothub', 'fapello', 'literotica', 'xvideos2', 'xhamsterlive']);
  const RATING = /RTA-5042-1996-1400-1577-RTA|\badult\b|\b18\+|\bxxx\b|restricted to adults/i;
  const ALL = 'img,video,picture,canvas,iframe,embed,object,image,[style*="background-image"]{filter:blur(28px) grayscale(1) !important}';
  const MARKED = '.over18,.nsfw,[nsfw]:not([nsfw="false"]),[data-nsfw="true"],[data-is-nsfw="true"],[data-over18="true"]{filter:blur(18px) grayscale(1) !important}';

  // words in a search (any site's search box) that mean adult content: the site-name words plus plain ones. A false
  // match only blurs the pictures on that results page, with the usual way through.
  const QUERY_WORDS = new Set([...TOKENS, 'nude', 'nudes', 'naked', 'nudity', 'boobs', 'tits', 'titties', 'pussy', 'milf', 'blowjob', 'handjob',
    'cumshot', 'creampie', 'gangbang', 'bdsm', 'fetish', 'camgirl', 'camgirls', 'sexy', 'horny', 'nsfw', 'r34', 'pornstar', 'pornstars']);
  const QUERY_KEYS = ['q', 'query', 'search', 'search_query', 'p', 'text', 'k', 'keyword', 'keywords', 's', 'term', 'tags'];
  function adultSearch() {
    try {
      const u = new URL(location.href);
      return QUERY_KEYS.some((k) => { const v = u.searchParams.get(k); return !!v && v.toLowerCase().split(/[^a-z0-9]+/).some((w) => QUERY_WORDS.has(w)); });
    } catch (e) { return false; }
  }
  // SafeSearch by address, for the engines whose setting is one plain address word (each checked in a browser)
  const ENGINES = [
    { host: /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/, path: /^\/search$/, key: 'safe', value: 'active' },
    { host: /^(www\.|cn\.)?bing\.com$/, path: /^\/(search|images\/search|videos\/search)$/, key: 'adlt', value: 'strict' },
    { host: /^(html\.)?duckduckgo\.com$/, path: /^\/(html\/?)?$/, key: 'kp', value: '1' }
  ];
  function unsafeSearch() { // the engine's results page without its SafeSearch word, and the address it should have
    try {
      const h = location.hostname.toLowerCase(), e = ENGINES.find((x) => x.host.test(h) && x.path.test(location.pathname));
      if (!e) return null;
      const u = new URL(location.href);
      if (!u.searchParams.get('q') || u.searchParams.get(e.key) === e.value) return null;
      u.searchParams.set(e.key, e.value);
      return u.toString();
    } catch (e) { return null; }
  }
  // Load the same results again with SafeSearch on. If the engine sends it back without the word anyway (it has been
  // sent once in the last 10 seconds), never loop: blur that page's pictures instead.
  let safeRefused = false;
  function forceSafe() {
    const to = unsafeSearch();
    if (!to) return false;
    let last = null;
    try { last = JSON.parse(sessionStorage.getItem('dg-safe') || 'null'); } catch (e) { /* storage blocked */ }
    if (last && last.to === to && Date.now() - last.t < 10000) { safeRefused = true; return false; }
    try { sessionStorage.setItem('dg-safe', JSON.stringify({ to, t: Date.now() })); } catch (e) { safeRefused = true; return false; } // no guard, no redirect
    location.replace(to);
    return true;
  }

  const bare = () => location.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  const onList = (list) => { const h = bare(); return (list || []).some((b) => h === b || h.endsWith('.' + b)); };
  const adultHost = () => location.hostname.toLowerCase().split(/[.-]/).some((t) => TOKENS.has(t));
  function adultMeta() {
    try {
      for (const m of document.querySelectorAll('meta[name="rating" i], meta[name="rating-label" i], meta[http-equiv="pics-label" i], meta[property="og:restrictions:age" i]')) {
        if (RATING.test(String(m.getAttribute('content') || ''))) return true;
      }
    } catch (e) { /* odd documents */ }
    return false;
  }
  const adultPage = () => adultHost() || adultMeta();

  let style = null;
  const sh = window.__dgShield = { mode: '', reason: '', cfg: null, update, adultPage, key: bare, onChange: null };
  function paint() {
    const css = sh.mode === 'all' ? ALL + MARKED : sh.mode === 'marked' ? MARKED : '';
    if (!css) { if (style) { style.remove(); style = null; } return; }
    if (!style) { style = document.createElement('style'); style.setAttribute('data-dg', 'shield'); }
    if (style.textContent !== css) style.textContent = css;
    const parent = document.head || document.documentElement;
    if (parent && style.parentNode !== parent) parent.appendChild(style);
  }
  // cfg: { adult (the setting), blurList, offUntil (shown for a while with "Show them") }
  function update(cfg) {
    if (cfg) sh.cfg = cfg;
    const c = sh.cfg;
    if (!c) return;
    let mode = '', reason = '';
    // SafeSearch stays on even while "Show them" is: that only unblurs the pictures SafeSearch already let through
    if (c.adult && !safeRefused && unsafeSearch()) forceSafe();
    if (!((c.offUntil || 0) > Date.now())) {
      if (onList(c.blurList)) { mode = 'all'; reason = 'listed'; }
      else if (c.adult && adultPage()) { mode = 'all'; reason = 'adult'; }
      else if (c.adult && (adultSearch() || unsafeSearch())) { mode = 'all'; reason = 'search'; } // (unsafe: on its way to SafeSearch, or refused it)
      else if (c.adult) mode = 'marked';
    }
    const changed = mode !== sh.mode || reason !== sh.reason;
    sh.mode = mode; sh.reason = reason;
    paint();
    if (changed && sh.onChange) { try { sh.onChange(); } catch (e) { /* the card is optional */ } }
  }

  // The settings are read straight from storage (the background may still be starting up). Until they arrive, a site
  // whose name is plainly adult is blurred anyway (the setting is on unless you turned it off), so there is no flash.
  if (adultHost()) { sh.mode = 'all'; sh.reason = 'adult'; paint(); }
  else if (adultSearch() || unsafeSearch()) { sh.mode = 'all'; sh.reason = 'search'; paint(); } // until the setting arrives
  chrome.storage.local.get(['commit', 'fx']).then((o) => {
    const st = (o.commit && o.commit.settings) || {}, off = (o.fx && o.fx.shieldOff) || {};
    update({ adult: st.shieldAdult !== false, blurList: Array.isArray(st.blurList) ? st.blurList : [], offUntil: off[bare()] || 0 });
  }).catch(() => update({ adult: true, blurList: [], offUntil: 0 }));
  // rating tags are in the page's head: look again once it has been read, and keep an eye on single-page sites that
  // change pages (and their tags) without loading, and on pages that rebuild their head
  document.addEventListener('DOMContentLoaded', () => update(), { once: true });
  setInterval(() => { update(); if (style && sh.mode && !style.isConnected) paint(); }, 2000);
})();
