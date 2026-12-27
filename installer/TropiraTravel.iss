; Inno Setup script for the Tropira Travel desktop app.
; Build: build_installer.bat  ->  release\Tropira-Travel-Setup-<version>.exe
; Requires dist\Tropira Travel (run build_desktop.bat first).

#define AppName "Tropira Travel"
#define AppVersion "1.2.0"
#define AppExe "Tropira Travel.exe"
#define AppPublisher "Tropira Travel"

[Setup]
AppId={{9B6E2F14-7C3A-4D85-A1E9-5F2B8C0D4E71}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL=https://github.com/khalidfathyFL/tropira-travel
AppSupportURL=mailto:reservation@tropiraeg.com
AppContact=reservation@tropiraeg.com
VersionInfoVersion={#AppVersion}
VersionInfoDescription={#AppName} Setup
; Per-user install by default (no admin prompt); the user can choose "all users" instead.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\release
OutputBaseFilename=Tropira-Travel-Setup-{#AppVersion}
SetupIconFile=..\static\tropira.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardImageFile=wizard-large.bmp
WizardSmallImageFile=wizard-small.bmp
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "..\dist\Tropira Travel\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Flights, hotels and transfers"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Flights, hotels and transfers"; Tasks: desktopicon

[Run]
; Microsoft Edge WebView2 Runtime draws the app window. Install it only if this PC doesn't have it.
Filename: "{app}\_internal\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; \
  StatusMsg: "Installing Microsoft Edge WebView2 Runtime (needs internet)..."; Check: not IsWebView2Installed; Flags: waituntilterminated
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent

[Code]
const
  WebView2Client = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function HasWebView2Key(Root: Integer; Path: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, Path + WebView2Client, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function IsWebView2Installed: Boolean;
begin
  Result := HasWebView2Key(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\')
         or HasWebView2Key(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\')
         or HasWebView2Key(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\');
end;
