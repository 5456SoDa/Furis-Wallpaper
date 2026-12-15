; Iris uninstall cleanup.
; Removes only data Iris itself creates outside the install folder:
; - the HKCU Run value that starts lumora-daemon at sign-in
; - %LOCALAPPDATA%\iris\state (active wallpaper and autostart marker)
; - %LOCALAPPDATA%\iris\video-wallpaper (staged video/GIF cache)
; furis.db (settings/library) is NEVER deleted by uninstall.
; User wallpaper files are never touched.
;
; When an upgrade runs this uninstaller in update mode (/UPDATE), $UpdateMode
; is 1 and the cleanup is skipped, so the active wallpaper, the autostart
; entry and the staged video cache survive the upgrade. The context below
; matches the template: $UpdateMode is set in un.onInit before this hook runs.

!macro IrisUninstallCleanup
  StrCmp $UpdateMode "1" iris_cleanup_done
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon"
  StrCmp $LOCALAPPDATA "" iris_cleanup_done
  ; Skip the cleanup only when another Lumora install keeps the state alive:
  ; this runs when the new installer uninstalls an old install first.
  ; A normal uninstall own the running $INSTDIR, so it always cleans up.
  ; When Lumora does not exist yet, still keep the saved wallpaper aside
  ; in $TEMP so the new installer can put it back (see IrisBackupActive).
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Furis" "InstallLocation"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Lumora" "InstallLocation"
  ${EndIf}
  StrCmp $0 "" iris_cleanup_keep
  StrCpy $1 $0 1
  StrCmp $1 '"' 0 +2
    StrCpy $0 $0 -1 1
  StrCmp $0 "$INSTDIR" iris_cleanup_keep
  ${If} ${FileExists} "$0\furis.exe"
    Goto iris_cleanup_done
  ${EndIf}
  ${If} ${FileExists} "$0\lumora.exe"
    Goto iris_cleanup_done
  ${EndIf}
  iris_cleanup_keep:
  ${If} ${FileExists} "$LOCALAPPDATA\iris\state\active-wallpaper.json"
    CopyFiles /SILENT "$LOCALAPPDATA\iris\state\active-wallpaper.json" "$TEMP\lumora-active-wallpaper-backup.json"
  ${EndIf}
  ; Put back the Windows desktop picture saved before the first apply.
  ; FileRead takes the handle first, then the output variable.
  StrCpy $0 ""
  IfFileExists "$LOCALAPPDATA\iris\state\original-wallpaper.txt" 0 iris_no_restore
  ClearErrors
  FileOpen $1 "$LOCALAPPDATA\iris\state\original-wallpaper.txt" r
  IfErrors iris_no_restore
  FileRead $1 $0
  FileClose $1
  StrCmp $0 "" iris_no_restore
  ; Never set a picture that is not on disk: that clears the desktop.
  ${IfNot} ${FileExists} "$0"
    DetailPrint "The saved wallpaper is gone, keeping the current picture."
    Goto iris_no_restore
  ${EndIf}
  DetailPrint "Restoring your previous desktop wallpaper: $0"
  System::Call "user32::SystemParametersInfoW(i 20, i 0, t r0, i 3) i .r"
  iris_no_restore:
  RMDir /r "$LOCALAPPDATA\iris\state"
  RMDir /r "$LOCALAPPDATA\iris\video-wallpaper"
  iris_cleanup_done:
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro IrisStopDaemon
  !insertmacro IrisUninstallCleanup
!macroend

; Stop a running furis-daemon (and the legacy lumora-daemon and iris-daemon) before files are replaced.
; An old daemon keeps its deleted exe locked and keeps answering the IPC
; pipe, so the new manager thinks the engine is up and never starts the
; new one. taskkill needs no admin for a daemon this user started; when
; it was started elevated the kill fails here and the manager-side
; check in supervisor.rs respawns beside itself instead.
; Runs on every install, including an upgrade over the old version.
!macro IrisStopDaemon
  nsExec::ExecToLog 'taskkill.exe /F /IM lumora-daemon.exe'
  nsExec::ExecToLog 'taskkill.exe /F /IM furis-daemon.exe'
  Pop $0
  nsExec::ExecToLog 'taskkill.exe /F /IM iris-daemon.exe'
  Pop $0
  Sleep 500
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro IrisStopDaemon
!macroend

; Backup the saved wallpaper before the install section runs.
; The reinstall page may run the OLD uninstaller first (it deletes
; %LOCALAPPDATA%\iris\state when it is not an /UPDATE run). Copying
; active-wallpaper.json aside already in .onInit keeps it safe no
; matter what the old uninstaller does. The copy lives in $TEMP under
; a fixed name; POSTINSTALL restores it and removes the copy.
!macro IrisBackupActive
  StrCmp $LOCALAPPDATA "" lumora_backup_done
  StrCpy $0 "$TEMP\lumora-active-wallpaper-backup.json"
  ${If} ${FileExists} "$LOCALAPPDATA\iris\state\active-wallpaper.json"
    CopyFiles /SILENT "$LOCALAPPDATA\iris\state\active-wallpaper.json" $0
  ${EndIf}
  lumora_backup_done:
!macroend

; called from .onInit and PageLeaveReinstall in installer-template.nsi
!macro LUMORA_PRE_REINSTALL_BACKUP
  !insertmacro IrisBackupActive
!macroend

; Put the saved wallpaper back when this install removed it (first
; move from Iris to Lumora) or when it is missing for any other
; reason. Never overwrites an existing file, so a plain Lumora
; upgrade, which keeps its state, is untouched.
; Also removes any backup copy in $TEMP.
!macro IrisRestoreActive
  Delete "$TEMP\lumora-active-wallpaper-moved.json"
  ${If} ${FileExists} "$TEMP\lumora-active-wallpaper-backup.json"
    ${If} ${FileExists} "$LOCALAPPDATA\iris\state\active-wallpaper.json"
      Delete "$TEMP\lumora-active-wallpaper-backup.json"
    ${Else}
      CreateDirectory "$LOCALAPPDATA\iris\state"
      CopyFiles /SILENT "$TEMP\lumora-active-wallpaper-backup.json" "$LOCALAPPDATA\iris\state\active-wallpaper.json"
      ${If} ${FileExists} "$LOCALAPPDATA\iris\state\active-wallpaper.json"
        DetailPrint "Restored the saved wallpaper kept during install."
      ${EndIf}
      Delete "$TEMP\lumora-active-wallpaper-backup.json"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$TEMP\lumora-active-wallpaper-moved.json"
    Delete "$TEMP\lumora-active-wallpaper-moved.json"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro IrisStopDaemon
  !insertmacro IrisFixAutostart
  !insertmacro IrisRestoreActive
  ; The renamed daemon replaces iris-daemon.exe; remove the old file so
  ; it cannot be started by a stale shortcut or Run value again.
  Delete "$INSTDIR\iris-daemon.exe"
!macroend

; Point sign-in start at the daemon in this install folder when the user
; had it on under either name (legacy IrisDaemon or LumoraDaemon). The
; manager also repairs this on launch; this keeps sign-in working even
; before the manager is opened after an install or upgrade.
!macro IrisFixAutostart
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  StrCmp $0 "" lumora_fix_new
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon" '"$INSTDIR\furis-daemon.exe"'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  Goto lumora_fix_done
  lumora_fix_new:
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon"
  StrCmp $0 "" lumora_fix_done
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon" '"$INSTDIR\furis-daemon.exe"'
  lumora_fix_done:
!macroend


!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro IrisStopDaemon
!macroend
