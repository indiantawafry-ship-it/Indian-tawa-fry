@echo off
title Indian Tawa Fry POS
cd /d "%~dp0"

rem Fast production mode. Builds once the first time (or after "rebuild"), then starts.
if /i "%1"=="rebuild" if exist ".next" rmdir /s /q ".next"
if not exist ".next\BUILD_ID" (
  echo Building the POS for the first time, please wait...
  call npm run build || (echo Build failed. & pause & exit /b 1)
)

echo.
echo  POS running:  http://localhost:3000
echo  Phones / tablets on the same Wi-Fi: http://^<this PC's IP^>:3000
echo  Keep this window open. Close it to stop the POS.
echo.
call npm start
pause
