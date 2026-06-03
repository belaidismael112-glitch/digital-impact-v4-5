@echo off
setlocal
set "SHORTCUT=%USERPROFILE%\Desktop\Digital Impact.lnk"
if exist "%SHORTCUT%" del "%SHORTCUT%"
echo Raccourci desktop supprime.
pause
