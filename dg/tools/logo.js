#!/usr/bin/env node
/* 10x Blocker logo: writes the SVGs the extension and the server pages use. `node tools/logo.js`
 *   extension/icons/mark.svg     the app icon: a steel gear with "10x" glowing in its hub (also the base for the PNGs)
 *   extension/icons/mark-16.svg  the same, simplified for 16 px (fewer, bigger teeth and a thicker "10x")
 *   extension/icons/logo.svg     the lockup: the mark followed by "BLOCKER" in chrome letters
 * The letters are drawn as paths, so the logo looks the same everywhere, with no font needed.
 * PNGs: open each SVG at 1024 px in a browser and scale down (see tools/logo-png.ps1). */
'use strict';
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'extension', 'icons');

const f = (n) => Number(n.toFixed(2));
const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [f(64 + r * Math.cos(a)), f(64 + r * Math.sin(a))]; };
// A gear outline: `teeth` trapezoid teeth between the root circle and the tip circle.
function gear(teeth, rTip, rRoot, baseHalf, tipHalf) {
  const step = 360 / teeth; let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const p1 = pt(rRoot, a - baseHalf), p2 = pt(rTip, a - tipHalf), p3 = pt(rTip, a + tipHalf), p4 = pt(rRoot, a + baseHalf), p5 = pt(rRoot, a + step - baseHalf);
    d += (i ? 'L' : 'M') + p1 + 'L' + p2 + 'A' + rTip + ' ' + rTip + ' 0 0 1 ' + p3 + 'L' + p4 + 'A' + rRoot + ' ' + rRoot + ' 0 0 1 ' + p5;
  }
  return d.replace(/,/g, ' ') + 'Z';
}
const circle = (r) => `M${64 - r} 64a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const DEFS = (id) => `<defs>
<linearGradient id="${id}steel" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#f6f4fb"/><stop offset=".42" stop-color="#c3bdd6"/><stop offset=".5" stop-color="#6f6789"/><stop offset=".72" stop-color="#a59ebd"/><stop offset="1" stop-color="#e4e0ee"/>
</linearGradient>
<radialGradient id="${id}hub" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#3b2777"/><stop offset=".7" stop-color="#1b1236"/><stop offset="1" stop-color="#110b22"/></radialGradient>
<linearGradient id="${id}glow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3eeff"/><stop offset=".55" stop-color="#cdbcff"/><stop offset="1" stop-color="#9f7bff"/></linearGradient>
</defs>`;

// "10x" as shapes, in a box 62 wide and 34 tall, placed by the caller.
function tenX(id, x, y, s, heavy) {
  const w = heavy ? 10 : 8;
  return `<g transform="translate(${x} ${y}) scale(${s})">
<path d="M2 7.5 L11.5 0 H${15 + (heavy ? 1 : 0)} V34 H${7 - (heavy ? 1 : 0)} V10.5 L2 14 Z" fill="url(#${id}glow)"/>
<rect x="${19 + w / 2}" y="${w / 2}" width="${22 - w}" height="${34 - w}" rx="${(22 - w) / 2}" fill="none" stroke="url(#${id}glow)" stroke-width="${w}"/>
<path d="M${44 + w / 2.6} ${12 + w / 2.6} L${62 - w / 2.6} ${34 - w / 2.6} M${62 - w / 2.6} ${12 + w / 2.6} L${44 + w / 2.6} ${34 - w / 2.6}" stroke="url(#${id}glow)" stroke-width="${w * 0.9}" stroke-linecap="square"/>
</g>`;
}

function mark(id, small) {
  const g = small ? gear(8, 62, 49, 15, 9.5) : gear(10, 61, 51, 11, 7);
  const ring = small ? 41 : 43, hub = small ? 39 : 41;
  const rivets = small ? '' : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => { const [cx, cy] = pt(47, i * 36 + 18); return `<circle cx="${cx}" cy="${cy}" r="1.7" fill="#4b4462"/>`; }).join('');
  const glyphs = small ? tenX(id, 64 - 31 * 1.12, 64 - 17 * 1.12, 1.12, true) : tenX(id, 64 - 31 * 0.98, 64 - 17 * 0.98, 0.98, false);
  return `${DEFS(id)}
