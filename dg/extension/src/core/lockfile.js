/* 10x Blocker core: "Lock it on", the opt-in strict setup (user, 10 Nov 2026: "getting to [Cold Turkey's] level is
 * good enough"). It writes two Windows registry files from the browser's own published policies, checked in Chrome's and
 * Edge's policy docs on 10 Nov 2026:
 *  - ExtensionSettings: 10x Blocker force-installed from the store it came from, so it can't be switched off or removed
 *    from the extensions page, with its icon kept on the toolbar (Chrome toolbar_pin, Edge toolbar_state). On a personal
 *    Windows PC this works only for an extension from the Chrome Web Store or Edge Add-ons.
 *  - private windows off (IncognitoModeAvailability / InPrivateModeAvailability = 1), because policy-installed
 *    extensions don't reach them; guest windows off and no new profiles (Cold Turkey blocks guest browsing too).
 * The undo file deletes exactly those values. Running either needs the Windows admin password; nothing here touches
 * the registry or the network itself. Removing a force-installed extension's policy makes the browser uninstall it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DG = root.DG || {}; root.DG.LockFile = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORE_URL = { chrome: 'https://clients2.google.com/service/update2/crx', edge: 'https://edge.microsoft.com/extensionwebstorebase/v1/crx' };
  const KEY = { chrome: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome', edge: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge' };
  const NAMES = {
    chrome: { incognito: 'IncognitoModeAvailability', guest: 'BrowserGuestModeEnabled', addProfile: 'BrowserAddPersonEnabled' },
    edge: { incognito: 'InPrivateModeAvailability', guest: 'BrowserGuestModeEnabled', addProfile: 'BrowserAddProfileEnabled' }
  };
  const ID = /^[a-p]{32}$/; // what a browser extension id looks like

  // the store address the extension was installed from, if it is one of the two stores; else that browser's own store
  function updateUrl(browser, fromManifest) {
    const u = String(fromManifest || '');
    if (u === STORE_URL.chrome || u === STORE_URL.edge) return u;
    return STORE_URL[browser];
  }
  const regString = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

  // o: { browser: 'chrome' | 'edge', id, updateUrl (from management.getSelf) }
  function lockReg(o) {
    const browser = o && o.browser === 'edge' ? 'edge' : o && o.browser === 'chrome' ? 'chrome' : '';
    if (!browser) throw new Error('browser must be chrome or edge');
    if (!ID.test(String(o.id || ''))) throw new Error('not an extension id');
    const n = NAMES[browser], entry = { installation_mode: 'force_installed', update_url: updateUrl(browser, o.updateUrl) };
    if (browser === 'chrome') entry.toolbar_pin = 'force_pinned'; else entry.toolbar_state = 'force_shown';
    const settings = JSON.stringify({ [o.id]: entry });
    return ['Windows Registry Editor Version 5.00', '',
      '; 10x Blocker: lock it on (' + (browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome') + '). Turns 10x Blocker into an extension the',
      '; browser keeps on, and switches off private windows, guest windows and adding profiles. Undo it from 10x Blocker\'s',
      '; Settings once your lock date has passed.', '',
      '[' + KEY[browser] + ']',
      '"ExtensionSettings"=' + regString(settings),
      '"' + n.incognito + '"=dword:00000001',
      '"' + n.guest + '"=dword:00000000',
      '"' + n.addProfile + '"=dword:00000000', ''].join('\r\n');
  }
  // Unlocks without uninstalling: switches installation_mode from force_installed to normal_installed so 10x Blocker
  // and all saved data stay in place while the on/off switch, private windows, guest mode and profiles return.
  function unlockReg(o) {
    const browser = o && o.browser === 'edge' ? 'edge' : o && o.browser === 'chrome' ? 'chrome' : '';
    if (!browser) throw new Error('browser must be chrome or edge');
    if (!ID.test(String(o.id || ''))) throw new Error('not an extension id');
    const n = NAMES[browser], entry = { installation_mode: 'normal_installed', update_url: updateUrl(browser, o.updateUrl) };
    const settings = JSON.stringify({ [o.id]: entry });
    return ['Windows Registry Editor Version 5.00', '',
      '; 10x Blocker: unlock (' + (browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome') + '). Keeps 10x Blocker and your saved data',
      '; installed, unlocks its on/off switch, and restores private windows, guest windows and adding profiles.', '',
      '[' + KEY[browser] + ']',
      '"ExtensionSettings"=' + regString(settings),
      '"' + n.incognito + '"=-',
      '"' + n.guest + '"=-',
      '"' + n.addProfile + '"=-', ''].join('\r\n');
  }
  function undoReg(o) {
    const browser = o && o.browser === 'edge' ? 'edge' : o && o.browser === 'chrome' ? 'chrome' : '';
    if (!browser) throw new Error('browser must be chrome or edge');
    const n = NAMES[browser];
    return ['Windows Registry Editor Version 5.00', '',
      '; 10x Blocker: undo the lock (' + (browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome') + '). Removes exactly what the lock file set.',
      '; The browser then takes 10x Blocker off too; install it again from the store if you want it without the lock.', '',
      '[' + KEY[browser] + ']',
      '"ExtensionSettings"=-',
      '"' + n.incognito + '"=-',
      '"' + n.guest + '"=-',
      '"' + n.addProfile + '"=-', ''].join('\r\n');
  }
  // regedit's own format: UTF-16 little-endian with a byte-order mark
  function encode(text) {
    const s = String(text), out = new Uint8Array(2 + s.length * 2);
    out[0] = 0xff; out[1] = 0xfe;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[2 + i * 2] = c & 0xff; out[3 + i * 2] = c >> 8; }
    return out;
  }

  const PLANS = { day: 1, week: 7, month: 30 }; // days locked; unlocking waits until then, then the cooling-off
  return { STORE_URL, KEY, NAMES, PLANS, updateUrl, lockReg, unlockReg, undoReg, encode };
});
