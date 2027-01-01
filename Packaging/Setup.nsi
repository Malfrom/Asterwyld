Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Asterwyld"
!define OLDKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RuneHall"
Var ExistingDir
Var ExistingKey
Var LegacyDir
!define VERSION "0.4.12"
Name "Asterwyld"
Caption "Установка Asterwyld"
OutFile "..\dist\AsterwyldSetup.exe"
InstallDir "$LOCALAPPDATA\Programs\Asterwyld"
InstallDirRegKey HKCU "${APPKEY}" "InstallLocation"
BrandingText "Asterwyld   /   Windows x64"
SetCompressor /FINAL zlib
ShowInstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Asterwyld"
VIAddVersionKey "FileDescription" "Программа установки Asterwyld"
VIAddVersionKey "CompanyName" "Malfrom"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Malfrom"
!define MUI_ICON "Asterwyld.ico"
!define MUI_UNICON "Asterwyld.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Установка Asterwyld"
!define MUI_WELCOMEPAGE_TEXT "Мастер установит платформу, лаунчер и пример карты для вашей учётной записи Windows. Лаунчер автоматически проверяет обновления на GitHub.$\r$\n$\r$\nЕсли у вас установлена RuneHall, мастер обновит её в прежней папке. Ваши карты сохранятся.$\r$\n$\r$\nПеред установкой закройте Asterwyld и RuneHall."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AsterwyldLauncher.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить Asterwyld"
!define MUI_FINISHPAGE_TEXT "Asterwyld установлена. Для собственной карты выберите в главном меню «+ Добавить». Пример «Ледяной перевал» находится в папке Maps."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Function .onInit
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Нужна 64-разрядная версия Windows 10 или новее." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full" "Release"
  ${If} $0 < 528040
    MessageBox MB_ICONSTOP "Для лаунчера требуется .NET Framework 4.8. Установите обновления Windows." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  StrCpy $ExistingKey "${APPKEY}"
  ReadRegStr $ExistingDir HKCU "$ExistingKey" "InstallLocation"
  ReadRegStr $LegacyDir HKCU "${OLDKEY}" "InstallLocation"
  ${If} $LegacyDir != ""
    ReadRegStr $0 HKCU "${OLDKEY}" "UninstallString"
    ${If} $0 != '"$LegacyDir\Uninstall.exe"'
      StrCpy $LegacyDir ""
    ${ElseIf} $ExistingDir == ""
      StrCpy $ExistingDir $LegacyDir
      StrCpy $ExistingKey "${OLDKEY}"
    ${ElseIf} $ExistingDir != $LegacyDir
      StrCpy $LegacyDir ""
    ${EndIf}
  ${EndIf}
  ${If} $ExistingDir != ""
    StrCpy $INSTDIR $ExistingDir
    Call RestoreShortcutOptions
  ${EndIf}
FunctionEnd

Section "Платформа и лаунчер" Core
  SectionIn RO
  ${If} $ExistingDir != ""
  ${AndIf} $ExistingDir != $INSTDIR
    MessageBox MB_ICONSTOP "Для обновления выберите прежнюю папку установки $ExistingDir." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
  ${If} $ExistingDir == ""
    IfFileExists "$INSTDIR\RuneHallLauncher.exe" conflict
    IfFileExists "$INSTDIR\AsterwyldLauncher.exe" conflict
    IfFileExists "$INSTDIR\Uninstall.exe" conflict
    IfFileExists "$INSTDIR\Game\*.*" conflict
    IfFileExists "$INSTDIR\Update\*.*" conflict safe
    conflict:
      MessageBox MB_ICONSTOP "Выберите новую пустую папку для Asterwyld." /SD IDOK
      SetErrorLevel 3
      Abort
  ${EndIf}
  safe:
  SetOutPath "$INSTDIR\Game"
  File "..\dist\Asterwyld.exe"
  SetOutPath "$INSTDIR"
  File "..\dist\AsterwyldLauncher.exe"
  File "..\Client\NAudio-LICENSE.txt"
  !ifdef WITH_EOS
    File "..\dist\EOS-ThirdPartyNotices.txt"
  !endif
  SetOutPath "$INSTDIR\Maps"
  SetOverwrite off
  File "/oname=Ледяной перевал.asterwyld" "..\Maps\IcePass\1.0.0\level.asterwyld"
  File /oname=Карты-Asterwyld.txt "..\Maps\README.md"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  ClearErrors
  ExecWait '"$INSTDIR\AsterwyldLauncher.exe" --offline-check' $1
  ${If} ${Errors}
  ${OrIf} $1 != 0
    MessageBox MB_ICONSTOP "Не удалось проверить файлы платформы. Закройте Asterwyld и повторите установку." /SD IDOK
    SetErrorLevel 4
    Abort
  ${EndIf}
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Asterwyld"
  WriteRegStr HKCU "${APPKEY}" "Publisher" "Malfrom"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\AsterwyldLauncher.exe"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${APPKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "${APPKEY}" "URLInfoAbout" "https://github.com/Malfrom/Asterwyld"
  WriteRegDWORD HKCU "${APPKEY}" "EstimatedSize" 116000
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Не удалось зарегистрировать Asterwyld. Повторите установку." /SD IDOK
    SetErrorLevel 5
    Abort
  ${EndIf}
