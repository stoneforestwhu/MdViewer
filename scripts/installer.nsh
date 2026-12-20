!macro customWelcomePage
  ; Elevation restarts the wizard after the user has selected the install scope.
  Function skipWelcomeAfterElevation
    ${If} ${UAC_IsInnerInstance}
      Abort
    ${EndIf}
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE skipWelcomeAfterElevation
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Let the editor finish saving its tabs instead of terminating its process.
!macro customCheckAppRunning
  checkRunning:
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 == 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY checkRunning
      SetErrorLevel 2
      Quit
    ${EndIf}
!macroend

; Settings can register either the installed executable or a portable copy.
; Only remove commands still pointing to the copy being uninstalled.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    StrCpy $1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    ReadRegStr $0 HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" ""
    ${If} $0 == $1
      DeleteRegKey HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    ${EndIf}
    ReadRegStr $0 HKCU "Software\Classes\Interleaf.Markdown\shell\open\command" ""
    ${If} $0 == $1
      DeleteRegValue HKCU "Software\RegisteredApplications" "Interleaf"
      DeleteRegKey HKCU "Software\Interleaf\Capabilities"
      DeleteRegKey HKCU "Software\Classes\Interleaf.Markdown"
      DeleteRegValue HKCU "Software\Classes\.md\OpenWithProgids" "Interleaf.Markdown"
      DeleteRegValue HKCU "Software\Classes\.markdown\OpenWithProgids" "Interleaf.Markdown"
      DeleteRegValue HKCU "Software\Classes\.mdown\OpenWithProgids" "Interleaf.Markdown"
      DeleteRegValue HKCU "Software\Classes\.mkd\OpenWithProgids" "Interleaf.Markdown"
    ${EndIf}
  ${EndIf}
!macroend
