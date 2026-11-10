// Build-time settings. Fill these in before you publish your own build.
//  DEFAULT_SERVER: your learning server, e.g. 'https://driftguard.example.org' (used until someone sets their own).
//  TIP_URL: the tip page for people outside Pakistan. It must be able to pay you where you live (from Pakistan, Gumroad
//    can; Buy Me a Coffee and Ko-fi can't). https only, with no tracking or affiliate code.
//  TIP_PK_URL: optional, a checkout in rupees for people in Pakistan. https only.
//  TIP_PK_QR: optional, a Raast QR picture inside this folder, e.g. 'pay/raast-qr.svg' (make it with tools/raast-qr.js
//    from the QR your bank app gives you). People scan it with any bank app, JazzCash or Easypaisa and type an amount.
//  TIP_PK_NAME: optional, the account name their app shows after scanning. Left empty, the page only says it will be
//    "one of the three students who make 10x Blocker".
//  With neither TIP_PK_URL nor TIP_PK_QR, "From PK" uses TIP_URL, charged in dollars, and says so.
//  Leave them all empty to hide "Support ♥" everywhere. Otherwise it opens support.html inside the extension, which
//  explains first and offers "International" and "From PK".
self.DG_CONFIG = {
  DEFAULT_SERVER: '',
  TIP_URL: 'https://rizwanster651.gumroad.com/l/support',
  TIP_PK_URL: '',
  TIP_PK_QR: 'pay/raast-qr.svg',
  TIP_PK_NAME: ''
};
