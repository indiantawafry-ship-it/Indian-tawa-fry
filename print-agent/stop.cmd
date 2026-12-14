@echo off
rem Stops the running Restaurant KOT print program (it starts again at the next Windows start,
rem unless you also run uninstall-startup.cmd).
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*agent.mjs*' } | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }"
if /i not "%~1"=="quiet" (
  echo KOT print program stopped.
  pause
)
