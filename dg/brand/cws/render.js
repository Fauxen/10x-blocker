// Renders Chrome Web Store screenshots (1280x800) and small promo tile (440x280) from screenshots.html
// and saves them as 24-bit opaque PNGs (no alpha channel, as required by Chrome Web Store).
// Run from dg/:  node brand/cws/render.js
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

(async () => {
  const browser = await pw.chromium.launch({ channel: 'chromium', headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  await page.goto('file://' + path.join(__dirname, 'screenshots.html'));
  await page.evaluate(() => document.fonts.ready);

  const targets = [
    ['#screen-1', 'screen-1-nudge.png'],
    ['#screen-2', 'screen-2-popup.png'],
    ['#screen-3', 'screen-3-features.png'],
    ['#screen-4', 'screen-4-privacy.png'],
    ['#promo-small', 'promo-440x280.png']
  ];
  for (const [sel, file] of targets) {
    const out = path.join(__dirname, file);
    const tmp = out + '.rgba.png';
    await page.locator(sel).screenshot({ path: tmp, omitBackground: false });
    // Strip alpha channel cleanly via .NET System.Drawing to strict Format24bppRgb
    const ps = `
      Add-Type -AssemblyName System.Drawing
      $src = [System.Drawing.Image]::FromFile('${tmp.replace(/'/g, "''")}')
      $bmp = New-Object System.Drawing.Bitmap($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.DrawImage($src, 0, 0, $src.Width, $src.Height)
      $g.Dispose(); $src.Dispose()
      $bmp.Save('${out.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
      $w = $bmp.Width; $h = $bmp.Height; $pf = $bmp.PixelFormat.ToString()
      $bmp.Dispose()
      Remove-Item -Force '${tmp.replace(/'/g, "''")}'
      Write-Output "${file}: $($w)x$($h) $pf"
    `;
    const msg = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim();
    console.log(msg);
  }
  // Store listing icon: 96x96 icon centered with 16px transparent margin on a 128x128 canvas (CWS guideline)
  const markPng = path.join(__dirname, '..', 'mark-1024.png');
  const iconOut = path.join(__dirname, 'store-icon-128.png');
  const iconPs = `
    Add-Type -AssemblyName System.Drawing
    $src = [System.Drawing.Image]::FromFile('${markPng.replace(/'/g, "''")}')
    $bmp = New-Object System.Drawing.Bitmap(128, 128, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingQuality = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.DrawImage($src, 16, 16, 96, 96)
    $g.Dispose(); $src.Dispose()
    $bmp.Save('${iconOut.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
    $w = $bmp.Width; $h = $bmp.Height; $pf = $bmp.PixelFormat.ToString()
    $bmp.Dispose()
    Write-Output "store-icon-128.png: $($w)x$($h) $pf"
  `;
  console.log(execFileSync('powershell.exe', ['-NoProfile', '-Command', iconPs], { encoding: 'utf8' }).trim());
  await browser.close();
})();
