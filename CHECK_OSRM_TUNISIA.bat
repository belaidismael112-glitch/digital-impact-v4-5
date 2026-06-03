@echo off
setlocal
echo Verification OSRM Tunisie sur http://127.0.0.1:5001 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 'http://127.0.0.1:5001/route/v1/driving/10.1819,36.8060;10.1830,36.8080?overview=false'; if ($r.Content -match '\"code\"\s*:\s*\"Ok\"') { Write-Host 'OK: OSRM Tunisie fonctionne.'; exit 0 } else { Write-Host 'ERREUR: reponse OSRM inattendue.'; exit 2 } } catch { Write-Host 'ERREUR: OSRM Tunisie ne repond pas sur le port 5001.'; exit 1 }"
if errorlevel 1 (
  echo.
  echo Lancez START_OSRM_TUNISIA.bat puis relancez cette verification.
  pause
  exit /b 1
)
echo.
pause
