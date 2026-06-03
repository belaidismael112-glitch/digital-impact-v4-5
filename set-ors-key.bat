@echo off
setlocal
cd /d "%~dp0"
echo.
echo Collez votre OpenRouteService API key puis appuyez sur Entree.
echo La cle reste dans le fichier .env local et n'est pas mise dans le frontend.
echo.
set /p ORSKEY=ORS_API_KEY: 
if "%ORSKEY%"=="" (
  echo Cle vide. Annulation.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p='.env'; if(!(Test-Path $p)){ Copy-Item '.env.example' $p }; $c=Get-Content $p -Raw; $c=$c -replace '(?m)^ROUTING_PROVIDER=.*','ROUTING_PROVIDER=ors'; $c=$c -replace '(?m)^ROUTING_BASE_URL=.*','ROUTING_BASE_URL=https://api.openrouteservice.org'; $c=$c -replace '(?m)^ORS_API_KEY=.*','ORS_API_KEY=%ORSKEY%'; if($c -notmatch '(?m)^ROUTING_TIMEOUT_MS='){ $c += "`r`nROUTING_TIMEOUT_MS=12000`r`n" }; Set-Content $p $c -Encoding UTF8"
echo.
echo OK: OpenRouteService active avec fallback local.
echo Relancez start.bat.
pause
