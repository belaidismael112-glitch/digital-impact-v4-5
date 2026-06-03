@echo off
setlocal
set "BIN=%LOCALAPPDATA%\R\cache\R\osrm.backend\v26.6.1\osrm-routed.exe"
set "GRAPH=C:\osrm-tunisia\tunisia-latest.osrm"

echo ================================================
echo  OSRM Tunisie - Port 5001
echo ================================================
echo.

if not exist "%BIN%" (
  echo ERREUR: osrm-routed.exe introuvable.
  echo Chemin attendu: %BIN%
  echo Installez/preparer OSRM avec R osrm.backend puis relancez.
  echo.
  pause
  exit /b 1
)

if not exist "%GRAPH%" (
  echo ERREUR: graphe OSRM introuvable.
  echo Chemin attendu: %GRAPH%
  echo Le fichier tunisia-latest.osm.pbf doit etre prepare avant le lancement.
  echo.
  pause
  exit /b 1
)

echo Demarrage OSRM sur http://127.0.0.1:5001
echo Laissez cette fenetre ouverte pendant la demo.
echo.
"%BIN%" --algorithm mld --port 5001 "%GRAPH%"

echo.
echo OSRM s'est arrete.
pause
