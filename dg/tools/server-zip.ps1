# Builds driftguard-server.zip (next to dg/): exactly the files the server needs, with forward-slash names so it unzips
# right on Linux. Run from dg/:   powershell -ExecutionPolicy Bypass -File tools\server-zip.ps1
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$dg = Split-Path -Parent $PSScriptRoot
$names = 'compose.yaml', 'Dockerfile', '.dockerignore', '.env.example', 'DEPLOY.md', 'deploy/Caddyfile',
  'server/core.js', 'server/net.js', 'server/server.js', 'server/pages.js', 'server/brand.js',
  'extension/src/core/bandit.js', 'extension/src/core/commit.js', 'extension/src/core/learner.js', 'extension/src/core/meter.js',
  'extension/src/core/migrate.js', 'extension/src/core/model.js', 'extension/src/core/nudges.js', 'extension/src/core/policy.js',
  'extension/src/core/privacy.js', 'extension/src/core/sites.js', 'extension/src/core/util.js'
$out = Join-Path (Split-Path -Parent $dg) 'driftguard-server.zip'
$tmp = "$out.new"
if (Test-Path $tmp) { Remove-Item $tmp -Confirm:$false }
$fs = [IO.File]::Open($tmp, 'CreateNew')
$zip = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Create)
foreach ($n in $names) {
  $src = Join-Path $dg ($n -replace '/', '\')
  $e = $zip.CreateEntry($n, [IO.Compression.CompressionLevel]::Optimal)
  $w = $e.Open(); $b = [IO.File]::ReadAllBytes($src); $w.Write($b, 0, $b.Length); $w.Dispose()
}
$zip.Dispose(); $fs.Dispose()
Move-Item -Force $tmp $out
$z = [IO.Compression.ZipFile]::OpenRead($out)
'driftguard-server.zip: ' + $z.Entries.Count + ' entries, ' + ($z.Entries | Where-Object { $_.FullName -match '\\' }).Count + ' with backslashes'
$z.Dispose()
