; Validate the raw directory choice before builder appends the product name.
!macro customPageAfterChangeDir
  Page custom CheckSelection
  Function CheckSelection
    Call CheckLegacyPath
    StrCmp $0 0 continueSelection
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

    ; Abort the install thread before uninstallOldVersion. Quit is only
    ; appropriate on the UI thread and can crash during a silent install.
    Section "-Protect Open Design"
      Call CheckLegacyPath
      StrCmp $0 0 safe
      MessageBox MB_ICONSTOP|MB_OK "Cannot verify a separate installation folder. Setup will stop." /SD IDOK
      SetErrorLevel $0
      Abort
      safe:
    SectionEnd
  !endif
!macroend
