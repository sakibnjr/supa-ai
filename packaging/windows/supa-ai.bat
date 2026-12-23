@echo off
REM Supa AI — Portable launcher (double-click to run CLI)
REM Place this next to supa-ai.exe or in the same folder as dist\cli.mjs
setlocal
cd /d "%~dp0"
if exist "supa-ai.exe" (
    start "Supa AI" wt -d "%~dp0" "%~dp0supa-ai.exe" %*
) else if exist "dist\cli.mjs" (
    where node >nul 2>nul
    if %errorlevel%==0 (
        start "Supa AI" wt -d "%~dp0" node "%~dp0dist\cli.mjs" %*
    ) else (
        echo Node.js not found. Run supa-ai.exe instead, or install Node.js 22+.
        pause
    )
) else (
    echo supa-ai.exe or dist\cli.mjs not found in %~dp0
    pause
)
