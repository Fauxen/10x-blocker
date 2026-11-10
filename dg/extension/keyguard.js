// 10x Blocker key guard. It runs at document_start, before any of the page's own scripts, so its listeners are the
// first to see every key event. Keys typed into 10x Blocker's own boxes stop here, so:
//  - site shortcuts can't act on them (YouTube: space/k play, l seek, c captions, i miniplayer; X: n new post; j/k on many feeds);
//  - a site can't swallow the space bar with preventDefault, which made "I choose to keep scrolling" impossible to type;
//  - the page doesn't learn which keys were pressed.
// Typing still works: stopping an event's propagation does not cancel its default action (inserting the character).
// Presses and focus changes inside 10x Blocker's UI stop here too. A site's own pop-up (a sign-up wall, a cookie prompt)
// often traps the focus: it cancels mousedown outside itself or pulls the focus back when it sees focusin elsewhere,
// which left 10x Blocker's text box impossible to type in on Pinterest. The click itself is not stopped, so it still
// reaches 10x Blocker's buttons; focusing the box on a press is the browser's default action, which still happens.
// content.js sets window.__dgHost (its UI host element) and window.__dgKey (handles Enter in its own boxes).
(() => {
  'use strict';
  if (window.top !== window || window.__dgGuard) return;
  window.__dgGuard = true;
  const TYPES = ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'textInput', 'compositionstart', 'compositionupdate', 'compositionend',
    'focusin', 'focusout', 'focus', 'blur', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'];
  const guard = (e) => {
    const host = window.__dgHost;
    if (!host || !e.composedPath || e.composedPath().indexOf(host) < 0) return;
    e.stopImmediatePropagation();
    try { if (window.__dgKey) window.__dgKey(e); } catch (err) { /* never break typing */ }
  };
  for (const t of TYPES) window.addEventListener(t, guard, true);
})();
