# Packs .\Preflight into one setup file. Run build.ps1 first, then:
# powershell -ExecutionPolicy Bypass -File build-setup.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot; $app = "$root\app"; $src = "$root\Preflight"; $out = "$root\Preflight-Setup-2.0.0.exe"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('pfsetup-' + [guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $tmp | Out-Null
try {
  & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ "/out:$tmp\stub.exe" "/win32icon:$app\Preflight.ico" "/win32manifest:$app\setup.manifest" /r:System.IO.Compression.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "$app\Setup.cs"
  if ($LASTEXITCODE) { throw 'The compiler reported errors.' }
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $z = [IO.Compression.ZipFile]::Open("$tmp\files.zip", 'Create')
  try {
    foreach ($f in Get-ChildItem $src -Recurse -File) {
      $how = if ($f.Extension -eq '.gguf') { 'NoCompression' } else { 'Optimal' }
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $f.FullName, $f.FullName.Substring($src.Length + 1).Replace('\', '/'), $how)
    }
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, "$tmp\stub.exe", 'Uninstall.exe')
  } finally { $z.Dispose() }
  $hash = (Get-FileHash "$tmp\files.zip" -Algorithm SHA256).Hash
  $bytes = [byte[]](0..31 | ForEach-Object { [Convert]::ToByte($hash.Substring($_ * 2, 2), 16) })
  $o = [IO.File]::Create($out)
  try {
    foreach ($p in "$tmp\stub.exe", "$tmp\files.zip") { $i = [IO.File]::OpenRead($p); $i.CopyTo($o, 1MB); $i.Dispose() }
    $o.Write([BitConverter]::GetBytes([long](Get-Item "$tmp\files.zip").Length), 0, 8); $o.Write($bytes, 0, 32); $o.Write([Text.Encoding]::ASCII.GetBytes('PFSETUP1'), 0, 8)
  } finally { $o.Dispose() }
  'Built {0}: {1:N0} MB' -f $out, ((Get-Item $out).Length / 1MB)
} finally { Remove-Item $tmp -Recurse -Force }
