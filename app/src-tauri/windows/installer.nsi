; Adapted from the Tauri CLI 2.12.6 NSIS template, MIT OR Apache-2.0.
; https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.6/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi
Unicode true
ManifestDPIAware true
; Add in `dpiAwareness` `PerMonitorV2` to manifest for Windows 10 1607+ (note this should not affect lower versions since they should be able to ignore this and pick up `dpiAware` `true` set by `ManifestDPIAware true`)
; Currently undocumented on NSIS's website but is in the Docs folder of source tree, see
; https://github.com/kichik/nsis/blob/5fc0b87b819a9eec006df4967d08e522ddd651c9/Docs/src/attributes.but#L286-L300
; https://github.com/tauri-apps/tauri/pull/10106
ManifestDPIAwareness PerMonitorV2

!if "{{compression}}" == "none"
  SetCompress off
!else
  ; Set the compression algorithm. We default to LZMA.
  SetCompressor /SOLID "{{compression}}"
!endif

; Keep above !include to stay ahead of any plugin command
; see https://github.com/tauri-apps/tauri/pull/15422#discussion_r3289239624
{{#if signed_plugins_path}}
!addplugindir "{{signed_plugins_path}}"
{{/if}}

!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
!include WordFunc.nsh
!include "utils.nsh"
!include "FileAssociation.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "Win\RestartManager.nsh"
!include "StrFunc.nsh"
${StrCase}
${StrRep}

{{#if installer_hooks}}
!include "{{installer_hooks}}"
{{/if}}

!define WEBVIEW2APPGUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

!define MANUFACTURER "{{manufacturer}}"
!define PRODUCTNAME "{{product_name}}"
!define VERSION "{{version}}"
!define VERSIONWITHBUILD "{{version_with_build}}"
!define HOMEPAGE "{{homepage}}"
!define INSTALLMODE "{{install_mode}}"
!define LICENSE "{{license}}"
!define INSTALLERICON "{{installer_icon}}"
!define SIDEBARIMAGE "{{sidebar_image}}"
!define HEADERIMAGE "{{header_image}}"
!define UNINSTALLERICON "{{uninstaller_icon}}"
!define UNINSTALLERHEADERIMAGE "{{uninstaller_header_image}}"
!define MAINBINARYNAME "{{main_binary_name}}"
!define MAINBINARYSRCPATH "{{main_binary_path}}"
!define BUNDLEID "{{bundle_id}}"
!define COPYRIGHT "{{copyright}}"
!define OUTFILE "{{out_file}}"
!define ARCH "{{arch}}"
!define ADDITIONALPLUGINSPATH "{{additional_plugins_path}}"
!define ALLOWDOWNGRADES "{{allow_downgrades}}"
!define DISPLAYLANGUAGESELECTOR "{{display_language_selector}}"
!define INSTALLWEBVIEW2MODE "{{install_webview2_mode}}"
!define WEBVIEW2INSTALLERARGS "{{webview2_installer_args}}"
!define WEBVIEW2BOOTSTRAPPERPATH "{{webview2_bootstrapper_path}}"
!define WEBVIEW2INSTALLERPATH "{{webview2_installer_path}}"
!define MINIMUMWEBVIEW2VERSION "{{minimum_webview2_version}}"
!define TFSTUDIO_ARP_ROOT "Software\Microsoft\Windows\CurrentVersion\Uninstall"
!define UNINSTKEY "${TFSTUDIO_ARP_ROOT}\${PRODUCTNAME}"
!define TFSTUDIO_INSTANCE_KEY "${TFSTUDIO_ARP_ROOT}\$TFStudioRegistration"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"
!define UNINSTALLERSIGNCOMMAND "{{uninstaller_sign_cmd}}"
!define ESTIMATEDSIZE "{{estimated_size}}"
!define STARTMENUFOLDER "{{start_menu_folder}}"

Var PassiveMode
Var UpdateMode
Var NoShortcutMode
Var TFStudioRegistration
Var TFStudioFindDir
Var TFStudioFoundKey
Var TFStudioFoundDir
Var OldMainBinaryName

Name "${PRODUCTNAME}"
BrandingText "${COPYRIGHT}"
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" "${COPYRIGHT}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

# additional plugins
!addplugindir "${ADDITIONALPLUGINSPATH}"

; Uninstaller signing command
!if "${UNINSTALLERSIGNCOMMAND}" != ""
  !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
!endif

; Handle install mode, `perUser`, `perMachine` or `both`
!if "${INSTALLMODE}" == "perMachine"
  RequestExecutionLevel admin
!endif

!if "${INSTALLMODE}" == "currentUser"
  RequestExecutionLevel user
!endif

!if "${INSTALLMODE}" == "both"
  !define MULTIUSER_MUI
  !define MULTIUSER_INSTALLMODE_DEFAULT_CURRENTUSER
  !define MULTIUSER_INSTALLMODE_INSTDIR "${PRODUCTNAME}"
  !define MULTIUSER_INSTALLMODE_COMMANDLINE
  !if "${ARCH}" == "x64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !else if "${ARCH}" == "arm64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !endif
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_KEY "${UNINSTKEY}"
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_VALUENAME "CurrentUser"
  !define MULTIUSER_INSTALLMODEPAGE_SHOWUSERNAME
  !define MULTIUSER_INSTALLMODE_FUNCTION RestorePreviousInstallLocation
  !define MULTIUSER_EXECUTIONLEVEL Highest
  !include MultiUser.nsh
!endif

; Installer icon
!if "${INSTALLERICON}" != ""
  !define MUI_ICON "${INSTALLERICON}"
!endif

!include "${TFSTUDIO_SETUP_SOURCE}\splash-layout.nsh"

; The welcome and finish pages display this bitmap across their full width.
!if "${SIDEBARIMAGE}" != ""
  !define MUI_WELCOMEFINISHPAGE_BITMAP "${SIDEBARIMAGE}"
!endif

; Enable header images for installer and uninstaller pages when either image is configured.
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
  !define MUI_HEADERIMAGE_RIGHT
!else if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
!endif

; Installer header image
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_BITMAP "${HEADERIMAGE}"
!endif

; Uninstaller header image
!if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_UNBITMAP "${UNINSTALLERHEADERIMAGE}"
!endif

; Uninstaller icon
!if "${UNINSTALLERICON}" != ""
  !define MUI_UNICON "${UNINSTALLERICON}"
!endif

; Define registry key to store installer language
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${MANUPRODUCTKEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "Installer Language"

; Installer pages, must be ordered as they appear
; 1. Welcome Page
!define MUI_WELCOMEPAGE_TITLE "$(TFStudioWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(TFStudioWelcomeText)"
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW TFStudioWelcome
!insertmacro MUI_PAGE_WELCOME

Function TFStudioWelcome
  !insertmacro TFStudioWelcomeLayout
FunctionEnd

; 2. License Page (if defined)
!if "${LICENSE}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MUI_PAGE_LICENSE "${LICENSE}"
!endif

; 3. Install mode (if it is set to `both`)
!if "${INSTALLMODE}" == "both"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MULTIUSER_PAGE_INSTALLMODE
!endif

; 4. Choose the folder before deciding whether this is an in-place upgrade.
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!insertmacro MUI_PAGE_DIRECTORY

Page custom TFStudioUpgradePage
Function TFStudioUpgradePage
  Call TFStudioLegacyLocation
  GetFullPathName $0 "$INSTDIR"
  ${If} $0 != $TFStudioFoundDir
  ${OrIf} $TFStudioFoundDir == ""
  ${OrIf} $PassiveMode = 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(TFStudioUpgradeTitle)" "$INSTDIR"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 65u "$(TFStudioUpgradeInfo)"
  Pop $0
  nsDialogs::Show
FunctionEnd

; 6. Start menu shortcut page
Var AppStartMenuFolder
!if "${STARTMENUFOLDER}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !define MUI_STARTMENUPAGE_DEFAULTFOLDER "${STARTMENUFOLDER}"
!else
  !define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!endif
!insertmacro MUI_PAGE_STARTMENU Application $AppStartMenuFolder

; 7. Installation page
!insertmacro MUI_PAGE_INSTFILES

; 8. Finish page
;
; Don't auto jump to finish page after installation page,
; because the installation page has useful info that can be used debug any issues with the installer.
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_FINISHPAGE_TITLE "$(TFStudioFinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(TFStudioInstalledIn)"
; Use show readme button in the finish page as a button create a desktop shortcut
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(createDesktop)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateOrUpdateDesktopShortcut
; Show run app after installation.
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION RunMainBinary
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW TFStudioFinishOptions
!insertmacro MUI_PAGE_FINISH

Function TFStudioFinishOptions
  !insertmacro TFStudioFinishLayout
  ${If} $TFStudioDesktopShortcut == "0"
    ${NSD_Uncheck} $mui.Finishpage.ShowReadme
  ${EndIf}
  ${If} $TFStudioRegistration != "${PRODUCTNAME}"
    ShowWindow $mui.Finishpage.ShowReadme ${SW_HIDE}
  ${EndIf}
FunctionEnd

Function RunMainBinary
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

; Uninstaller Pages
; 1. Confirm uninstall page
!define MUI_PAGE_CUSTOMFUNCTION_PRE un.SkipIfPassive
!insertmacro MUI_UNPAGE_CONFIRM

; 2. Uninstalling Page
!insertmacro MUI_UNPAGE_INSTFILES

; Languages
{{#each languages}}
!insertmacro MUI_LANGUAGE "{{this}}"
{{/each}}
!insertmacro MUI_RESERVEFILE_LANGDLL
{{#each language_files}}
  !include "{{this}}"
{{/each}}

!insertmacro TFStudioLanguageStrings
!insertmacro TFStudioSplashLanguages

Function .onInit
  StrCpy $TFStudioSetupPhase "initialize"
  StrCpy $TFStudioHelperExit "not-run"
  ${If} $INSTDIR != "${PLACEHOLDER_INSTALL_DIR}"
    StrCpy $TFStudioRequestedDir $INSTDIR
  ${EndIf}
  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/NS" $NoShortcutMode
  ${IfNot} ${Errors}
    StrCpy $NoShortcutMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  !if "${DISPLAYLANGUAGESELECTOR}" == "true"
    !insertmacro MUI_LANGDLL_DISPLAY
  !endif

  !insertmacro SetContext

  ${If} $INSTDIR == "${PLACEHOLDER_INSTALL_DIR}"
    ; Set default install location
    !if "${INSTALLMODE}" == "perMachine"
      ${If} ${RunningX64}
        !if "${ARCH}" == "x64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
        !else if "${ARCH}" == "arm64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}"
        !else
          StrCpy $INSTDIR "$PROGRAMFILES\${PRODUCTNAME}"
        !endif
      ${Else}
        StrCpy $INSTDIR "$PROGRAMFILES\${PRODUCTNAME}"
      ${EndIf}
    !else if "${INSTALLMODE}" == "currentUser"
      StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"
    !endif

    Call RestorePreviousInstallLocation
  ${EndIf}


  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_INIT
    ; The legacy installer used a separate GUID for each installation scope.
    ${GetOptions} $CMDLINE "/CurrentUser" $0
    ${If} ${Errors}
      ${GetOptions} $CMDLINE "/AllUsers" $0
      ${If} ${Errors}
        StrCpy $TFStudioFindDir ""
        Call TFStudioFindUser
        ReadRegStr $1 HKCU "${TFSTUDIO_ELECTRON_ARP}" "UninstallString"
        ${If} "$TFStudioFoundKey$1" == ""
          Call TFStudioFindMachine
          ReadRegStr $1 HKLM "${TFSTUDIO_ELECTRON_ARP}" "UninstallString"
          ${If} "$TFStudioFoundKey$1" != ""
            Call MultiUser.InstallMode.AllUsers
            ${If} $MultiUser.InstallMode != "AllUsers"
              MessageBox MB_OK|MB_ICONSTOP "$(MULTIUSER_TEXT_INSTALLMODE_ALLUSERS)" /SD IDOK
              SetErrorLevel 2
              Abort
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !endif

FunctionEnd

Section WebView2
  StrCpy $TFStudioSetupPhase "webview2"
  ; Check if Webview2 is already installed and skip this section
  ${If} ${RunningX64}
    ReadRegStr $4 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${Else}
    ReadRegStr $4 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${EndIf}
  ${If} $4 == ""
    ReadRegStr $4 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${EndIf}

  ${If} $4 == ""
    ; Webview2 installation
    ;
    ; Skip if updating
    ${If} $UpdateMode <> 1
      InitPluginsDir
      !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
        DetailPrint "$(webview2Downloading)"
        NSISdl::download "https://go.microsoft.com/fwlink/p/?LinkId=2124703" "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Pop $0
        ${If} $0 == "success"
          DetailPrint "$(webview2DownloadSuccess)"
        ${Else}
          DetailPrint "$(webview2DownloadError)"
          Abort "$(webview2AbortError)"
        ${EndIf}
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Goto install_webview2
      !endif

      !if "${INSTALLWEBVIEW2MODE}" == "embedBootstrapper"
        File "/oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" "${WEBVIEW2BOOTSTRAPPERPATH}"
        DetailPrint "$(installingWebview2)"
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Goto install_webview2
      !endif

      !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
        File "/oname=$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe" "${WEBVIEW2INSTALLERPATH}"
        DetailPrint "$(installingWebview2)"
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe"
        Goto install_webview2
      !endif

      Goto webview2_done

      install_webview2:
        DetailPrint "$(installingWebview2)"
        ; $6 holds the path to the webview2 installer
        ExecWait '"$6" ${WEBVIEW2INSTALLERARGS} /install' $1
        ${If} $1 = 0
          DetailPrint "$(webview2InstallSuccess)"
        ${Else}
          DetailPrint "$(webview2InstallError)"
          Abort "$(webview2AbortError)"
        ${EndIf}
      webview2_done:
    ${EndIf}
  ${Else}
    !if "${MINIMUMWEBVIEW2VERSION}" != ""
      ${VersionCompare} "${MINIMUMWEBVIEW2VERSION}" "$4" $R0
      ${If} $R0 = 1
        update_webview:
          DetailPrint "$(installingWebview2)"
          ${If} ${RunningX64}
            ReadRegStr $R1 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate" "path"
          ${Else}
            ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\EdgeUpdate" "path"
          ${EndIf}
          ${If} $R1 == ""
            ReadRegStr $R1 HKCU "SOFTWARE\Microsoft\EdgeUpdate" "path"
          ${EndIf}
          ${If} $R1 != ""
            ; Chromium updater docs: https://source.chromium.org/chromium/chromium/src/+/main:docs/updater/user_manual.md
            ; Modified from "HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Microsoft EdgeWebView\ModifyPath"
            ExecWait `"$R1" /install appguid=${WEBVIEW2APPGUID}&needsadmin=true` $1
            ${If} $1 = 0
              DetailPrint "$(webview2InstallSuccess)"
            ${Else}
              MessageBox MB_ICONEXCLAMATION|MB_ABORTRETRYIGNORE "$(webview2InstallError)" IDIGNORE ignore IDRETRY update_webview
              Quit
              ignore:
            ${EndIf}
          ${EndIf}
      ${EndIf}
    !endif
  ${EndIf}
SectionEnd

Section Install
  Call TFStudioSelectRegistration
  !ifmacrodef NSIS_HOOK_PREINSTALL
    !insertmacro NSIS_HOOK_PREINSTALL
  !endif
  SetOutPath $INSTDIR

  StrCpy $TFStudioSetupPhase "install-files"
  ; Copy resources
  {{#each resources_dirs}}
    CreateDirectory "$INSTDIR\\{{this}}"
  {{/each}}
  {{#each resources}}
    File /a "/oname={{this.[1]}}" "{{no-escape @key}}"
  {{/each}}

  ; Copy external binaries
  {{#each binaries}}
    File /a "/oname={{this}}" "{{no-escape @key}}"
  {{/each}}

  ${If} $TFStudioRegistration == "${PRODUCTNAME}"
    ; Register deep links
    {{#each deep_link_protocols as |protocol| ~}}
      WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "URL Protocol" ""
      WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "" "URL:${BUNDLEID} protocol"
      WriteRegStr SHCTX "Software\Classes\\{{protocol}}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
      WriteRegStr SHCTX "Software\Classes\\{{protocol}}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    {{/each}}
  ${EndIf}

  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; Save $INSTDIR in registry for future installations
  ${If} $TFStudioRegistration == "${PRODUCTNAME}"
    WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR
  ${EndIf}

  !if "${INSTALLMODE}" == "both"
    ; Save install mode to be selected by default for the next installation such as updating
    ; or when uninstalling
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" $MultiUser.InstallMode 1
  !endif

  ; The registered binary name is also used to update existing shortcuts.
  ReadRegStr $OldMainBinaryName SHCTX "${TFSTUDIO_INSTANCE_KEY}" "MainBinaryName"

  ; Save current MAINBINARYNAME for future updates
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

  ; Registry information for add/remove programs
  StrCpy $TFStudioSetupPhase "register-application"
  ${If} $TFStudioRegistration == "${PRODUCTNAME}"
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "DisplayName" "${PRODUCTNAME}"
  ${Else}
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "DisplayName" "${PRODUCTNAME} ($INSTDIR)"
  ${EndIf}
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "Publisher" "${MANUFACTURER}"
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "InstallLocation" "$\"$INSTDIR$\""
  WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  WriteRegDWORD SHCTX "${TFSTUDIO_INSTANCE_KEY}" "NoModify" "1"
  WriteRegDWORD SHCTX "${TFSTUDIO_INSTANCE_KEY}" "NoRepair" "1"

  ${GetSize} "$INSTDIR" "/M=uninstall.exe /S=0K /G=0" $0 $1 $2
  IntOp $0 $0 + ${ESTIMATEDSIZE}
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${TFSTUDIO_INSTANCE_KEY}" "EstimatedSize" "$0"

  !if "${HOMEPAGE}" != ""
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "URLInfoAbout" "${HOMEPAGE}"
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "URLUpdateInfo" "${HOMEPAGE}"
    WriteRegStr SHCTX "${TFSTUDIO_INSTANCE_KEY}" "HelpLink" "${HOMEPAGE}"
  !endif

  !ifmacrodef NSIS_HOOK_POSTINSTALL
    !insertmacro NSIS_HOOK_POSTINSTALL
  !endif
  SetOutPath $INSTDIR

  ${If} $TFStudioRegistration == "${PRODUCTNAME}"
    ; Create file associations
    StrCpy $TFStudioSetupPhase "file-associations"
    {{#each file_associations as |association| ~}}
      {{#each association.ext as |ext| ~}}
         ReadRegStr $TFStudioOwnAssociation SHCTX "Software\Classes\.{{ext}}" ""
         ReadRegStr $TFStudioAssociationBackup SHCTX "Software\Classes\.{{ext}}" "{{or association.name ext}}_backup"
         !insertmacro APP_ASSOCIATE "{{ext}}" "{{or association.name ext}}" "{{association-description association.description ext}}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0" "Open with ${PRODUCTNAME}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
         ${If} $TFStudioOwnAssociation == "{{or association.name ext}}"
           WriteRegStr SHCTX "Software\Classes\.{{ext}}" "{{or association.name ext}}_backup" "$TFStudioAssociationBackup"
         ${ElseIf} $TFStudioOwnAssociation != ""
           WriteRegStr SHCTX "Software\Classes\.{{ext}}" "" "$TFStudioOwnAssociation"
         ${EndIf}
      {{/each}}
    {{/each}}

    ; Create start menu shortcut
    StrCpy $TFStudioSetupPhase "shortcuts"
    !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
      Call CreateOrUpdateStartMenuShortcut
    !insertmacro MUI_STARTMENU_WRITE_END

    ; Create desktop shortcut for silent and passive installers
    ; because finish page will be skipped
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      ${If} $TFStudioDesktopShortcut != "0"
        Call CreateOrUpdateDesktopShortcut
      ${EndIf}
    ${EndIf}
  ${EndIf}
  StrCpy $TFStudioSetupPhase "finish-upgrade"
  !insertmacro TFStudioFinishRetirement

  ; Auto close this page for passive mode
  ${If} $PassiveMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function .onInstSuccess
  ; Check for `/R` flag only in silent and passive installers because
  ; GUI installer has a toggle for the user to (re)start the app
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetOptions} $CMDLINE "/R" $R0
    ${IfNot} ${Errors}
      ${GetOptions} $CMDLINE "/ARGS" $R0
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$R0"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInstFailed
  !insertmacro TFStudioFailureLog
FunctionEnd

Function un.onInit
  StrCpy $TFStudioSetupPhase "uninstall-initialize"
  StrCpy $TFStudioHelperExit "not-run"
  StrCpy $TFStudioRequestedDir $INSTDIR
  !insertmacro SetContext

  GetFullPathName $TFStudioFindDir "$TFStudioRequestedDir"
  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_UNINIT
    Call un.TFStudioFindUser
    ${If} $TFStudioFoundKey != ""
      Call un.MultiUser.InstallMode.CurrentUser
    ${Else}
      Call un.TFStudioFindMachine
      ${If} $TFStudioFoundKey != ""
        Call un.MultiUser.InstallMode.AllUsers
        ${If} $MultiUser.InstallMode != "AllUsers"
          SetErrorLevel 2
          Abort "$(TFStudioSetupStopped)"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !else
    Call un.TFStudioFindSelected
  !endif
  StrCpy $INSTDIR $TFStudioRequestedDir
  StrCpy $TFStudioRegistration $TFStudioFoundKey
  ${If} $TFStudioRegistration == ""
    SetErrorLevel 2
    Abort "$(TFStudioSetupStopped)"
  ${EndIf}

  !insertmacro MUI_UNGETLANGUAGE

  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}
FunctionEnd

Section Uninstall

  !ifmacrodef NSIS_HOOK_PREUNINSTALL
    !insertmacro NSIS_HOOK_PREUNINSTALL
  !endif

  ; Delete resources
  {{#each resources}}
    Delete "$INSTDIR\\{{this.[1]}}"
  {{/each}}

  ; Delete external binaries
  {{#each binaries}}
    Delete "$INSTDIR\\{{this}}"
  {{/each}}

  ; Delete app associations
  {{#each file_associations as |association| ~}}
    {{#each association.ext as |ext| ~}}
      ReadRegStr $7 SHCTX "Software\Classes\\{{or association.name ext}}\shell\open\command" ""
      ${If} $7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
        ReadRegStr $7 SHCTX "Software\Classes\.{{ext}}" ""
        ${If} $7 == "{{or association.name ext}}"
          ReadRegStr $7 SHCTX "Software\Classes\.{{ext}}" "{{or association.name ext}}_backup"
          ${If} $7 == ""
          ${OrIf} $7 == "{{or association.name ext}}"
            DeleteRegValue SHCTX "Software\Classes\.{{ext}}" ""
          ${Else}
            WriteRegStr SHCTX "Software\Classes\.{{ext}}" "" "$7"
          ${EndIf}
        ${EndIf}
        DeleteRegValue SHCTX "Software\Classes\.{{ext}}" "{{or association.name ext}}_backup"
        DeleteRegKey SHCTX "Software\Classes\\{{or association.name ext}}"
      ${EndIf}
    {{/each}}
  {{/each}}

  ; Delete deep links
  {{#each deep_link_protocols as |protocol| ~}}
    ReadRegStr $R7 SHCTX "Software\Classes\\{{protocol}}\shell\open\command" ""
    ${If} $R7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
      DeleteRegKey SHCTX "Software\Classes\\{{protocol}}"
    ${EndIf}
  {{/each}}


  {{#each resources_ancestors}}
  RMDir /REBOOTOK "$INSTDIR\\{{this}}"
  {{/each}}
  RMDir "$INSTDIR"

  ; Remove shortcuts if not updating
  ${If} $UpdateMode <> 1
  ${AndIf} $TFStudioRegistration == "${PRODUCTNAME}"
    !insertmacro DeleteAppUserModelId

    ; Remove start menu shortcut
    !insertmacro MUI_STARTMENU_GETFOLDER Application $AppStartMenuFolder
    !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      RMDir "$SMPROGRAMS\$AppStartMenuFolder"
    ${EndIf}
    !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}

    ; Remove desktop shortcuts
    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}

  ; Remove registry information for add/remove programs
  DeleteRegKey SHCTX "${TFSTUDIO_INSTANCE_KEY}"

  ; Removes the Autostart entry for ${PRODUCTNAME} from the HKCU Run key if it exists.
  ; This ensures the program does not launch automatically after uninstallation if it exists.
  ; If it doesn't exist, it does nothing.
  ; We do this when not updating (to preserve the registry value on updates)
  ${If} $UpdateMode <> 1
  ${AndIf} $TFStudioRegistration == "${PRODUCTNAME}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}

  ${If} $TFStudioRegistration == "${PRODUCTNAME}"
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}"
  ${EndIf}

  !ifmacrodef NSIS_HOOK_POSTUNINSTALL
    !insertmacro NSIS_HOOK_POSTUNINSTALL
  !endif

  ; Auto close if passive mode or updating
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function un.onUninstFailed
  !insertmacro TFStudioFailureLog
FunctionEnd

; The old uninstaller expects the fixed primary record. New copies use sibling
; records, which are found again by the installed path in the chosen scope.
!macro TFStudioFindNative FUNCTION ROOT
Function ${FUNCTION}
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  StrCpy $TFStudioFoundKey ""
  StrCpy $TFStudioFoundDir ""
  StrCpy $0 "${PRODUCTNAME}"
  StrCpy $2 0
  StrLen $4 "${PRODUCTNAME}-"
  ${Do}
    ReadRegStr $1 ${ROOT} "${TFSTUDIO_ARP_ROOT}\$0" "InstallLocation"
    ${If} $1 != ""
      StrCpy $3 $1 1
      ${If} $3 == '$\"'
        StrCpy $1 $1 -1 1
      ${EndIf}
      GetFullPathName $5 "$1"
      ${If} $TFStudioFindDir != ""
      ${AndIf} $5 == ""
        ; A repair may explicitly select a registered directory that is gone.
        StrCpy $5 $1
      ${EndIf}
      ${If} $5 != ""
        ${If} $TFStudioFindDir == ""
        ${OrIf} $5 == $TFStudioFindDir
          StrCpy $TFStudioFoundKey $0
          StrCpy $TFStudioFoundDir $5
          ${ExitDo}
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${Do}
      EnumRegKey $0 ${ROOT} "${TFSTUDIO_ARP_ROOT}" $2
      IntOp $2 $2 + 1
      StrCpy $3 $0 $4
      ${If} $0 == ""
        ${ExitDo}
      ${EndIf}
      ${If} $3 == "${PRODUCTNAME}-"
        StrCpy $3 $0 "" $4
        StrLen $5 $3
        ${If} $5 = 32
          System::Call 'shlwapi::StrSpnW(w r3, w "0123456789abcdefABCDEF")i.r5'
          ${If} $5 = 32
            ${ExitDo}
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${Loop}
  ${LoopUntil} $0 == ""
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!macroend

!insertmacro TFStudioFindNative TFStudioFindSelected SHCTX
!insertmacro TFStudioFindNative TFStudioFindUser HKCU
!insertmacro TFStudioFindNative TFStudioFindMachine HKLM
!if "${INSTALLMODE}" == "both"
  !insertmacro TFStudioFindNative un.TFStudioFindUser HKCU
  !insertmacro TFStudioFindNative un.TFStudioFindMachine HKLM
!else
  !insertmacro TFStudioFindNative un.TFStudioFindSelected SHCTX
!endif

Function TFStudioLegacyLocation
  StrCpy $TFStudioFoundDir ""
  ReadRegStr $0 SHCTX "${TFSTUDIO_ELECTRON_ARP}" "UninstallString"
  ${If} $0 == ""
    Return
  ${EndIf}
  ReadRegStr $4 SHCTX "${TFSTUDIO_ELECTRON}" "InstallLocation"
  ${If} $4 == ""
    ${GetParent} "$0" $4
    StrCpy $4 $4 "" 1
  ${EndIf}
  StrCpy $0 $4 1
  ${If} $0 == '$\"'
    StrCpy $4 $4 -1 1
  ${EndIf}
  GetFullPathName $TFStudioFoundDir "$4"
FunctionEnd

Function TFStudioSelectRegistration
  GetFullPathName $0 "$INSTDIR"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
  StrCpy $TFStudioFindDir $INSTDIR
  Call TFStudioFindSelected
  ${If} $TFStudioFoundKey != ""
    StrCpy $TFStudioRegistration $TFStudioFoundKey
    !if "${ALLOWDOWNGRADES}" == "false"
      ReadRegStr $0 SHCTX "${TFSTUDIO_INSTANCE_KEY}" "DisplayVersion"
      nsis_tauri_utils::SemverCompare "${VERSION}" $0
      Pop $0
      ${If} $0 == -1
        MessageBox MB_ICONSTOP "$(silentDowngrades)" /SD IDOK
        SetErrorLevel 2
        Abort
      ${EndIf}
    !endif
    Return
  ${EndIf}

  StrCpy $TFStudioRegistration "${PRODUCTNAME}"
  StrCpy $TFStudioFindDir ""
  Call TFStudioFindSelected
  ; A registered copy keeps its uninstall entry even if its folder is unavailable.
  ClearErrors
  EnumRegValue $0 SHCTX "${UNINSTKEY}" 0
  ${If} ${Errors}
  ${AndIf} $TFStudioFoundKey == ""
    Call TFStudioLegacyLocation
    ReadRegStr $0 SHCTX "${TFSTUDIO_ELECTRON_ARP}" "UninstallString"
    ${If} $0 == ""
    ${OrIf} $TFStudioFoundDir == $INSTDIR
      Return
    ${EndIf}
  ${EndIf}

  ; Keep the primary registration and shell defaults when adding another copy.
  System::Call 'ole32::CoCreateGuid(g .r0)i.r1'
  ${If} $1 != 0
    SetErrorLevel 2
    Abort "$(TFStudioSetupStopped)"
  ${EndIf}
  ${StrRep} $0 $0 "{" ""
  ${StrRep} $0 $0 "}" ""
  ${StrRep} $0 $0 "-" ""
  ${StrCase} $0 $0 "L"
  StrCpy $TFStudioRegistration "${PRODUCTNAME}-$0"
FunctionEnd

Function RestorePreviousInstallLocation
  ${If} $TFStudioRequestedDir != ""
    StrCpy $INSTDIR $TFStudioRequestedDir
    Return
  ${EndIf}
  StrCpy $TFStudioFindDir ""
  Call TFStudioFindSelected
  ${If} $TFStudioFoundDir != ""
    StrCpy $INSTDIR $TFStudioFoundDir
    Return
  ${EndIf}
  Call TFStudioLegacyLocation
  ${If} $TFStudioFoundDir != ""
    StrCpy $INSTDIR $TFStudioFoundDir
  ${EndIf}
FunctionEnd

Function Skip
  Abort
FunctionEnd

Function SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd
Function un.SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd

Function CreateOrUpdateStartMenuShortcut
  ${If} $TFStudioRegistration != "${PRODUCTNAME}"
    Return
  ${EndIf}
  ; We used to use product name as MAINBINARYNAME
  ; migrate old shortcuts to target the new MAINBINARYNAME
  StrCpy $R0 0

  !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $R0 1
  ${EndIf}

  !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $R0 1
  ${EndIf}

  ${If} $R0 = 1
    Return
  ${EndIf}

  ; Keep the existing shortcuts in update or no-shortcut mode.
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}

  !if "${STARTMENUFOLDER}" != ""
    CreateDirectory "$SMPROGRAMS\$AppStartMenuFolder"
    ${If} ${FileExists} "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      Return
    ${EndIf}
    CreateShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  !else
    ${If} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      Return
    ${EndIf}
    CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  !endif
FunctionEnd

Function CreateOrUpdateDesktopShortcut
  ${If} $TFStudioRegistration != "${PRODUCTNAME}"
    Return
  ${EndIf}
  ; We used to use product name as MAINBINARYNAME
  ; migrate old shortcuts to target the new MAINBINARYNAME
  !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Return
  ${EndIf}

  ; Keep the existing shortcuts in update or no-shortcut mode.
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}

  ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
    Return
  ${EndIf}
  CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
FunctionEnd

!delfile "${TFSTUDIO_LEGACY_DLL}"
