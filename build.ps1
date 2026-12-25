# Builds the Windows app into .\Preflight. Run: powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot; $out = Join-Path $root 'Preflight'; $app = Join-Path $root 'app'
New-Item -ItemType Directory -Force $out, "$out\engine", "$out\models" | Out-Null

# Icon: a route line between two airports
Add-Type -AssemblyName System.Drawing
$pngs = foreach ($n in 16, 32, 48, 256) {
  $b = New-Object Drawing.Bitmap $n, $n; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $g.ScaleTransform($n / 32, $n / 32)
  $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(27, 28, 30))), 0, 0, 32, 32)
  $pen = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(255, 90, 217)), 3
  $g.DrawBezier($pen, 7, 24, 10, 8, 18, 6, 25, 9)
  foreach ($p in @(7, 24), @(25, 9)) { $g.FillEllipse([Drawing.Brushes]::White, $p[0] - 4, $p[1] - 4, 8, 8) }
  $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); , @($n, $m.ToArray())
}
$i = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $i
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$pngs.Count); $at = 6 + 16 * $pngs.Count
foreach ($p in $pngs) { $w.Write([byte]($p[0] % 256)); $w.Write([byte]($p[0] % 256)); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$p[1].Length); $w.Write([uint32]$at); $at += $p[1].Length }
foreach ($p in $pngs) { $w.Write([byte[]]$p[1]) }
[IO.File]::WriteAllBytes("$app\Preflight.ico", $i.ToArray())

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$cscArgs = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', "/out:$out\Preflight.exe", "/win32icon:$app\Preflight.ico", "/win32manifest:$app\app.manifest",
  "/r:$app\webview2\Microsoft.Web.WebView2.Core.dll", "/r:$app\webview2\Microsoft.Web.WebView2.WinForms.dll", '/r:System.Net.Http.dll', '/r:System.Web.Extensions.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll')
$cscArgs += 'index.html', 'data.js', 'routes.js', 'brain.js', 'llm.js' | ForEach-Object { "/resource:$root\$_,$_" }
& $csc @cscArgs "$app\Preflight.cs"
if ($LASTEXITCODE) { throw 'The compiler reported errors.' }

Copy-Item "$app\webview2\*" $out -Force
Copy-Item "$app\LICENSES.txt", "$app\licences" $out -Recurse -Force
Get-ChildItem "$root\engine" | Where-Object { $_.Name -in 'llama-server.exe', 'llama-server-impl.dll', 'llama-common.dll', 'llama.dll', 'mtmd.dll', 'libomp.dll', 'ggml.dll', 'ggml-base.dll', 'LICENSE-LLVM-OpenMP' -or $_.Name -like 'ggml-cpu-*.dll' } | Copy-Item -Destination "$out\engine" -Force
$gguf = 'Qwen3.5-2B-Q4_K_M.gguf'
if (-not (Test-Path "$out\models\$gguf")) { try { New-Item -ItemType HardLink -Path "$out\models\$gguf" -Target "$root\models\$gguf" | Out-Null } catch { Copy-Item "$root\models\$gguf" "$out\models" } }
'Built {0}: {1:N0} MB' -f "$out\Preflight.exe", ((Get-ChildItem $out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
