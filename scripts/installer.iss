; TelMic Studio — Windows Installer Script (Inno Setup 6)
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\release\TelMic-Studio-v1.0.0-win-x64"
#endif

[Setup]
AppId={{7D9E4A22-9B61-4F7E-9A40-2D8F3B61C481}
AppName=TelMic Studio
AppVersion={#AppVersion}
AppVerName=TelMic Studio {#AppVersion}
AppPublisher=fawpie
AppPublisherURL=https://github.com/fawpie/telmic-studio
AppSupportURL=https://github.com/fawpie/telmic-studio/issues
AppUpdatesURL=https://github.com/fawpie/telmic-studio/releases
DefaultDirName={autopf}\TelMic Studio
DefaultGroupName=TelMic Studio
DisableProgramGroupPage=yes
LicenseFile=..\LICENSE
OutputDir=..\release
OutputBaseFilename=TelMic-Studio-Setup-{#AppVersion}
SetupIconFile=..\build\icon.ico
UninstallDisplayIcon={app}\resources\app\build\icon.ico
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\TelMic Studio"; Filename: "{app}\TelMic Studio.exe"; IconFilename: "{app}\resources\app\build\icon.ico"
Name: "{autodesktop}\TelMic Studio"; Filename: "{app}\TelMic Studio.exe"; IconFilename: "{app}\resources\app\build\icon.ico"; Tasks: desktopicon
Name: "{autoprograms}\Uninstall TelMic Studio"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\TelMic Studio.exe"; Description: "{cm:LaunchProgram,TelMic Studio}"; Flags: nowait postinstall skipifsilent
