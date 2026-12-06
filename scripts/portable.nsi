Unicode true
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
Name "纸间 Interleaf"
OutFile "${ARTIFACT}"
Icon "${ICON}"
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "纸间 Interleaf"
VIAddVersionKey "FileDescription" "Interleaf Markdown 编辑器"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Interleaf"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

Var cacheRoot
Var runtime
Var staging
Var slot
Var originalCwd
Var args

; Only atomically published directories have a completion marker.
Function ready
  IfFileExists "$runtime\.complete" 0 missing
  IfFileExists "$runtime\纸间.exe" 0 missing
  IfFileExists "$runtime\resources\app.asar" 0 missing
  IfFileExists "$runtime\resources.pak" 0 missing
  Push 1
  Return
  missing:
  Push 0
FunctionEnd

Section
  System::Call 'kernel32::GetCurrentDirectory(i ${NSIS_MAX_STRLEN}, t .r0)'
  StrCpy $originalCwd $0
  ${GetParameters} $args
  StrCpy $cacheRoot "$LOCALAPPDATA\Interleaf\Runtime"
  ReadEnvStr $0 "MDREADER_PROFILE"
  ${If} $0 != ""
    StrCpy $cacheRoot "$0\Runtime"
  ${EndIf}
  CreateDirectory "$cacheRoot"
  StrCpy $slot 0
  findSlot:
    StrCpy $runtime "$cacheRoot\${BUILD_ID}-$slot"
    Call ready
    Pop $0
    StrCmp $0 1 launch
    ; If a cached copy was damaged, rebuild beside it. It may still be running.
    IfFileExists "$runtime\." 0 extract
    IntOp $slot $slot + 1
    Goto findSlot

  extract:
    ClearErrors
    GetTempFileName $staging "$cacheRoot"
    IfErrors failed
    Delete "$staging"
    SetOutPath "$staging"
    IfErrors failed
    File /r "${APP_DIR}\*.*"
    IfErrors cleanupFailed
    FileOpen $0 "$staging\.complete" w
    IfErrors cleanupFailed
    FileClose $0
    SetOutPath "$cacheRoot"
    ClearErrors
    Rename "$staging" "$runtime"
    IfErrors 0 launch
    ; Another launch may have published the same build first.
    Call ready
    Pop $0
    StrCmp $0 1 0 cleanupFailed
    RMDir /r "$staging"

  launch:
    SetOutPath "$originalCwd"
    System::Call 'kernel32::SetEnvironmentVariable(t "PORTABLE_EXECUTABLE_FILE", t "$EXEPATH")'
    ClearErrors
    ExecWait '"$runtime\纸间.exe" $args' $0
    IfErrors failed
    SetErrorLevel $0
    Quit

  cleanupFailed:
    SetOutPath "$cacheRoot"
    RMDir /r "$staging"
  failed:
    MessageBox MB_OK|MB_ICONSTOP "无法启动纸间。请检查磁盘空间和运行缓存目录的读写权限：$cacheRoot"
    SetErrorLevel 1
SectionEnd
