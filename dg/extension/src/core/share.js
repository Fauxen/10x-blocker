/* 10x Blocker core: "Tell a friend" (user, 10 Nov 2026: "I just want it to spread by the people, cuz they may sometimes
 * forget to share something useful"). Which link friends are sent to, the ready message, and one plain link per app.
 * Only the message and the link ever go out, and only when the person taps one; nothing about them is added.
 *  - The link: SHARE_URL from config.js if it is a plain https address; else, for a copy installed from a store, that
 *    store's own page for it (Chrome Web Store or Edge Add-ons, by id); else none, and Share is hidden.
 *  - The apps: WhatsApp's own click-to-chat with a pre-filled message (wa.me/?text=, per its help page, read 10 Nov 2026:
 *    it opens a list of contacts), email, Telegram, X and Facebook. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DG = root.DG || {}; root.DG.Share = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORE = { chrome: 'https://clients2.google.com/service/update2/crx', edge: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx' };
  const PAGE = { chrome: 'https://chromewebstore.google.com/detail/', edge: 'https://microsoftedge.microsoft.com/addons/detail/' };
  const plain = (u) => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');

  // cfg: DG_CONFIG; self: what chrome.management.getSelf() said (or null)
  function link(cfg, self) {
    const s = self || {}, id = String(s.id || '');
    const store = (/^[a-p]{32}$/.test(id) && s.installType !== 'development')
      ? (s.updateUrl === STORE.chrome ? PAGE.chrome + id : s.updateUrl === STORE.edge ? PAGE.edge + id : '')
      : '';
    const own = plain(cfg && cfg.SHARE_URL);
    if (own && !(store && (own.startsWith(PAGE.chrome) || own.startsWith(PAGE.edge)))) return own;
    return store || own;
  }
  const message = (url) => 'I’ve been using 10x Blocker, a free browser extension that gently nudges you out of endless feeds (never mid-chat). No ads, no account. It might help you too: ' + url;
  const SUBJECT = 'A free extension that gets you out of endless feeds';
  const enc = encodeURIComponent;
  // text: the message as the person left it (it should hold the link); url: the link on its own, for the apps that want it
  function links(text, url) {
    return {
      whatsapp: 'https://wa.me/?text=' + enc(text),
      email: 'mailto:?subject=' + enc(SUBJECT) + '&body=' + enc(text),
      telegram: 'https://t.me/share/url?url=' + enc(url) + '&text=' + enc(text.split(url).join('').trim()),
      x: 'https://x.com/intent/post?text=' + enc(text),
      facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + enc(url)
    };
  }
  return { link, message, links, SUBJECT, PAGE };
});
