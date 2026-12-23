; Validate the raw directory choice before builder appends the product name.
!macro customPageAfterChangeDir
  Page custom CheckSelection
  Function CheckSelection
    Call CheckLegacyPath
    StrCmp $0 0 checkFinalSelection unsafeSelection
    checkFinalSelection:
      ; Builder normally invokes this from the next page's pre-handler.
      Call instFilesPre
      Call CheckLegacyPath
      StrCmp $0 0 continueSelection
    unsafeSelection:
    MessageBox MB_ICONSTOP|MB_OK "Choose a folder outside the existing Open Design installation and its parents. Setup could not verify a separate installation."
    SetErrorLevel $0
    Quit
    continueSelection:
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
    StrCmp $INSTDIR "" doneCheckingOverride
    Call CheckLegacyPath
    StrCmp $0 0 doneCheckingOverride
    MessageBox MB_ICONSTOP|MB_OK "Cannot verify a separate installation folder. Setup will stop." /SD IDOK
    SetErrorLevel $0
    Quit
    doneCheckingOverride:
  !endif
!macroend
