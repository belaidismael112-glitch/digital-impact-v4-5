@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe sur cette machine.
  echo Installez Node.js 18+ puis relancez ce fichier.
  echo.
  pause
  exit /b 1
)


echo Verification OSRM Tunisie local...
node scripts\ensure-osrm-tunisia.js

echo Preparation demarrage propre...
node scripts\preflight-start.js

echo Lancement Digital Impact...
node scripts\start-oneclick.js
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
