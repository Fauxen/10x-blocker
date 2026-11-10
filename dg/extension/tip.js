// Which payment options this build really has. Links must be plain https; the Raast QR must be a picture inside the
// extension folder, named by a plain relative path, so the support page still loads nothing from the network.
(function () {
  const https = (u) => (/^https:\/\/\S+$/.test(u || '') ? u : '');
  const local = (p) => (typeof p === 'string' && /^[\w-]+(\/[\w-]+)*\.(svg|png)$/i.test(p) ? p : '');
  const text = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 60) : '');
  globalThis.DG_TIP = (cfg) => {
    const c = cfg || {};
    return { abroad: https(c.TIP_URL), pkUrl: https(c.TIP_PK_URL), qr: local(c.TIP_PK_QR), name: text(c.TIP_PK_NAME) };
  };
})();
