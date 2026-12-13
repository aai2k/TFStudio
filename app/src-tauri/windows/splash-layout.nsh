!macro TFStudioSplashLanguages
  LangString TFStudioWelcomeTitle ${LANG_ENGLISH} "Install TFStudio ${VERSION}"
  LangString TFStudioWelcomeTitle ${LANG_RUSSIAN} "Установка TFStudio ${VERSION}"
  LangString TFStudioWelcomeTitle ${LANG_ITALIAN} "Installa TFStudio ${VERSION}"
  LangString TFStudioWelcomeTitle ${LANG_SIMPCHINESE} "安装 TFStudio ${VERSION}"
  LangString TFStudioWelcomeText ${LANG_ENGLISH} "Choose where to install TFStudio.$\r$\n$\r$\nIf you are upgrading from 2.1.0, save your open designs before continuing."
  LangString TFStudioWelcomeText ${LANG_RUSSIAN} "Выберите папку для установки TFStudio.$\r$\n$\r$\nЕсли вы обновляете версию 2.1.0, сохраните открытые проекты перед продолжением."
  LangString TFStudioWelcomeText ${LANG_ITALIAN} "Scegli dove installare TFStudio.$\r$\n$\r$\nSe stai aggiornando dalla versione 2.1.0, salva i progetti aperti prima di continuare."
  LangString TFStudioWelcomeText ${LANG_SIMPCHINESE} "选择 TFStudio 的安装位置。$\r$\n$\r$\n如果从 2.1.0 升级，请先保存已打开的设计。"
  LangString TFStudioFinishTitle ${LANG_ENGLISH} "TFStudio ${VERSION} is installed"
  LangString TFStudioFinishTitle ${LANG_RUSSIAN} "TFStudio ${VERSION} установлен"
  LangString TFStudioFinishTitle ${LANG_ITALIAN} "TFStudio ${VERSION} è installato"
  LangString TFStudioFinishTitle ${LANG_SIMPCHINESE} "TFStudio ${VERSION} 已安装"
  LangString TFStudioInstalledIn ${LANG_ENGLISH} "Installation folder$\r$\n$INSTDIR"
  LangString TFStudioInstalledIn ${LANG_RUSSIAN} "Папка установки$\r$\n$INSTDIR"
  LangString TFStudioInstalledIn ${LANG_ITALIAN} "Cartella di installazione$\r$\n$INSTDIR"
  LangString TFStudioInstalledIn ${LANG_SIMPCHINESE} "安装文件夹$\r$\n$INSTDIR"
!macroend

; The 150 x 57 MUI bitmap fits at 96 DPI. At larger sizes, render the original
; artwork at the width of the dialog control and keep its aspect ratio.
!macro TFStudioHeader PREFIX
Function ${PREFIX}TFStudioHeader
  System::Store "s"
  System::Call 'user32::GetClientRect(p $mui.Header.Image, @r0)'
  System::Call '*$0(i, i, i.r1, i)'
  ${If} $1 > 150
    File "/oname=$PLUGINSDIR\banner.png" "${TFSTUDIO_SETUP_SOURCE}\..\..\..\assets\banner-on-light.png"
    System::Call '*(i 1, p 0, i 0, i 0) p.r0'
    System::Call 'gdiplus::GdiplusStartup(*p.r2, p r0, p 0) i.r3'
    System::Free $0
    ${If} $3 == 0
      Call ${PREFIX}TFStudioScaleHeader
      System::Call 'gdiplus::GdiplusShutdown(p r2)'
    ${EndIf}
  ${EndIf}
  System::Store "l"
FunctionEnd

