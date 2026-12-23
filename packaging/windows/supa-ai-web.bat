@echo off
REM Supa AI Web UI — Portable launcher
REM Starts the web server on http://localhost:3003 and opens the browser
setlocal
cd /d "%~dp0"
set PORT=%PORT%
if "%PORT%"=="" set PORT=3003
if exist "supa-ai-web.exe" (
    start "Supa AI Web" "supa-ai-web.exe"
) else if exist "dist\server.mjs" (
    where node >nul 2>nul
    if %errorlevel%==0 (
        start "Supa AI Web" node "dist\server.mjs"
    ) else (
        echo Node.js not found. Run supa-ai-web.exe instead.
        pause
        exit /b 1
    )
) else (
    echo supa-ai-web.exe or dist\server.mjs not found.
    pause
    exit /b 1
)
timeout /t 2 /nobreak >nul
start http://localhost:%PORT%
