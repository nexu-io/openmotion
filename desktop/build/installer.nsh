; Check the raw directory choice before builder appends the product name.
!macro customPageAfterChangeDir
  Page custom CheckSelection
  Function CheckSelection
    Call CheckLegacyPath
    Abort
  FunctionEnd
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Function CheckLegacyPath
      InitPluginsDir
      File /oname=$PLUGINSDIR\check-install.ps1 "${BUILD_RESOURCES_DIR}\check-install.ps1"
      System::Call 'kernel32::SetEnvironmentVariableW(w "OM_INSTALL_DIR", w "$INSTDIR") i.r0'
      StrCmp $0 0 unsafe
      nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\check-install.ps1"'
      Pop $0
      StrCmp $0 0 safe
      unsafe:
        MessageBox MB_ICONSTOP|MB_OK "Cannot verify a separate installation folder. Choose a folder outside the existing Open Design installation and its parents." /SD IDOK
        SetErrorLevel 42
        Quit
      safe:
    FunctionEnd

    ; Always runs before builder's install section, including silent updates.
    Section "-Protect Open Design"
      Call CheckLegacyPath
    SectionEnd
  !endif
!macroend
