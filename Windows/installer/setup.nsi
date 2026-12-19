; Parameters come from scripts/windows-installer.ps1. Only PAYLOAD is packaged.
Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
CRCCheck force
!include MUI2.nsh
!include x64.nsh
!include Win\COM.nsh
!include FileFunc.nsh

!define APP "${PRODUCT}.exe"
!define ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT}"
!define MARKER "$INSTDIR\setup.ini"
!define LINK "${PRODUCT}.lnk"
!define MUI_ICON "..\..\assets\icon.ico"
!define MUI_UNICON "..\..\assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_UNFINISHPAGE_NOAUTOCLOSE

; Test builds use fixed synthetic shell directories. Release builds do not
; accept command-line or environment overrides for these destinations.
!ifdef TEST_ROOT
  !define PROGRAMS "${TEST_ROOT}\Programs"
  !define DATA "${TEST_ROOT}\Roaming\${PRODUCT}"
  !define MENU "${TEST_ROOT}\StartMenu\${PRODUCT}"
  !define DESK "${TEST_ROOT}\Desktop"
  SilentInstall silent
  SilentUnInstall silent
!else
  !define PROGRAMS "$LOCALAPPDATA\Programs"
  !define DATA "$APPDATA\${PRODUCT}"
  !define MENU "$SMPROGRAMS\${PRODUCT}"
  !define DESK "$DESKTOP"
!endif
!define DEST "${PROGRAMS}\${PRODUCT}"

!ifdef BETA
  !define DISPLAY_VERSION "${VERSION} Beta"
!else
  !define DISPLAY_VERSION "${VERSION}"
!endif
Name "${PRODUCT} ${DISPLAY_VERSION}"
OutFile "${OUTPUT}"
InstallDir "${DEST}"
BrandingText "${PRODUCT} ${DISPLAY_VERSION}   ·   x64"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "FileDescription" "${PRODUCT} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${DISPLAY_VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright © Quinternion contributors"

!define MUI_WELCOMEPAGE_TEXT "$(Intro)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(RemoveInfo)"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

LangString Intro ${LANG_ENGLISH} "Install ${PRODUCT} ${DISPLAY_VERSION} for your Windows account.$\r$\n$\r$\nClose ${PRODUCT} before updating. Your library, backups, settings, Agent data and image cache stay in$\r$\n${DATA}"
LangString Intro ${LANG_SIMPCHINESE} "为当前 Windows 用户安装 ${PRODUCT} ${DISPLAY_VERSION}。$\r$\n$\r$\n更新前请先退出 ${PRODUCT}。书库、备份、设置、Agent 数据和图片缓存将保留在以下目录。$\r$\n${DATA}"
LangString Core ${LANG_ENGLISH} "Application and Start menu shortcut"
LangString Core ${LANG_SIMPCHINESE} "应用程序和开始菜单快捷方式"
LangString CoreInfo ${LANG_ENGLISH} "Install in ${DEST} and prepare your data folders."
LangString CoreInfo ${LANG_SIMPCHINESE} "安装到 ${DEST} 并创建用户数据目录。"
LangString DesktopLink ${LANG_ENGLISH} "Desktop shortcut"
LangString DesktopLink ${LANG_SIMPCHINESE} "桌面快捷方式"
LangString DesktopInfo ${LANG_ENGLISH} "Add a shortcut for this account. Existing shortcuts are preserved."
LangString DesktopInfo ${LANG_SIMPCHINESE} "在当前用户的桌面添加快捷方式。已有的同名快捷方式会保留。"
LangString RemoveInfo ${LANG_ENGLISH} "Remove ${PRODUCT} and its shortcuts? Your library, backups, settings, Agent data and image cache will be kept."
LangString RemoveInfo ${LANG_SIMPCHINESE} "卸载 ${PRODUCT} 和它创建的快捷方式？书库、备份、设置、Agent 数据和图片缓存均会保留。"
LangString WrongArch ${LANG_ENGLISH} "This package requires 64-bit Windows."
LangString WrongArch ${LANG_SIMPCHINESE} "此安装包需要 64 位 Windows。"
LangString Conflict ${LANG_ENGLISH} "Setup cannot verify the files in ${DEST}. Move any unrelated files before installing."
LangString Conflict ${LANG_SIMPCHINESE} "无法确认 ${DEST} 中同名文件的来源，请先移走无关的同名文件再安装。"
LangString Failed ${LANG_ENGLISH} "Close ${PRODUCT}, check folder permissions and free disk space, then try again."
LangString Failed ${LANG_SIMPCHINESE} "请退出 ${PRODUCT}，检查目录权限和可用磁盘空间后重试。"

Var StagedApp
Var StagedUninstaller

!macro StopWithError message
  MessageBox MB_OK|MB_ICONSTOP "$(${message})" /SD IDOK
  SetErrorLevel 2
  Abort
!macroend

!macro InitUser
  SetShellVarContext current
  SetRegView 64
  !ifdef TEST_ROOT
    ReadEnvStr $0 NOVEL_TEST_DATA
    ${If} $0 != "${TEST_ROOT}"
      SetErrorLevel 3
      Abort
    ${EndIf}
  !endif
!macroend

