# Supa AI - Windows installer (run with PowerShell as Administrator for Program Files, or normal user for AppData)
# Usage: powershell -ExecutionPolicy Bypass -File packaging\windows\install.ps1

$ErrorActionPreference = "Stop"
$ROOT = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$SRC = Join-Path $ROOT "dist\windows"

# Install location: Program Files if admin, else AppData
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
    $INSTALL_DIR = "C:\Program Files\SupaAI"
} else {
    $INSTALL_DIR = Join-Path $env:LOCALAPPDATA "SupaAI"
}

Write-Host "==> Installing Supa AI to $INSTALL_DIR ..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $INSTALL_DIR | Out-Null

# Copy binaries + web assets (clean dest first to avoid stale/nested files)
Copy-Item "$SRC\supa-ai.exe" "$INSTALL_DIR\supa-ai.exe" -Force
Copy-Item "$SRC\supa-ai-web.exe" "$INSTALL_DIR\supa-ai-web.exe" -Force
Remove-Item "$INSTALL_DIR\public" -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path "$INSTALL_DIR\public" | Out-Null
Copy-Item "$SRC\public\*" "$INSTALL_DIR\public" -Recurse -Force
Copy-Item "$ROOT\README.md" "$INSTALL_DIR\README.md" -Force -ErrorAction SilentlyContinue

# Copy the native desktop app (Electron) if it was built
$APP_SRC = Join-Path $ROOT "dist\app\SupaAI-win32-x64"
$APP_DST = Join-Path $INSTALL_DIR "SupaAI-App"
if (Test-Path "$APP_SRC\SupaAI.exe") {
    Write-Host "    Copying native desktop app (Electron)..." -ForegroundColor Cyan
    Get-Process SupaAI -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Remove-Item $APP_DST -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $APP_DST | Out-Null
    Copy-Item "$APP_SRC\*" $APP_DST -Recurse -Force   # copy CONTENTS, not the folder itself
}

# Add to user PATH
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$INSTALL_DIR*") {
    [Environment]::SetEnvironmentVariable("Path", "$userPath;$INSTALL_DIR", "User")
    Write-Host "    Added to user PATH" -ForegroundColor Green
    # Refresh current session PATH
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

# Start Menu shortcuts — ONLY the native app (clean, one entry)
$startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\SupaAI"
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null

# Remove any old extra shortcuts from previous installs
Remove-Item "$startMenu\Supa AI (CLI).lnk" -ErrorAction SilentlyContinue
Remove-Item "$startMenu\Supa AI Web UI.lnk" -ErrorAction SilentlyContinue
Remove-Item "$startMenu\Supa AI.lnk" -ErrorAction SilentlyContinue

$ws = New-Object -ComObject WScript.Shell

# Desktop path (robust)
$desktop = Join-Path $env:USERPROFILE "Desktop"
if (-not (Test-Path $desktop)) { $desktop = [Environment]::GetFolderPath("Desktop") }
Remove-Item "$desktop\Supa AI (CLI).lnk" -ErrorAction SilentlyContinue
Remove-Item "$desktop\Supa AI Web UI.lnk" -ErrorAction SilentlyContinue
Remove-Item "$desktop\Supa AI.lnk" -ErrorAction SilentlyContinue

# Native desktop app shortcut (Electron - the ONLY app the user wants)
if (Test-Path "$APP_DST\SupaAI.exe") {
    $scApp = $ws.CreateShortcut("$startMenu\Supa AI.lnk")
    $scApp.TargetPath = "$APP_DST\SupaAI.exe"
    $scApp.WorkingDirectory = $APP_DST
    $scApp.Description = "Supa AI - Native desktop app"
    $scApp.Save()

    $scDesk = $ws.CreateShortcut("$desktop\Supa AI.lnk")
    $scDesk.TargetPath = "$APP_DST\SupaAI.exe"
    $scDesk.WorkingDirectory = $APP_DST
    $scDesk.Description = "Supa AI - Native desktop app"
    $scDesk.Save()
    Write-Host "    Native app shortcut: Start Menu + Desktop 'Supa AI'" -ForegroundColor Green
} else {
    Write-Host "    WARNING: Native app not built yet. Run: node packaging/electron/build-app.mjs" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "==> Installed successfully!" -ForegroundColor Green
Write-Host "    Location:     $INSTALL_DIR"
Write-Host "    Start Menu:   SupaAI\\Supa AI.lnk  (only the native app)"
Write-Host "    Desktop:      Supa AI.lnk"
Write-Host "    PATH:         supa-ai / supa-ai-web commands available in NEW terminals (no shortcuts)"
Write-Host ""
Write-Host "Run now: double-click Desktop 'Supa AI' - native app window opens (no browser)." -ForegroundColor Green
