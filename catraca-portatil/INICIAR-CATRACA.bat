@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Iniciar-Catraca.ps1" %*
set "CATRACA_RESULTADO=%ERRORLEVEL%"
if not "%CATRACA_RESULTADO%"=="0" echo A catraca nao conseguiu iniciar. Leia a mensagem acima.
echo.
pause
exit /b %CATRACA_RESULTADO%
