Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RuneHall"
!define VERSION "0.2.0"
Name "RuneHall"
Caption "Установка RuneHall"
OutFile "..\dist\RuneHallSetup.exe"
InstallDir "$LOCALAPPDATA\Programs\RuneHall"
InstallDirRegKey HKCU "${APPKEY}" "InstallLocation"
BrandingText "RuneHall   /   Windows x64"
SetCompressor /FINAL zlib
ShowInstDetails nevershow
VIProductVersion "0.2.0.0"
VIAddVersionKey "ProductName" "RuneHall"
VIAddVersionKey "FileDescription" "Программа установки RuneHall"
VIAddVersionKey "CompanyName" "Malfrom"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Malfrom"
!define MUI_ICON "RuneHall.ico"
!define MUI_UNICON "RuneHall.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Установка RuneHall"
!define MUI_WELCOMEPAGE_TEXT "Мастер установит платформу, лаунчер и пример карты для вашей учётной записи Windows.$\r$\n$\r$\nДля запуска используйте ярлык RuneHall. Лаунчер будет проверять обновления на GitHub и загружать новые версии автоматически.$\r$\n$\r$\nПеред установкой закройте запущенные копии RuneHall."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\RuneHallLauncher.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить RuneHall"
!define MUI_FINISHPAGE_TEXT "RuneHall установлена. Для собственной карты выберите в главном меню «Загрузить карту». Пример «Ледяной перевал» находится в папке Maps."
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
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
FunctionEnd

Section "Платформа и лаунчер" Core
  SectionIn RO
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} $0 != $INSTDIR
    MessageBox MB_ICONSTOP "Для смены папки сначала удалите старую установку RuneHall через параметры Windows." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
  ${If} $0 == ""
    IfFileExists "$INSTDIR\RuneHallLauncher.exe" conflict
    IfFileExists "$INSTDIR\Uninstall.exe" conflict
    IfFileExists "$INSTDIR\Game\*.*" conflict
    IfFileExists "$INSTDIR\Update\*.*" conflict safe
    conflict:
      MessageBox MB_ICONSTOP "Выберите новую пустую папку для RuneHall." /SD IDOK
      SetErrorLevel 3
      Abort
  ${EndIf}
  safe:
  SetOutPath "$INSTDIR\Game"
  File "..\dist\RuneHall.exe"
  SetOutPath "$INSTDIR"
  File "..\dist\RuneHallLauncher.exe"
  SetOutPath "$INSTDIR\Maps"
  SetOverwrite off
  File "..\Maps\Ледяной перевал.runehall"
  File /oname=Карты.txt "..\Maps\README.md"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  ClearErrors
  ExecWait '"$INSTDIR\RuneHallLauncher.exe" --offline-check' $1
  ${If} ${Errors}
  ${OrIf} $1 != 0
    MessageBox MB_ICONSTOP "Не удалось проверить файлы платформы. Закройте RuneHall и повторите установку." /SD IDOK
    SetErrorLevel 4
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "RuneHall"
  WriteRegStr HKCU "${APPKEY}" "Publisher" "Malfrom"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\RuneHallLauncher.exe"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${APPKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "${APPKEY}" "URLInfoAbout" "https://github.com/Malfrom/RuneHall"
  WriteRegDWORD HKCU "${APPKEY}" "EstimatedSize" 77500
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
SectionEnd

Section "Ярлык на рабочем столе" Desktop
  CreateShortcut "$DESKTOP\RuneHall.lnk" "$INSTDIR\RuneHallLauncher.exe"
  WriteRegDWORD HKCU "${APPKEY}" "DesktopLink" 1
SectionEnd
Section "Ярлык в меню «Пуск»" StartMenu
  CreateShortcut "$SMPROGRAMS\RuneHall.lnk" "$INSTDIR\RuneHallLauncher.exe"
  WriteRegDWORD HKCU "${APPKEY}" "StartLink" 1
SectionEnd
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Core} "Игра, проверка обновлений, образец карты и инструкция по её созданию."
  !insertmacro MUI_DESCRIPTION_TEXT ${Desktop} "Открывать RuneHall с рабочего стола."
  !insertmacro MUI_DESCRIPTION_TEXT ${StartMenu} "Находить RuneHall через меню «Пуск»."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  ${If} $0 != $INSTDIR
    MessageBox MB_ICONSTOP "Не удалось подтвердить папку установки RuneHall." /SD IDOK
    Abort
  ${EndIf}
  ClearErrors
  Delete "$INSTDIR\Game\RuneHall.exe"
  Delete "$INSTDIR\Update\RuneHall.exe"
  Delete "$INSTDIR\RuneHallLauncher.exe"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Закройте RuneHall и повторите удаление." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  ReadRegDWORD $0 HKCU "${APPKEY}" "DesktopLink"
  ${If} $0 = 1
    Delete "$DESKTOP\RuneHall.lnk"
  ${EndIf}
  ReadRegDWORD $0 HKCU "${APPKEY}" "StartLink"
  ${If} $0 = 1
    Delete "$SMPROGRAMS\RuneHall.lnk"
  ${EndIf}
  Delete "$INSTDIR\Update\sha256.txt"
  Delete "$INSTDIR\Update\sha256.txt.part"
  Delete "$INSTDIR\Update\RuneHall.part"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${APPKEY}"
  RMDir "$INSTDIR\Update"
  RMDir "$INSTDIR\Game"
  RMDir "$INSTDIR"
SectionEnd