; Do not change an existing same-name shortcut, even during an upgrade.
!macro AddLink folder key
  ${IfNot} ${FileExists} "${folder}\${LINK}"
    ClearErrors
    CreateShortcut "${folder}\${LINK}" "$INSTDIR\${APP}"
    IfErrors failed
    WriteINIStr "${MARKER}" "Links" "${key}" "1"
  ${EndIf}
!macroend

; Check both the installation record and the current link destination.
; A shortcut that the user has replaced belongs to them.
!macro RemoveLink folder key
  ReadINIStr $3 "${MARKER}" "Links" "${key}"
  ${If} $3 == "1"
  ${AndIf} ${FileExists} "${folder}\${LINK}"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '("${folder}\${LINK}",0).r2'
        ${If} $2 == 0
          ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},0,4).r2'
          ${If} $2 == 0
          ${AndIf} $3 == "$INSTDIR\${APP}"
            Delete "${folder}\${LINK}"
          ${EndIf}
        ${EndIf}
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
  ${EndIf}
!macroend

Section "$(Core)" Main
  SectionIn RO
  ClearErrors
  CreateDirectory "${DATA}\work\backups"
  CreateDirectory "${DATA}\settings"
  CreateDirectory "${DATA}\agent-data"
  CreateDirectory "${DATA}\cache\images"
  CreateDirectory "${MENU}"
  SetOutPath "$INSTDIR"
  IfErrors failed

  ; Stage on the destination volume. A locked application or a failed
  ; extraction must not truncate the currently installed executable.
  GetTempFileName $StagedApp "$INSTDIR"
  IfErrors failed
  GetTempFileName $StagedUninstaller "$INSTDIR"
  IfErrors failed
  File "/oname=$StagedApp" "${PAYLOAD}"
  WriteUninstaller "$StagedUninstaller"
  IfErrors failed
  WriteINIStr "${MARKER}" "Package" "Owner" "Quinternion-user-v1"
  IfErrors failed
  System::Call 'kernel32::MoveFileExW(w "$StagedApp", w "$INSTDIR\${APP}", i 9) i.r0'
  StrCmp $0 0 failed
  System::Call 'kernel32::MoveFileExW(w "$StagedUninstaller", w "$INSTDIR\Uninstall.exe", i 9) i.r0'
  StrCmp $0 0 failed
  !insertmacro AddLink "${MENU}" "Start"
  !ifndef TEST_ROOT
    ClearErrors
    WriteRegStr HKCU "${ARP}" "DisplayName" "${PRODUCT}"
    WriteRegStr HKCU "${ARP}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${ARP}" "Publisher" "Quinternion contributors"
    WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ARP}" "DisplayIcon" '"$INSTDIR\${APP}",0'
    WriteRegStr HKCU "${ARP}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${ARP}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${ARP}" "NoModify" 1
    WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
    WriteRegDWORD HKCU "${ARP}" "EstimatedSize" ${SIZE_KB}
    IfErrors failed
  !endif
  Goto complete
  failed:
    Delete "$StagedApp"
    Delete "$StagedUninstaller"
    !insertmacro StopWithError Failed
  complete:
SectionEnd

Section /o "$(DesktopLink)" Desktop
  !insertmacro AddLink "${DESK}" "Desktop"
  Goto complete
  failed:
    !insertmacro StopWithError Failed
  complete:
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Main} "$(CoreInfo)"
  !insertmacro MUI_DESCRIPTION_TEXT ${Desktop} "$(DesktopInfo)"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function .onInit
  !insertmacro InitUser
  ${IfNot} ${RunningX64}
    !insertmacro StopWithError WrongArch
  ${EndIf}
  StrCpy $INSTDIR "${DEST}"
  ReadINIStr $0 "${MARKER}" "Package" "Owner"
  ${If} $0 != "Quinternion-user-v1"
    ${If} ${FileExists} "$INSTDIR\${APP}"
    ${OrIf} ${FileExists} "$INSTDIR\Uninstall.exe"
    ${OrIf} ${FileExists} "${MARKER}"
      !insertmacro StopWithError Conflict
    ${EndIf}
  ${EndIf}
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/DESKTOP" $1
  ${IfNot} ${Errors}
    !insertmacro SelectSection ${Desktop}
  ${EndIf}
  ${If} ${FileExists} "${DESK}\${LINK}"
    SectionSetText ${Desktop} ""
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro InitUser
  ReadINIStr $0 "${MARKER}" "Package" "Owner"
  ${If} $INSTDIR != "${DEST}"
  ${OrIf} $0 != "Quinternion-user-v1"
    !insertmacro StopWithError Conflict
  ${EndIf}
FunctionEnd

Section "Uninstall"
  ClearErrors
  Delete "$INSTDIR\${APP}"
  ${If} ${Errors}
    !insertmacro StopWithError Failed
  ${EndIf}
  !insertmacro RemoveLink "${MENU}" "Start"
  !insertmacro RemoveLink "${DESK}" "Desktop"
  !ifndef TEST_ROOT
    ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      DeleteRegKey HKCU "${ARP}"
    ${EndIf}
  !endif
  Delete "${MARKER}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "${MENU}"
  RMDir "$INSTDIR"
SectionEnd
