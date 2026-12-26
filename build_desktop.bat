@echo off
rem Builds the Tropira Travel desktop app into dist\Tropira Travel\Tropira Travel.exe
cd /d "%~dp0"
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean --windowed ^
  --name "Tropira Travel" ^
  --icon "static/tropira.ico" ^
  --add-data "index.html;." ^
  --add-data "static;static" ^
  --collect-all primp ^
  --collect-all selectolax ^
  --collect-all fast_flights ^
  --collect-all stays ^
  --collect-all curl_cffi ^
  --collect-submodules uvicorn ^
  --collect-all webview ^
  desktop.py
