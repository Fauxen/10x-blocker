// Builds the Gumroad product images and the thank-you guide from covers.html and guide.html in this folder.
// Run from dg/ (see CLAUDE.md):
//   docker run --rm --ipc=host -e NODE_PATH=/app/node_modules -v "${PWD}:/app:ro" -v "${PWD}\brand\gumroad:/out" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node brand/gumroad/render.js
// Fonts come from Google Fonts, so the container needs the network.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  // covers at twice Gumroad's 1280x720 minimum, thumbnail at twice its 600x600 minimum
  const p = await b.newPage({ viewport: { width: 1400, height: 3000 }, deviceScaleFactor: 2 });
  await p.goto('file:///app/brand/gumroad/covers.html');
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(800);
  if (!(await p.evaluate(() => document.fonts.check('800 40px Inter')))) throw new Error('Inter did not load: is the network on?');
  for (const id of ['cover-1', 'cover-2', 'cover-3', 'thumb']) {
    await p.locator('#' + id).screenshot({ path: '/out/' + id + '.png' });
    console.log('wrote', id + '.png');
  }
  // the guide: two A4 pages, and a check that nothing runs off the bottom of a page
  const g = await b.newPage({ viewport: { width: 794, height: 1123 } });
  await g.goto('file:///app/brand/gumroad/guide.html');
  await g.evaluate(() => document.fonts.ready);
  await g.waitForTimeout(800);
  const over = await g.evaluate(() => [...document.querySelectorAll('.page')].map((pg) => {
    const top = pg.getBoundingClientRect().top;
    return Math.round(Math.max(...[...pg.children].map((c) => c.getBoundingClientRect().bottom - top)));
  }));
  console.log('guide content heights (a page is 1123):', over.join(', '));
  if (over.some((h) => h > 1080)) throw new Error('the guide runs off a page; tighten it');
  await g.pdf({ path: '/out/10x-Blocker-guide.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  console.log('wrote 10x-Blocker-guide.pdf');
  await b.close();
})();
