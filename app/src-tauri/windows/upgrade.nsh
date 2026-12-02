!define TFSTUDIO_SETUP_SOURCE "${__FILEDIR__}"
!define TFSTUDIO_ELECTRON "Software\f8b21802-5f9b-588f-acb9-fd29df71c7a1"
!define TFSTUDIO_ELECTRON_ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\f8b21802-5f9b-588f-acb9-fd29df71c7a1"
; Embed the managed helper at packaging time so upgrade and repair need no compiler on the user's PC.
!tempfile TFSTUDIO_LEGACY_DLL
!if /FileExists "$%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
  !system '"$%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:library /platform:anycpu /out:"${TFSTUDIO_LEGACY_DLL}" "${TFSTUDIO_SETUP_SOURCE}\legacy-files.cs"' = 0
!else
  !system 'mcs -target:library -platform:anycpu -out:"${TFSTUDIO_LEGACY_DLL}" "${TFSTUDIO_SETUP_SOURCE}/legacy-files.cs"' = 0
!endif
Var TFStudioRequestedDir
Var TFStudioLegacyDir
Var TFStudioDesktopShortcut
Var TFStudioAssociationBackup
Var TFStudioOwnAssociation
Var TFStudioSetupPhase
Var TFStudioHelperExit

; Write only installer milestones and numeric status, never user paths or helper output.
!macro TFStudioFailureLog
  System::Call 'ole32::CoCreateGuid(g .r3)i.r4'
  ${If} $4 = 0
    StrCpy $3 "$TEMP\TFStudio-setup-$3.log"
    System::Call 'kernel32::CreateFileW(w r3, i 0x40000000, i 1, p 0, i 1, i 0x80, p 0)p.r4'
    ${If} $4 != -1
      FileWrite $4 "TFStudio Windows setup$\r$\nphase=$TFStudioSetupPhase$\r$\nhelperExit=$TFStudioHelperExit$\r$\n"
      FileClose $4
    ${EndIf}
  ${EndIf}
!macroend

!macro TFStudioLanguageStrings
  LangString TFStudioUpgradeTitle ${LANG_ENGLISH} "Upgrade from TFStudio 2.1.0"
  LangString TFStudioUpgradeInfo ${LANG_ENGLISH} "Save your open designs in TFStudio 2.1.0 and close it before continuing. The new edition opens your saved designs and uses your existing data folder. Edits left unsaved in 2.1.0 stay in its session."
  LangString TFStudioSetupStopped ${LANG_ENGLISH} "Setup stopped to protect your files."
  LangString TFStudioUpgradeTitle ${LANG_RUSSIAN} "Обновление TFStudio 2.1.0"
  LangString TFStudioUpgradeInfo ${LANG_RUSSIAN} "Сохраните открытые проекты в TFStudio 2.1.0 и закройте программу. Новая версия откроет сохранённые проекты и использует прежнюю папку данных. Несохранённые изменения останутся в сеансе версии 2.1.0."
  LangString TFStudioSetupStopped ${LANG_RUSSIAN} "Установка остановлена, чтобы сохранить ваши файлы."
  LangString TFStudioUpgradeTitle ${LANG_ITALIAN} "Aggiornamento da TFStudio 2.1.0"
  LangString TFStudioUpgradeInfo ${LANG_ITALIAN} "Salva i progetti aperti in TFStudio 2.1.0 e chiudi il programma prima di continuare. La nuova versione apre i progetti salvati e usa la cartella dati esistente. Le modifiche non salvate restano nella sessione di 2.1.0."
  LangString TFStudioSetupStopped ${LANG_ITALIAN} "Installazione interrotta per proteggere i tuoi file."
  LangString TFStudioUpgradeTitle ${LANG_SIMPCHINESE} "从 TFStudio 2.1.0 升级"
  LangString TFStudioUpgradeInfo ${LANG_SIMPCHINESE} "请先在 TFStudio 2.1.0 中保存已打开的设计并退出程序。新版可以打开已保存的设计，并会继续使用原有的数据文件夹。未保存的更改仍保留在 2.1.0 的会话中。"
  LangString TFStudioSetupStopped ${LANG_SIMPCHINESE} "为保护您的文件，安装程序已停止。"
