; Validate the raw directory choice before builder appends the product name.
!macro customPageAfterChangeDir
  !include nsDialogs.nsh
  Page custom CheckSelection RejectUnsafeSelection
  Function CheckSelection
    Call CheckLegacyPath
    StrCmp $0 0 checkFinalSelection unsafeSelection
    checkFinalSelection:
      ; Builder normally invokes this from the next page's pre-handler.
      Call instFilesPre
      Call CheckLegacyPath
      StrCmp $0 0 continueSelection
    unsafeSelection:
      StrCpy $2 "Setup cannot verify this folder. Go back and choose an accessible empty folder."
      StrCmp $0 42 0 +2
        StrCpy $2 "This folder overlaps an installation. Go back and choose a separate folder or the exact existing OpenDesign folder for an upgrade."
      StrCmp $0 44 0 +2
        StrCpy $2 "This folder contains other files. Go back and choose an empty folder or your existing OpenDesign installation."
      nsDialogs::Create 1018
      Pop $0
      StrCmp $0 error 0 +2
        Quit
      ${NSD_CreateLabel} 0 8u 100% 60u "$2"
      Pop $0
      GetDlgItem $0 $HWNDPARENT 1
      EnableWindow $0 0
      nsDialogs::Show
      Return
    continueSelection:
      Abort
  FunctionEnd
  Function RejectUnsafeSelection
    Abort
  FunctionEnd
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Function CheckLegacyPath
      InitPluginsDir
      File /oname=$PLUGINSDIR\check-install.ps1 "${BUILD_RESOURCES_DIR}\check-install.ps1"
      ; Pass the untrusted directory as data, never as command text.
      ClearErrors
      FileOpen $1 "$PLUGINSDIR\candidate.txt" w
      IfErrors failed
      FileWriteUTF16LE $1 "$INSTDIR"
      FileClose $1
      IfErrors failed
      ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\check-install.ps1"' $0
      IfErrors failed
      StrCmp $0 0 +4
      StrCmp $0 42 +3
      StrCmp $0 44 +2
      StrCpy $0 43
      Return
      failed:
        StrCpy $0 43
    FunctionEnd

  !endif
!macroend

; Reject silent overrides on the main thread before the installer starts.
!macro customInit
  IfSilent 0 doneCheckingPath
  Call CheckLegacyPath
  StrCmp $0 0 doneCheckingPath
  SetErrorLevel $0
  Quit
  doneCheckingPath:
!macroend

; NSIS consumes a trailing /D= argument before .onInit. Validate that raw
; destination before initMultiUser selects a registered or default location.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    IfSilent 0 doneCheckingOverride
    StrCmp $INSTDIR "" doneCheckingOverride
    Call CheckLegacyPath
    StrCmp $0 0 doneCheckingOverride
    SetErrorLevel $0
    Quit
    doneCheckingOverride:
  !endif
!macroend

!macro customUnInstall
  ; Leave the working directory so Windows can remove the empty install root.
  SetOutPath "$TEMP"
  ${IfNot} ${isUpdated}
    ReadRegStr $0 HKCU "Software\Classes\openmotion\shell\open\command" ""
    StrCpy $1 '"$INSTDIR\OpenDesign.exe"'
    StrLen $2 $1
    StrCpy $0 $0 $2
    StrCmp $0 $1 0 +2
      DeleteRegKey HKCU "Software\Classes\openmotion"
    !ifdef APP_INSTALLER_STORE_FILE
      SetShellVarContext current
      ${GetParent} "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" $0
      Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
      Delete "$0\blockmap"
      Delete "$0\pending\update-info.json"
      Delete "$0\pending\OpenDesign-Setup-*-win-x64.exe"
      Delete "$0\pending\*.blockmap"
      RMDir "$0\pending"
      RMDir "$0"
      ${If} $installMode == "all"
        SetShellVarContext all
      ${EndIf}
    !endif
  ${EndIf}
!macroend
