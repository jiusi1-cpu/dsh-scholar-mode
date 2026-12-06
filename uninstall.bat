@echo off
setlocal DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0manage.ps1" uninstall
set "scholar_status=%errorlevel%"
if not defined DSH_SCHOLAR_NO_PAUSE pause
exit /b %scholar_status%