!macroend

!macro TFStudioCheckFiles ACTION
  StrCpy $TFStudioSetupPhase "verify-${ACTION}"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  !if "${ACTION}" == "Install"
    File "/oname=package.exe" "${MAINBINARYSRCPATH}"
  !else if "${ACTION}" == "Check"
    File "/oname=package.exe" "${MAINBINARYSRCPATH}"
  !endif
  File "${TFSTUDIO_SETUP_SOURCE}\legacy-install.ps1"
  File "/oname=legacy-files.dll" "${TFSTUDIO_LEGACY_DLL}"
  File "${TFSTUDIO_SETUP_SOURCE}\electron-2.1.0.sha256"
  ; Native PowerShell can identify the path of a running 64-bit TFStudio.
  StrCpy $0 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  ${If} ${FileExists} "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    StrCpy $0 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${EndIf}
  nsExec::ExecToStack '"$0" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\legacy-install.ps1" -Action ${ACTION} -Scope $MultiUser.InstallMode -InstallDir "$INSTDIR\." -Registration "$TFStudioRegistration"'
  Pop $0
  Pop $1
  StrCpy $TFStudioHelperExit $0
  ${If} $0 != 0
    DetailPrint "$1"
    MessageBox MB_OK|MB_ICONSTOP "$(TFStudioSetupStopped)$\r$\n$\r$\n$1" /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro TFStudioCheckFiles Install
  ReadINIStr $TFStudioLegacyDir "$PLUGINSDIR\legacy-folder.ini" "Legacy" "Directory"
  StrCpy $TFStudioDesktopShortcut ""
  ${If} $TFStudioLegacyDir != ""
    !insertmacro IsShortcutTarget "$DESKTOP\TFStudio.lnk" "$TFStudioLegacyDir\TFStudio.exe"
    Pop $TFStudioDesktopShortcut
  ${Else}
    ReadRegStr $0 SHCTX "${TFSTUDIO_INSTANCE_KEY}" "MainBinaryName"
    ${If} $0 != ""
      !insertmacro IsShortcutTarget "$DESKTOP\TFStudio.lnk" "$INSTDIR\$0"
      Pop $TFStudioDesktopShortcut
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro TFStudioCheckFiles Finish
  ${If} $TFStudioLegacyDir != ""
    !insertmacro IsShortcutTarget "$SMPROGRAMS\TFStudio\TFStudio.lnk" "$TFStudioLegacyDir\TFStudio.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$SMPROGRAMS\TFStudio\TFStudio.lnk"
      RMDir "$SMPROGRAMS\TFStudio"
    ${EndIf}
    !insertmacro IsShortcutTarget "$SMPROGRAMS\TFStudio.lnk" "$TFStudioLegacyDir\TFStudio.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$SMPROGRAMS\TFStudio.lnk"
    ${EndIf}
    ${If} $TFStudioDesktopShortcut = 1
      Delete "$DESKTOP\TFStudio.lnk"
    ${EndIf}
  ${EndIf}
!macroend

!macro TFStudioFinishRetirement
  ${If} $TFStudioLegacyDir != ""
    DeleteRegKey SHCTX "${TFSTUDIO_ELECTRON_ARP}"
    DeleteRegKey SHCTX "${TFSTUDIO_ELECTRON}"
    ReadRegStr $0 SHCTX "${TFSTUDIO_ELECTRON_ARP}" "UninstallString"
    ReadRegStr $1 SHCTX "${TFSTUDIO_ELECTRON}" "InstallLocation"
    ${If} "$0$1" != ""
      SetErrorLevel 2
      Abort "$(TFStudioSetupStopped)"
    ${EndIf}
    DeleteRegValue SHCTX "Software\TFStudio\Setup" "PendingElectronUpgrade"
    DeleteRegKey /ifempty SHCTX "Software\TFStudio\Setup"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro TFStudioCheckFiles Uninstall
!macroend
