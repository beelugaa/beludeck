; Installateur de Belu'Deck : pour l'utilisateur seulement, sans droits administrateur
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
Name "Belu'Deck"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\BeluDeck"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Belu'Deck ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1036 "ProductName" "Belu'Deck"
VIAddVersionKey /LANG=1036 "FileDescription" "Installateur de Belu'Deck"
VIAddVersionKey /LANG=1036 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "LegalCopyright" "Beluga"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\BeluDeck"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\BeluDeck.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(OUVRIR)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "English"
LangString OUVRIR ${LANG_FRENCH} "Ouvrir Belu'Deck"
LangString OUVRIR ${LANG_ENGLISH} "Open Belu'Deck"
LangString EFFACER ${LANG_FRENCH} "Effacer aussi tes boutons, tes réglages et ton compte ?"
LangString EFFACER ${LANG_ENGLISH} "Also delete your buttons, settings and account?"

; Ferme Belu'Deck s'il tourne, sinon ses fichiers sont bloques
!macro Quitter
  nsExec::Exec 'taskkill /F /T /IM BeluDeck.exe'
  Pop $0
  Sleep 800
!macroend

Section "Belu'Deck"
  !insertmacro Quitter
  RMDir /r "$INSTDIR\resources\app"
  SetOutPath "$INSTDIR"
  File /r "${PROG}/*.*"
  CreateShortCut "$SMPROGRAMS\BeluDeck.lnk" "$INSTDIR\BeluDeck.exe"
  CreateShortCut "$DESKTOP\BeluDeck.lnk" "$INSTDIR\BeluDeck.exe"
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Belu'Deck"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Beluga"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\BeluDeck.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  !insertmacro Quitter
  ; Efface seulement si c'est bien le dossier de Belu'Deck
  IfFileExists "$INSTDIR\BeluDeck.exe" 0 +2
  RMDir /r "$INSTDIR"
  Delete "$SMPROGRAMS\BeluDeck.lnk"
  Delete "$DESKTOP\BeluDeck.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "be.beluga.streamdeck"
  DeleteRegKey HKCU "${KEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(EFFACER)" /SD IDNO IDNO fin
  RMDir /r "$APPDATA\BeluDeck"
  fin:
SectionEnd
