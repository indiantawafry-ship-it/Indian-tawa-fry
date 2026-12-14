@echo off
rem Stops the KOT print program and removes it from Windows start.
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Restaurant KOT Printer.vbs" 2>nul
call "%~dp0stop.cmd" quiet
echo The KOT print program is stopped and will no longer start with Windows.
pause
