@echo off
chcp 936 >nul
cd /d "%~dp0"
echo ==========================================
echo   Power Look - Deploy
echo   Working dir: %CD%
echo ==========================================
echo.
where pwsh >nul 2>nul
if errorlevel 1 goto UsePS5
pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" %*
goto AfterRun

:UsePS5
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" %*

:AfterRun
set RC=%ERRORLEVEL%
echo.
if not "%RC%"=="0" (
  echo [FAILED] exit code %RC%
  echo Check server address, key path and network.
) else (
  echo [DONE] deploy finished.
)
echo.
pause