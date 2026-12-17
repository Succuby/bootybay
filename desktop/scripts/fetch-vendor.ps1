#requires -Version 5
<#
  Stages the official OpenVPN Community MSI into src-tauri/vendor/engine/, which
  the Tauri installer bundles as a resource (see tauri.conf.json).

  Why the whole MSI instead of a bare openvpn.exe: since OpenVPN 2.5 the Wintun
  adapter needs SYSTEM rights (even "Run as administrator" is not enough), so a
  working tunnel needs OpenVPN's Interactive Service (openvpnserv.exe, runs as
  SYSTEM) plus a pre-created adapter. The BootyBay installer runs this MSI once,
  silently, with only: OpenVPN core + Interactive Service + TAP/Wintun drivers
  (no OpenVPN GUI). After that BootyBay itself never needs admin again.

  The binaries are git-ignored; OpenVPN is GPLv2 and shipped unmodified; see NOTICE.md.
  No admin needed to run this script (download only). Re-run to refresh.
#>
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

# Pinned upstream version (bump deliberately).
$OPENVPN_MSI = "https://swupdate.openvpn.org/community/releases/OpenVPN-2.6.23-I002-amd64.msi"

$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$vendor = Join-Path (Split-Path -Parent $here) "src-tauri\vendor\engine"
New-Item -ItemType Directory -Force -Path $vendor | Out-Null

$msi = Join-Path $vendor "openvpn.msi"
Write-Host "Downloading OpenVPN 2.6.23 MSI -> $msi"
Invoke-WebRequest -Uri $OPENVPN_MSI -OutFile $msi

$sig = Get-AuthenticodeSignature $msi
Write-Host ("Signature: {0} ({1})" -f $sig.Status, $sig.SignerCertificate.Subject)
if ($sig.Status -ne "Valid") { throw "OpenVPN MSI signature is not valid: $($sig.Status)" }

# The old A1 layout bundled a bare openvpn.exe; it cannot open Wintun without
# SYSTEM rights, so it is no longer shipped.
$old = Join-Path (Split-Path -Parent $here) "src-tauri\vendor\openvpn"
if (Test-Path $old) { Remove-Item $old -Recurse -Force; Write-Host "Removed old vendor\openvpn" }

Get-ChildItem $vendor | ForEach-Object { "{0,12:N0}  {1}" -f $_.Length, $_.Name }
