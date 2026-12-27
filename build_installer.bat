@echo off
rem Builds both installers with Inno Setup (run build_desktop.bat first):
rem   release\Tropira-Travel-Setup-<version>.exe       Light: per-user, downloads WebView2 only if missing
rem   release\Tropira-Travel-Setup-<version>-Full.exe  Full: offline, includes .NET 4.8, VC++ and WebView2
rem The Full edition needs these Microsoft installers in vendor\offline (not in git, too large):
rem   MicrosoftEdgeWebView2RuntimeInstallerX64.exe  https://go.microsoft.com/fwlink/?linkid=2124701
rem   ndp48-x86-x64-allos-enu.exe                   https://go.microsoft.com/fwlink/?linkid=2088631
rem   vc_redist.x64.exe                             https://aka.ms/vs/17/release/vc_redist.x64.exe
rem Output goes to %TEMP% first, then is copied: antivirus scanning can lock files Inno is still writing.
setlocal
cd /d "%~dp0installer"
set ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe
if not exist "%ISCC%" set ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe
set OUT=%TEMP%\tropira-setup
if not exist "%OUT%" mkdir "%OUT%"
"%ISCC%" /Q "/O%OUT%" TropiraTravel.iss || exit /b 1
"%ISCC%" /Q "/O%OUT%" /DFULL TropiraTravel.iss || exit /b 1
copy /Y "%OUT%\Tropira-Travel-Setup-*.exe" "..\release\" >nul
echo Installers are in release\
