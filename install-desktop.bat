@echo off
setlocal
cd /d "%~dp0"
set "ROOT_DIR=%CD%"
set "DESKTOP=%USERPROFILE%\Desktop"
set "SHORTCUT=%DESKTOP%\Digital Impact.lnk"
set "TARGET=%ROOT_DIR%\start.bat"
set "ICON=%ROOT_DIR%\assets\icon.ico"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%SHORTCUT%');$s.TargetPath='%TARGET%';$s.WorkingDirectory='%ROOT_DIR%';$s.IconLocation='%ICON%';$s.Save()"
if errorlevel 1 (
  echo Installation du raccourci impossible.
  pause
  exit /b 1
)

echo Raccourci desktop cree : %SHORTCUT%
pause
