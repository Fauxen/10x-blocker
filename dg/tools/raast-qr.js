// Turns the Raast QR your bank app (or JazzCash / Easypaisa) gives you into a sharp extension/pay/raast-qr.svg for the
// "From PK" view, after checking what the code holds. It never sends anything anywhere. Run from dg/, with the picture
// saved in your Downloads folder as raast-qr.png (or .jpg):
//
//   docker run --rm -v "${PWD}:/app" -v "$HOME\Downloads:/in:ro" -w /app node:22-alpine sh -c "npm i --prefix /tmp/q qrcode@1.5.4 jsqr@1.4.0 pngjs@7.0.0 jpeg-js@0.4.4 >/dev/null 2>&1 && NODE_PATH=/tmp/q/node_modules node tools/raast-qr.js /in/raast-qr.png"
//
// (The npm packages are only for this step; nothing from them ships in the extension.)
// For a test picture that is not a real account:  node tools/raast-qr.js --text "<anything>" --out <file.svg>
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const QR = require('qrcode'), jsQR = require('jsqr'), { PNG } = require('pngjs'), jpeg = require('jpeg-js');

const OPTS = { errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } };
function decode(file) { // a PNG or JPG, such as a phone screenshot with the code somewhere in it
  const buf = fs.readFileSync(file);
  const img = buf.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? PNG.sync.read(buf)
    : buf[0] === 0xff && buf[1] === 0xd8 ? jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 1024 }) : null;
  if (!img) throw new Error('not a PNG or JPG');
  const r = jsQR(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height, { inversionAttempts: 'attemptBoth' });
  if (!r) throw new Error('no QR code');
  return r.data;
}

// EMV-style payment codes are id (2 digits), length (2 digits), value, repeated; ids 26-51 and 62 hold nested fields
function tlv(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const id = s.slice(i, i + 2), n = Number(s.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(s.slice(i + 2, i + 4)) || i + 4 + n > s.length) return null;
    out.push({ id, v: s.slice(i + 4, i + 4 + n) }); i += 4 + n;
  }
  return out;
}
function crc16(s) { // CRC-16/CCITT-FALSE, which EMV payment codes end with (field 63)
  let c = 0xffff;
  for (const b of Buffer.from(s, 'utf8')) { c ^= b << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, '0');
}
const mask = (s, keep) => '•'.repeat(Math.max(0, s.length - keep)) + s.slice(-keep);

async function writeSvg(text, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, await QR.toString(text, Object.assign({ type: 'svg' }, OPTS)));
  // read our own picture back, to be sure it says exactly the same thing
  const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qr-')), 'check.png');
  await QR.toFile(png, text, Object.assign({ scale: 8 }, OPTS, { margin: 4 }));
  if (decode(png) !== text) throw new Error('the new picture does not read back the same; nothing was changed');
}

(async () => {
  const args = process.argv.slice(2);
  if (args[0] === '--text') { await writeSvg(args[1], args[3]); console.log('wrote ' + args[3]); return; }
  const src = args[0];
  if (!src || !fs.existsSync(src)) { console.log('No picture at ' + src + '. Save the QR from your bank app into Downloads as raast-qr.png.'); process.exit(1); }
  let text;
  try { text = decode(src); } catch (e) { console.log('Could not read a QR code there (' + e.message + '). Crop it closer to the code, or save it again from the app as PNG or JPG.'); process.exit(1); }

  const top = tlv(text), get = (id) => (top || []).find((f) => f.id === id);
  const fail = (why) => { console.log('NOT USED: ' + why); process.exit(1); };
  console.log('Read a QR code of ' + text.length + ' characters.');
  // two layouts: "01", the EMV one shops use (CRC in field 63), and "02", Raast's person-to-person one, as Meezan's app
  // makes it (10 Nov 2026: fields 00, 01, 02, 04 = IBAN, and the CRC last, in field 10)
  const format = get('00') && get('00').v;
  if (!top || !['01', '02'].includes(format)) fail('it is not a payment code this tool knows (EMV or Raast), so other banks\' apps may not read it. In your bank app, look for "Raast QR" rather than an app-only QR.');
  console.log('Layout: ' + (format === '01' ? 'EMV (the shop kind)' : 'Raast person-to-person'));
  const all = top.flatMap((f) => (format === '01' && /^(2[6-9]|[34]\d|5[01]|62)$/.test(f.id) && tlv(f.v) ? [f].concat(tlv(f.v)) : [f]));
  const crc = top[top.length - 1];
  if (crc.v.length !== 4 || (format === '01' && crc.id !== '63') || crc16(text.slice(0, text.length - 4)) !== crc.v.toUpperCase()) fail('its check digits are wrong, so apps would refuse it. Save the QR again from the app.');
  if (format === '01' && get('54')) fail('it has a fixed amount in it, so people could not type their own. Make the QR again without an amount.');
  const known = format === '01' ? null : ['00', '01', '02', '04', crc.id];
  const extra = known ? top.filter((f) => !known.includes(f.id)).map((f) => f.id) : [];
  if (extra.length) fail('it has fields this tool has not seen before (' + extra.join(', ') + '), which could be a fixed amount. Make a plain QR without an amount, or check it by hand.');
  const kind = get('01') ? (get('01').v === '11' ? 'reusable (static)' : get('01').v === '12' ? 'one-time (dynamic)' : 'unknown') : 'not stated';
  if (get('01') && get('01').v === '12') fail('it is a one-time code. Make a reusable one, without an amount.');
  console.log('Kind: ' + kind + '. Currency: ' + (get('53') ? (get('53').v === '586' ? 'rupees' : 'code ' + get('53').v) : 'not stated') + '. Amount: none, so people type their own.');
  if (format === '01') console.log('Mentions Raast: ' + (/raast/i.test(text) ? 'yes' : 'no (that can be fine; banks name it differently)'));
  const iban = (text.match(/PK\d{2}[A-Z]{4}\d{16}/) || [])[0], phone = (text.match(/(?:\+?92|0)3\d{9}/) || [])[0];
  console.log('Holds an IBAN: ' + (iban ? 'yes, ending ' + iban.slice(-4) : 'no'));
  console.log('Holds a phone number: ' + (phone ? 'YES, ' + mask(phone, 3) + '. Anyone who reads the code can see it; an IBAN-based QR avoids that.' : 'no'));
  const name = format === '01' && get('59');
  console.log('Name in the code: ' + (name ? '"' + name.v + '"' : 'none. (Their app still shows the account title from the bank before they send, like any transfer.)'));
  console.log('Fields: ' + all.map((f) => f.id).join(' '));
  const out = args[1] === '--out' ? args[2] : path.join(__dirname, '..', 'extension', 'pay', 'raast-qr.svg');
  await writeSvg(text, out);
  console.log('\nWrote ' + out + ' (read back and matched). Set in extension/config.js:');
  console.log("  TIP_PK_QR: 'pay/raast-qr.svg',");
  if (name) console.log("  TIP_PK_NAME: '" + name.v.replace(/'/g, '') + "'");
})().catch((e) => { console.log('ERROR ' + (e && e.message || e)); process.exit(2); });
