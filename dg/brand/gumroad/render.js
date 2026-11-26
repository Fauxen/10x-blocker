// Builds the Gumroad product images and the thank-you guide from covers.html and guide.html in this folder.
// Works both natively (`node brand/gumroad/render.js [--guide-only]`) and in Docker (writes to /out when present).
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

(async () => {
  const guideOnly = process.argv.includes('--guide-only');
  const outDir = fs.existsSync('/out') ? '/out' : __dirname;
  const toFileUrl = (p) => 'file:///' + p.replace(/\\/g, '/').replace(/^\/+/, '');

  const b = await chromium.launch({ channel: 'chromium', headless: true }).catch(() => chromium.launch({ headless: true }));

  if (!guideOnly) {
    const p = await b.newPage({ viewport: { width: 1400, height: 3000 }, deviceScaleFactor: 2 });
    await p.goto(toFileUrl(path.join(__dirname, 'covers.html')));
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(800);
    for (const id of ['cover-1', 'cover-2', 'cover-3', 'thumb']) {
      await p.locator('#' + id).screenshot({ path: path.join(outDir, id + '.png') });
      console.log('wrote', id + '.png');
    }
  }

  // the guide: two A4 pages, and a check that nothing runs off the bottom of a page
  const g = await b.newPage({ viewport: { width: 794, height: 1123 } });
  await g.goto(toFileUrl(path.join(__dirname, 'guide.html')));
  await g.evaluate(() => document.fonts.ready);
  await g.waitForTimeout(800);
  const over = await g.evaluate(() => [...document.querySelectorAll('.page')].map((pg) => {
    const top = pg.getBoundingClientRect().top;
    return Math.round(Math.max(...[...pg.children].map((c) => c.getBoundingClientRect().bottom - top)));
  }));
  console.log('guide content heights (a page is 1123):', over.join(', '));
  if (over.some((h) => h > 1095)) throw new Error('the guide runs off a page (' + over.join(', ') + '); tighten it');
  const pdfOut = path.join(outDir, '10x-Blocker-guide.pdf');
  await g.pdf({ path: pdfOut, format: 'A4', printBackground: true, preferCSSPageSize: true });
  console.log('wrote', pdfOut);

  // Sync extension/pay/10x-Blocker-guide.pdf automatically when writing in-repo so Gumroad & Raast copies never drift
  const extPay = path.join(__dirname, '..', '..', 'extension', 'pay', '10x-Blocker-guide.pdf');
  if (outDir === __dirname && fs.existsSync(path.dirname(extPay))) {
    fs.copyFileSync(pdfOut, extPay);
    console.log('synced', extPay);
  }
  await b.close();
})();