SectionEnd

Section "Ярлык на рабочем столе" Desktop
  CreateShortcut "$DESKTOP\Asterwyld.lnk" "$INSTDIR\AsterwyldLauncher.exe"
  WriteRegDWORD HKCU "${APPKEY}" "DesktopLink" 1
SectionEnd
Section "Ярлык в меню «Пуск»" StartMenu
  CreateShortcut "$SMPROGRAMS\Asterwyld.lnk" "$INSTDIR\AsterwyldLauncher.exe"
  WriteRegDWORD HKCU "${APPKEY}" "StartLink" 1
SectionEnd
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Core} "Игра, проверка обновлений, образец карты и инструкция по её созданию."
  !insertmacro MUI_DESCRIPTION_TEXT ${Desktop} "Открывать Asterwyld с рабочего стола."
  !insertmacro MUI_DESCRIPTION_TEXT ${StartMenu} "Находить Asterwyld через меню «Пуск»."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function RestoreShortcutOptions
  ReadRegDWORD $0 HKCU "$ExistingKey" "DesktopLink"
  ${If} $0 != 1
    !insertmacro UnselectSection ${Desktop}
  ${EndIf}
  ReadRegDWORD $0 HKCU "$ExistingKey" "StartLink"
  ${If} $0 != 1
    !insertmacro UnselectSection ${StartMenu}
  ${EndIf}
FunctionEnd

; Retire only the previous installer's files after the new installation succeeds.
Section -Migrate
  ${If} $LegacyDir != ""
    ClearErrors
    Delete "$INSTDIR\RuneHallLauncher.exe"
    Delete "$INSTDIR\Game\RuneHall.exe"
    Delete "$INSTDIR\Update\RuneHall.exe"
    Delete "$INSTDIR\Update\RuneHall.part"
    ${If} ${Errors}
      MessageBox MB_ICONSTOP "Закройте RuneHall и повторите установку для завершения обновления." /SD IDOK
      SetErrorLevel 6
      Abort
    ${EndIf}
    ReadRegDWORD $0 HKCU "${OLDKEY}" "DesktopLink"
    ${If} $0 = 1
      Delete "$DESKTOP\RuneHall.lnk"
    ${EndIf}
    ReadRegDWORD $0 HKCU "${OLDKEY}" "StartLink"
    ${If} $0 = 1
      Delete "$SMPROGRAMS\RuneHall.lnk"
    ${EndIf}
    DeleteRegKey HKCU "${OLDKEY}"
  ${EndIf}
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != $INSTDIR
    MessageBox MB_ICONSTOP "Не удалось подтвердить папку установки Asterwyld." /SD IDOK
    Abort
  ${EndIf}
  ClearErrors
  Delete "$INSTDIR\Game\Asterwyld.exe"
  Delete "$INSTDIR\Update\Asterwyld.exe"
  Delete "$INSTDIR\AsterwyldLauncher.exe"
  Delete "$INSTDIR\EOS-ThirdPartyNotices.txt"
  Delete "$INSTDIR\NAudio-LICENSE.txt"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Закройте Asterwyld и повторите удаление." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  ReadRegDWORD $0 HKCU "${APPKEY}" "DesktopLink"
  ${If} $0 = 1
    Delete "$DESKTOP\Asterwyld.lnk"
  ${EndIf}
  ReadRegDWORD $0 HKCU "${APPKEY}" "StartLink"
  ${If} $0 = 1
    Delete "$SMPROGRAMS\Asterwyld.lnk"
  ${EndIf}
  Delete "$INSTDIR\Update\sha256.txt"
  Delete "$INSTDIR\Update\sha256.txt.part"
  Delete "$INSTDIR\Update\Asterwyld.part"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${APPKEY}"
  RMDir "$INSTDIR\Update"
  RMDir "$INSTDIR\Game"
  RMDir "$INSTDIR"
SectionEnd
