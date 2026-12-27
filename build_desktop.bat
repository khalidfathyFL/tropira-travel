@echo off
rem Builds the Tropira Travel desktop app into dist\Tropira Travel\Tropira Travel.exe
rem Bundles: Python runtime, all libraries, the web UI, the VC++ runtime DLLs and the
rem Microsoft WebView2 bootstrapper (installed on first start if the PC doesn't have WebView2).
cd /d "%~dp0"
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean --windowed ^
  --name "Tropira Travel" ^
  --icon "static/tropira.ico" ^
  --add-data "index.html;." ^
  --add-data "static;static" ^
  --add-binary "vendor/MicrosoftEdgeWebview2Setup.exe;." ^
  --add-binary "%SystemRoot%\System32\msvcp140.dll;." ^
  --add-binary "%SystemRoot%\System32\msvcp140_1.dll;." ^
  --add-binary "%SystemRoot%\System32\msvcp140_2.dll;." ^
  --add-binary "%SystemRoot%\System32\vcruntime140.dll;." ^
  --add-binary "%SystemRoot%\System32\vcruntime140_1.dll;." ^
  --collect-all primp ^
  --collect-all selectolax ^
  --collect-all fast_flights ^
  --collect-all stays ^
  --collect-all curl_cffi ^
  --collect-submodules uvicorn ^
  --collect-all webview ^
  desktop.py