<path d="${g}${circle(ring)}" fill="url(#${id}steel)" fill-rule="evenodd" stroke="#0d0a17" stroke-width="${small ? 3 : 2}" stroke-linejoin="round"/>
${rivets}
<path d="${circle(hub)}" fill="url(#${id}hub)"/>
<path d="${circle(hub - 1.5)}" fill="none" stroke="#8b5cf6" stroke-opacity=".75" stroke-width="${small ? 2.5 : 1.8}"/>
${glyphs}`;
}

// BLOCKER: each letter is a stroked path in a 36 x 56 box (stroke 12, so the lines sit 6 in from the edge).
const LETTERS = {
  B: 'M6 50V6H21Q29 6 29 14V20Q29 28 21 28H6M6 28H23Q31 28 31 36V42Q31 50 23 50H6',
  L: 'M6 6V50H31',
  O: 'M14 6H23Q31 6 31 14V42Q31 50 23 50H14Q6 50 6 42V14Q6 6 14 6Z',
  C: 'M31 6H14Q6 6 6 14V42Q6 50 14 50H31',
  K: 'M6 6V50M31 6L11 28L31 50',
  E: 'M31 6H6V50H31M6 28H27',
  R: 'M6 50V6H21Q30 6 30 14V20Q30 28 21 28H6M21.5 33L31 50' // the leg starts inside the bowl's stroke, so its cap stays out of the counter
};
function word(id, x0, y0) {
  let x = x0, base = '', top = '';
  for (const ch of 'BLOCKER') {
    base += `<path transform="translate(${x} ${y0})" d="${LETTERS[ch]}"/>`;
    x += ch === 'L' ? 42 : 47;
  }
  top = base;
  // userSpaceOnUse is each letter's own (translated) space, so the band runs 0..56 in every letter
  return `<linearGradient id="${id}chrome" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="56">
<stop offset="0" stop-color="#ffffff"/><stop offset=".44" stop-color="#d7d1e6"/><stop offset=".5" stop-color="#6c6486"/><stop offset=".74" stop-color="#ada6c4"/><stop offset="1" stop-color="#efebf7"/>
</linearGradient>
<g fill="none" stroke="#0d0a17" stroke-width="16" stroke-linejoin="miter" stroke-linecap="square">${base}</g>
<g fill="none" stroke="url(#${id}chrome)" stroke-width="12" stroke-linejoin="miter" stroke-linecap="square">${top}</g>`;
}
const LOGO_W = 150 + 47 * 6 + 42 + 4;

const svg = (vb, w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;
const MARK = svg('0 0 128 128', 128, 128, mark('m', false), '10x Blocker');
const MARK16 = svg('0 0 128 128', 128, 128, mark('s', true), '10x Blocker');
const LOGO = svg(`0 0 ${LOGO_W} 128`, LOGO_W, 128, mark('l', false) + word('l', 150, 36), '10x Blocker');

if (require.main === module) {
  fs.writeFileSync(path.join(OUT, 'mark.svg'), MARK);
  fs.writeFileSync(path.join(OUT, 'mark-16.svg'), MARK16);
  fs.writeFileSync(path.join(OUT, 'logo.svg'), LOGO);
  // the server's pages inline the same SVGs (its Docker image has no extension/icons folder)
  fs.writeFileSync(path.join(__dirname, '..', 'server', 'brand.js'), '// generated by tools/logo.js\nmodule.exports = ' +
    JSON.stringify({ LOGO: LOGO.trim(), MARK: MARK.trim(), LOGO_W }, null, 1) + ';\n');
  console.log('wrote mark.svg, mark-16.svg, logo.svg to ' + OUT + ', and server/brand.js');
}
module.exports = { MARK, MARK16, LOGO, LOGO_W };
