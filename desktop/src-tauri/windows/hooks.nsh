; BootyBay installer hooks (Tauri NSIS).
;
; The tunnel engine is the official, signed OpenVPN Community MSI, installed
; silently with only: core + Interactive Service + TAP-Windows6/Wintun drivers
; (no OpenVPN GUI). The Interactive Service runs as SYSTEM so BootyBay never
; needs admin after this one install prompt.
; Profiles live in <OpenVPN config_dir>\BootyBay, made writable for local Users
; (S-1-5-32-545, locale-independent) because the service only accepts configs
; under config_dir from non-admin callers.

!macro NSIS_HOOK_POSTINSTALL
  SetRegView 64
  DetailPrint "Installing the tunnel engine (OpenVPN service + drivers)..."
  ReadRegStr $0 HKLM "SOFTWARE\OpenVPN" "exe_path"
  ${If} $0 == ""
    nsExec::ExecToLog 'msiexec.exe /i "$INSTDIR\vendor\engine\openvpn.msi" /qn /norestart ADDLOCAL=OpenVPN,OpenVPN.Service,Drivers,Drivers.TAPWindows6,Drivers.Wintun'
    Pop $1
    DetailPrint "OpenVPN engine installer finished (code $1)."
  ${Else}
    DetailPrint "OpenVPN already installed at $0 - reusing it."
  ${EndIf}
  ReadRegStr $2 HKLM "SOFTWARE\OpenVPN" "config_dir"
  ${If} $2 == ""
    ReadRegStr $2 HKLM "SOFTWARE\OpenVPN" ""
    StrCpy $2 "$2\config"
  ${EndIf}
  CreateDirectory "$2\BootyBay"
  nsExec::ExecToLog 'icacls "$2\BootyBay" /grant *S-1-5-32-545:(OI)(CI)M'
  Pop $1
  ; BootyBay's own adapters (pinned with dev-node), so OpenVPN never grabs
  ; another app's Wintun adapter (Tailscale, WireGuard...).
  DetailPrint "Creating BootyBay's tunnel adapters..."
  ReadRegStr $3 HKLM "SOFTWARE\OpenVPN" ""
  nsExec::ExecToLog `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "if (-not (Get-NetAdapter -Name 'BootyBay' -ErrorAction SilentlyContinue)) { & '$3\bin\tapctl.exe' create --hwid wintun --name 'BootyBay' }"`
  Pop $1
  nsExec::ExecToLog `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "if (-not (Get-NetAdapter -Name 'BootyBay TAP' -ErrorAction SilentlyContinue)) { & '$3\bin\tapctl.exe' create --hwid 'root\tap0901' --name 'BootyBay TAP' }"`
  Pop $1
  nsExec::ExecToLog 'sc config OpenVPNServiceInteractive start= auto'
  Pop $1
  nsExec::ExecToLog 'sc start OpenVPNServiceInteractive'
  Pop $1
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Leave OpenVPN installed (other apps may use it); just remove our profiles.
  SetRegView 64
  ReadRegStr $2 HKLM "SOFTWARE\OpenVPN" "config_dir"
  ${If} $2 != ""
    RMDir /r "$2\BootyBay"
  ${EndIf}
!macroend
