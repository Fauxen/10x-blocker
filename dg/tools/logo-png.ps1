# Renders the 10x Blocker logo SVGs to PNG with Microsoft Edge (headless), then scales them down with high-quality
# resampling. Windows only. Run after `node tools/logo.js`:   powershell -File tools/logo-png.ps1
#   extension/icons/16.png, 32.png   from mark-16.svg (the simplified mark)
#   extension/icons/48.png, 128.png  from mark.svg
#   brand/mark-1024.png              the app icon at full size
#   brand/logo.png                   the lockup (mark + BLOCKER), transparent, 1600 px wide
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$icons = Join-Path $root 'extension\icons'
$brand = Join-Path $root 'brand'
New-Item -ItemType Directory -Force $brand | Out-Null
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found' }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('dglogo-' + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
Add-Type -AssemblyName System.Drawing

function Render($svg, $w, $h, $out) {
  $uri = 'file:///' + ((Join-Path $icons $svg) -replace '\\', '/')
  $html = Join-Path $tmp 'r.html'
  "<!doctype html><html><body style='margin:0;background:transparent'><img src='$uri' style='display:block;width:${w}px;height:${h}px'></body></html>" | Out-File -Encoding utf8 $html
  $ErrorActionPreference = 'Continue' # Edge reports progress on stderr, which Windows PowerShell would treat as an error
  & $edge --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --default-background-color=00000000 "--window-size=$w,$h" "--screenshot=$out" ('file:///' + ($html -replace '\\', '/')) 2>&1 | Out-Null
  $ErrorActionPreference = 'Stop'
  for ($i = 0; $i -lt 50 -and -not (Test-Path $out); $i++) { Start-Sleep -Milliseconds 200 }
  if (-not (Test-Path $out)) { throw "Edge did not render $svg" }
}
function Shrink($src, $size, $out) {
  $img = [Drawing.Image]::FromFile($src)
  $bmp = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingQuality = 'HighQuality'
  $g.Clear([Drawing.Color]::Transparent)
  $g.DrawImage($img, 0, 0, $size, $size)
  $g.Dispose(); $img.Dispose()
  $bmp.Save($out, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}

Render 'mark.svg' 1024 1024 (Join-Path $tmp 'mark.png')
Render 'mark-16.svg' 1024 1024 (Join-Path $tmp 'mark16.png')
Copy-Item (Join-Path $tmp 'mark.png') (Join-Path $brand 'mark-1024.png') -Force
Shrink (Join-Path $tmp 'mark16.png') 16 (Join-Path $icons '16.png')
Shrink (Join-Path $tmp 'mark16.png') 32 (Join-Path $icons '32.png')
Shrink (Join-Path $tmp 'mark.png') 48 (Join-Path $icons '48.png')
Shrink (Join-Path $tmp 'mark.png') 128 (Join-Path $icons '128.png')
$vb = ((Get-Content (Join-Path $icons 'logo.svg') -Raw) -match 'viewBox="0 0 (\d+) 128"') | Out-Null
$lw = [int]$Matches[1]
Render 'logo.svg' 1600 ([int][Math]::Round(1600 * 128 / $lw)) (Join-Path $brand 'logo.png')
Remove-Item -Recurse -Force $tmp
Write-Output 'icons and brand images written'
