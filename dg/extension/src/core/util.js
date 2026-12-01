/* 10x Blocker core: shared helpers.
 * Every file in src/core works in three places: the extension (service worker, content scripts, pages),
 * Node (tests, the population simulator) and the learning server. Nothing here touches the network or the page. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DG = root.DG || {}; root.DG.Util = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
  const logit = (p) => { p = clamp(p, 1e-6, 1 - 1e-6); return Math.log(p / (1 - p)); };
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const norm = (a) => Math.sqrt(dot(a, a));
  const round = (v, d = 3) => { const m = Math.pow(10, d); return Math.round(v * m) / m; };
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);

  // Randomness. Privacy noise must come from a cryptographic generator; the simulator passes a seeded one.
  function cryptoRandom() {
    const a = new Uint32Array(2);
    globalThis.crypto.getRandomValues(a);
    return (a[0] * 2097152 + (a[1] >>> 11)) / 9007199254740992; // 53-bit uniform in [0, 1)
  }
  function seeded(seed) { // mulberry32, for simulations and tests only
    let t = seed >>> 0;
    return function () {
      t = (t + 0x6D2B79F5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rng) {
    let u = 0;
    while (u === 0) u = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  }
  function gamma(shape, rng) { // Marsaglia and Tsang
    if (shape < 1) return gamma(shape + 1, rng) * Math.pow(rng() || 1e-12, 1 / shape);
    const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x, v;
      do { x = gaussian(rng); v = 1 + c * x; } while (v <= 0);
      v = v * v * v;
      const u = rng();
      if (u < 1 - 0.0331 * x * x * x * x) return d * v;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
  }
  function beta(a, b, rng) { const x = gamma(a, rng), y = gamma(b, rng); return x / (x + y); }

  // Time. Day keys and hour buckets are local time and never leave the device.
  // A day starts at 04:00 local wall-clock time, using calendar math so DST transitions never drift.
  const SEC = 1000, MIN = 60000, HOUR = 3600000, DAY = 86400000, DAY_START_HOUR = 4;
  function fmtDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function calendarDayKey(ts) { return fmtDate(new Date(ts)); }
  function dayKey(ts) {
    const d = new Date(ts);
    if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
    return fmtDate(d);
  }
  function shiftKey(key, deltaDays) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return String(key || '');
    return fmtDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (deltaDays || 0), 12, 0, 0));
  }
  // 0 night (0-5), 1 morning (6-9), 2 midday (10-13), 3 afternoon (14-17), 4 evening (18-21), 5 late (22-23)
  function hourBucket(ts) { const h = new Date(ts).getHours(); return h < 6 ? 0 : h < 10 ? 1 : h < 14 ? 2 : h < 18 ? 3 : h < 22 ? 4 : 5; }
  const HOUR_NAMES = ['night', 'morning', 'midday', 'afternoon', 'evening', 'late evening'];

  // Hostname -> registrable site ("old.reddit.com" -> "reddit.com"). A short list covers the common two-part suffixes.
  const TWO_PART = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.in', 'net.in', 'org.in',
    'com.pk', 'edu.pk', 'org.pk', 'net.pk', 'gov.pk', 'co.jp', 'com.br', 'com.cn', 'com.tr', 'co.kr', 'com.mx', 'co.za',
    'com.sg', 'com.my', 'com.sa', 'com.eg', 'com.ng', 'co.nz', 'com.ar', 'com.co', 'com.vn', 'com.ph', 'com.bd', 'com.hk', 'com.tw']);
  // Domains whose products are different things to the person using them: colab, scholar, mail and news are not
  // "google.com". These keep their subdomain ("colab.research.google.com"); www. still maps to the bare domain.
  const SPLIT = new Set(['google.com', 'yahoo.com', 'microsoft.com', 'live.com', 'apple.com', 'youtube.com']);
  const ALIAS = { 'twitter.com': 'x.com', 'threads.com': 'threads.net' };
  function siteOf(host) {
    if (!host) return '';
    host = String(host).toLowerCase().replace(/\.$/, '');
    if (/^[\d.]+$/.test(host) || host.indexOf(':') >= 0 || host.indexOf('.') < 0) return host;
    const parts = host.split('.');
    const base = parts.length >= 3 && TWO_PART.has(parts.slice(-2).join('.')) ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
    if (SPLIT.has(base) && host !== base) { const sub = host.replace(/^(www|m)\./, ''); return ALIAS[sub] || sub; }
    return ALIAS[base] || base;
  }
  function hostOf(url) { try { return new URL(url).hostname; } catch (e) { return ''; } }

  // A tab's title, made fit for "Back to “…”": no unread count in front ("(3) Inbox"), no site name at the end
  // ("Quarterly report - Google Docs"), cut at a word rather than mid-word. An empty result falls back to the site, and
  // so does a "title" that is only the address (what the browser shows for a page that has no title).
  const TITLE_SEP = /\s+[-–—|·•:]{1,2}\s+/;
  function cleanTitle(title, site, max, url) {
    const lim = max || 28;
    let t = String(title || '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
    const bareUrl = String(url || '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./, '');
    if (t && bareUrl && (t === url || bareUrl.indexOf(t.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./, '')) === 0)) t = '';
    t = t.replace(/^([([]\s*\d+\+?\s*[)\]]|[•●*]+)\s*/, '');
    const parts = t.split(TITLE_SEP).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) t = parts[0].length >= 3 ? parts[0] : parts.slice(0, 2).join(' – ');
    t = t.replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '').trim();
    if (!t) return String(site || '').replace(/^www\./, '');
    const chars = Array.from(t); // emoji and other wide characters are never cut in half
    if (chars.length <= lim) return t;
    let cut = chars.slice(0, lim).join('');
    const sp = cut.lastIndexOf(' ');
    if (sp >= lim * 0.45) cut = cut.slice(0, sp);
    return cut.replace(/[\s,.;:!?–—-]+$/, '') + '…';
  }

  function pruneTimes(arr, since) { return (arr || []).filter((t) => t > since); }

  // How long to wait after `fails` failed tries in a row to reach the learning server: 5, 10, 20, 40 ... minutes, at
  // most 6 hours, each spread over half to one and a half times that, so devices do not all come back at once
  // after an outage.
  function backoffMs(fails, rng) {
    const base = Math.min(6 * HOUR, 5 * MIN * Math.pow(2, Math.max(0, (fails || 1) - 1)));
    return Math.round(base * (0.5 + (rng || Math.random)()));
  }

  return { clamp, sigmoid, logit, dot, norm, round, finite, cryptoRandom, seeded, gaussian, gamma, beta,
    SEC, MIN, HOUR, DAY, DAY_START_HOUR, calendarDayKey, dayKey, shiftKey, hourBucket, HOUR_NAMES, siteOf, hostOf, cleanTitle, pruneTimes, backoffMs };
});