; $1 is the control width. Keep the MUI bitmap if image decoding fails.
Function ${PREFIX}TFStudioScaleHeader
  System::Call 'gdiplus::GdipCreateBitmapFromFile(w "$PLUGINSDIR\banner.png", *p.r4) i.r3'
  ${If} $3 != 0
    Return
  ${EndIf}

  ; Match the 144 pixels of artwork in the native 150-pixel header.
  System::Call 'kernel32::MulDiv(i r1, i 144, i 150) i.r1'
  System::Call 'gdiplus::GdipGetImageWidth(p r4, *i.r5)'
  System::Call 'gdiplus::GdipGetImageHeight(p r4, *i.r6)'
  System::Call 'kernel32::MulDiv(i r1, i r6, i r5) i.r6'
  System::Call 'gdiplus::GdipGetImageThumbnail(p r4, i r1, i r6, *p.r7, p 0, p 0) i.r3'
  System::Call 'gdiplus::GdipDisposeImage(p r4)'
  ${If} $3 != 0
    Return
  ${EndIf}

  System::Call 'gdiplus::GdipCreateHBITMAPFromBitmap(p r7, *p.r8, i 0xFFFFFFFF) i.r3'
  System::Call 'gdiplus::GdipDisposeImage(p r7)'
  ${If} $3 != 0
    Return
  ${EndIf}

  SetCtlColors $mui.Header.Image "" "FFFFFF"
  ${NSD_AddStyle} $mui.Header.Image ${SS_CENTERIMAGE}
  SendMessage $mui.Header.Image ${STM_SETIMAGE} ${IMAGE_BITMAP} $8 $9
  ${NSD_FreeImage} $9
FunctionEnd
!macroend

!define MUI_CUSTOMFUNCTION_GUIINIT TFStudioHeader
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TFStudioHeader
!insertmacro TFStudioHeader ""
!insertmacro TFStudioHeader "un."

; Map distances through the active dialog font so the artwork and controls scale together.
!macro TFStudioWizardRow PAGE CONTROL INSET TOP HEIGHT
  System::Store "s"
  System::Call '*(i ${INSET}, i ${TOP}, i 0, i ${HEIGHT}) p.r0'
  System::Call 'user32::MapDialogRect(p ${PAGE}, p r0)'
  System::Call '*$0(i.r1, i.r2, i, i.r3)'
  System::Call 'user32::GetClientRect(p ${PAGE}, p r0)'
  System::Call '*$0(i, i, i.r4, i)'
  System::Free $0
  IntOp $4 $4 - $1
  IntOp $4 $4 - $1
  System::Call 'user32::MoveWindow(p ${CONTROL}, i r1, i r2, i r4, i r3, i 1)'
  System::Store "l"
!macroend

!macro TFStudioSplashPage PAGE
  ; MUI loads this image into a sidebar before its page-show callback.
  SendMessage $mui.${PAGE}.Image ${STM_SETIMAGE} ${IMAGE_BITMAP} 0
  ${NSD_FreeImage} $mui.${PAGE}.Image.Bitmap
  !insertmacro TFStudioWizardRow $mui.${PAGE} $mui.${PAGE}.Image 0 0 76
  ${NSD_SetStretchedImage} $mui.${PAGE}.Image "$PLUGINSDIR\modern-wizard.bmp" $mui.${PAGE}.Image.Bitmap
  !insertmacro TFStudioWizardRow $mui.${PAGE} $mui.${PAGE}.Title 14 85 27
!macroend

!macro TFStudioWelcomeLayout
  !insertmacro TFStudioSplashPage WelcomePage
  !insertmacro TFStudioWizardRow $mui.WelcomePage $mui.WelcomePage.Text 14 115 76
!macroend

!macro TFStudioFinishLayout
  !insertmacro TFStudioSplashPage FinishPage
  !insertmacro TFStudioWizardRow $mui.FinishPage $mui.FinishPage.Text 14 113 32
  ${If} ${RebootFlag}
    !insertmacro TFStudioWizardRow $mui.FinishPage $mui.FinishPage.RebootNow 14 148 15
    !insertmacro TFStudioWizardRow $mui.FinishPage $mui.FinishPage.RebootLater 14 166 15
  ${Else}
    !insertmacro TFStudioWizardRow $mui.FinishPage $mui.FinishPage.Run 14 148 15
    !insertmacro TFStudioWizardRow $mui.FinishPage $mui.FinishPage.ShowReadme 14 166 15
  ${EndIf}
!macroend
