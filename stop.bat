@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe sur cette machine.
  pause
  exit /b 1
)

node scripts\stop-oneclick.js
if errorlevel 1 pause
