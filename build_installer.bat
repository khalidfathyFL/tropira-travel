@echo off
rem Builds release\Tropira-Travel-Setup-<version>.exe with Inno Setup (run build_desktop.bat first).
cd /d "%~dp0installer"
set ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe
if not exist "%ISCC%" set ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe
"%ISCC%" /Q TropiraTravel.iss
