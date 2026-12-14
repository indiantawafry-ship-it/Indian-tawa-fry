@echo off
rem Makes the Restaurant KOT print program start automatically (hidden) when this user logs in to
rem Windows, and starts it now. Run once by double-clicking.
setlocal
set "DIR=%~dp0"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist "%DIR%config.json" (
  echo config.json is missing. Copy config.example.json to config.json and fill it in first.
  pause
  exit /b 1
)

> "%STARTUP%\Restaurant KOT Printer.vbs" echo CreateObject("WScript.Shell").Run """%DIR%start-hidden.vbs""", 0, False

call "%DIR%stop.cmd" quiet
wscript "%DIR%start-hidden.vbs"

echo.
echo Done. The KOT print program is running in the background
echo and will start by itself every time Windows starts.
echo Log file: %DIR%agent.log
pause
