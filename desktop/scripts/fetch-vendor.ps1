#requires -Version 5
<#
  Stages the OpenVPN engine + Wintun driver into desktop/vendor/openvpn/, which
  the Tauri installer bundles as resources (see tauri.conf.json). The binaries
  are git-ignored; BootyBay is GPLv3 and offers source per NOTICE.md. No admin
  needed to run this (it only downloads + extracts). Re-run to refresh.
#>
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

# Pinned upstream versions (bump deliberately).
$OPENVPN_MSI = "https://swupdate.openvpn.org/community/releases/OpenVPN-2.6.23-I002-amd64.msi"
$WINTUN_ZIP  = "https://www.wintun.net/builds/wintun-0.14.1.zip"

$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$vendor = Join-Path (Split-Path -Parent $here) "src-tauri\vendor\openvpn"   # desktop/src-tauri/vendor/openvpn
$tmp    = Join-Path $env:TEMP ("bootybay-vendor-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $vendor, $tmp | Out-Null
Write-Host "Staging into $vendor"

# --- Wintun driver (DLL that self-installs the signed driver on first use) ---
$wz = Join-Path $tmp "wintun.zip"
Write-Host "Downloading Wintun 0.14.1 ..."
Invoke-WebRequest -Uri $WINTUN_ZIP -OutFile $wz
Expand-Archive -Path $wz -DestinationPath (Join-Path $tmp "wintun") -Force
$wdll = Get-ChildItem (Join-Path $tmp "wintun") -Recurse -Filter wintun.dll |
    Where-Object { $_.FullName -match '\\amd64\\' } | Select-Object -First 1
if (-not $wdll) { throw "wintun.dll (amd64) not found in the Wintun zip" }
Copy-Item $wdll.FullName (Join-Path $vendor "wintun.dll") -Force
Write-Host "  wintun.dll staged"

# --- OpenVPN engine (admin-extract the MSI; no elevation needed) ---
$msi = Join-Path $tmp "openvpn.msi"
Write-Host "Downloading OpenVPN 2.6.23 MSI ..."
Invoke-WebRequest -Uri $OPENVPN_MSI -OutFile $msi
$extract = Join-Path $tmp "ovpn"
New-Item -ItemType Directory -Force -Path $extract | Out-Null
Write-Host "Extracting MSI ..."
$p = Start-Process msiexec.exe -ArgumentList @("/a", "`"$msi`"", "/qb-!", "TARGETDIR=`"$extract`"") -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "msiexec admin-install failed (exit $($p.ExitCode))" }
$ovexe = Get-ChildItem $extract -Recurse -Filter openvpn.exe | Select-Object -First 1
if (-not $ovexe) { throw "openvpn.exe not found in the extracted MSI" }
$bin = Split-Path -Parent $ovexe.FullName
Copy-Item $ovexe.FullName (Join-Path $vendor "openvpn.exe") -Force
Get-ChildItem $bin -Filter *.dll | Copy-Item -Destination $vendor -Force
Write-Host "  openvpn.exe + runtime DLLs staged"

Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "`nStaged files in $vendor :"
Get-ChildItem $vendor | Sort-Object Length -Descending |
    ForEach-Object { "{0,12:N0}  {1}" -f $_.Length, $_.Name }
Write-Host "`nopenvpn.exe version:"
& (Join-Path $vendor "openvpn.exe") --version 2>&1 | Select-Object -First 1
