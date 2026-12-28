!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customInstall
  ExecWait '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-1:(OI)(CI)(RX)" /T' $0
  ${if} $0 != 0
    MessageBox MB_ICONSTOP|MB_OK "MeetingAI could not set the Windows permissions required to launch. Please reinstall to a folder where your account can change permissions."
    Abort
  ${endif}
  # Derive the sibling link directly from the installer's actual app link.
  StrCpy $0 "$newStartMenuLink" -4
  CreateShortCut "$0 - Uninstall.lnk" "$INSTDIR\Uninstall MeetingAI.exe"
!macroend

!macro customUnInstall
  StrCpy $0 "$newStartMenuLink" -4
  Delete "$0 - Uninstall.lnk"
!macroend
