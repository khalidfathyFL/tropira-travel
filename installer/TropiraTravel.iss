; Inno Setup script for the Tropira Travel desktop app.
; Build: build_installer.bat  ->  release\Tropira-Travel-Setup-<version>.exe        (Light: downloads WebView2 if missing)
;                               release\Tropira-Travel-Setup-<version>-Full.exe   (Full: every runtime inside, works offline)
; Requires dist\Tropira Travel (run build_desktop.bat first). The Full edition also needs the Microsoft
; offline installers in vendor\offline (see build_installer.bat).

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
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\release
SetupIconFile=..\static\tropira.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardImageFile=wizard-large.bmp
WizardSmallImageFile=wizard-small.bmp
CloseApplications=yes
#ifdef FULL
; Full edition: installs .NET Framework 4.8, the VC++ runtime and WebView2 when missing, so it needs admin rights.
VersionInfoDescription={#AppName} Setup (Full, offline)
PrivilegesRequired=admin
OutputBaseFilename=Tropira-Travel-Setup-{#AppVersion}-Full
Compression=lzma2/normal
SolidCompression=no
#else
VersionInfoDescription={#AppName} Setup
; Per-user install by default (no admin prompt); the user can choose "all users" instead.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputBaseFilename=Tropira-Travel-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "..\dist\Tropira Travel\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#ifdef FULL
; Microsoft offline installers: copied to a temp folder only when the PC needs them, then deleted.
Source: "..\vendor\offline\vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: not IsVCRedistInstalled
Source: "..\vendor\offline\ndp48-x86-x64-allos-enu.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: not IsDotNetInstalled
Source: "..\vendor\offline\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: not IsWebView2Installed
#endif

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Flights, hotels and transfers"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Flights, hotels and transfers"; Tasks: desktopicon

[Run]
#ifdef FULL
Filename: "{tmp}\vc_redist.x64.exe"; Parameters: "/install /quiet /norestart"; \
  StatusMsg: "Installing Microsoft Visual C++ runtime..."; Check: not IsVCRedistInstalled; Flags: waituntilterminated
Filename: "{tmp}\ndp48-x86-x64-allos-enu.exe"; Parameters: "/q /norestart"; \
  StatusMsg: "Installing Microsoft .NET Framework 4.8 (this can take a few minutes)..."; Check: not IsDotNetInstalled; Flags: waituntilterminated
Filename: "{tmp}\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"; Parameters: "/silent /install"; \
  StatusMsg: "Installing Microsoft Edge WebView2 Runtime..."; Check: not IsWebView2Installed; Flags: waituntilterminated
#else
; Light edition: the small Microsoft bootstrapper downloads WebView2 only if this PC doesn't have it.
Filename: "{app}\_internal\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; \
  StatusMsg: "Installing Microsoft Edge WebView2 Runtime (needs internet)..."; Check: not IsWebView2Installed; Flags: waituntilterminated
#endif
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

{ Microsoft Edge WebView2 Runtime: draws the app window. }
function IsWebView2Installed: Boolean;
begin
  Result := HasWebView2Key(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\')
         or HasWebView2Key(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\')
         or HasWebView2Key(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\');
end;

{ .NET Framework 4.7.2 or newer (release 461808+): used by the window layer. }
function IsDotNetInstalled: Boolean;
var
  Release: Cardinal;
begin
  Result := RegQueryDWordValue(HKLM, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Release', Release)
            and (Release >= 461808);
end;

{ Visual C++ 2015-2022 x64 runtime. }
function IsVCRedistInstalled: Boolean;
var
  Installed: Cardinal;
begin
  Result := (RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', Installed) and (Installed = 1))
         or (RegQueryDWordValue(HKLM32, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', Installed) and (Installed = 1));
end;
