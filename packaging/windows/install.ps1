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
Copy-Item "$SRC\public" "$INSTALL_DIR\public" -Recurse -Force
Copy-Item "$ROOT\README.md" "$INSTALL_DIR\README.md" -Force -ErrorAction SilentlyContinue

# Copy the native desktop app (Electron) if it was built
$APP_SRC = Join-Path $ROOT "dist\app\SupaAI-win32-x64"
$APP_DST = Join-Path $INSTALL_DIR "SupaAI-App"
if (Test-Path "$APP_SRC\SupaAI.exe") {
    Write-Host "    Copying native desktop app (Electron)..." -ForegroundColor Cyan
    Remove-Item $APP_DST -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item $APP_SRC $APP_DST -Recurse -Force
}

# Add to user PATH
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$INSTALL_DIR*") {
    [Environment]::SetEnvironmentVariable("Path", "$userPath;$INSTALL_DIR", "User")
    Write-Host "    Added to user PATH" -ForegroundColor Green
    # Refresh current session PATH
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

# Start Menu shortcuts
$startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\SupaAI"
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null

# TUI CLI shortcut - opens in Windows Terminal
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut("$startMenu\Supa AI (CLI).lnk")
$sc.TargetPath = "wt.exe"
$sc.Arguments = "-d `"$INSTALL_DIR`" `"$INSTALL_DIR\supa-ai.exe`""
$sc.WorkingDirectory = $INSTALL_DIR
$sc.Description = "Supa AI - Standalone TUI Coding Agent"
$sc.Save()

# Web UI shortcut
$sc2 = $ws.CreateShortcut("$startMenu\Supa AI Web UI.lnk")
$sc2.TargetPath = "$INSTALL_DIR\supa-ai-web.exe"
$sc2.WorkingDirectory = $INSTALL_DIR
$sc2.Description = "Supa AI Web UI on http://localhost:3003"
$sc2.Save()

# Native desktop app shortcut (Electron - the main GUI app)
if (Test-Path "$APP_DST\SupaAI.exe") {
    $scApp = $ws.CreateShortcut("$startMenu\Supa AI.lnk")
    $scApp.TargetPath = "$APP_DST\SupaAI.exe"
    $scApp.WorkingDirectory = $APP_DST
    $scApp.Description = "Supa AI - Native desktop app (no browser)"
    $scApp.Save()

    $scDesk = $ws.CreateShortcut("$desktop\Supa AI.lnk")
    $scDesk.TargetPath = "$APP_DST\SupaAI.exe"
    $scDesk.WorkingDirectory = $APP_DST
    $scDesk.Description = "Supa AI - Native desktop app"
    $scDesk.Save()
}

# Desktop shortcuts
$desktop = Join-Path $env:USERPROFILE "Desktop"
if (-not (Test-Path $desktop)) { $desktop = [Environment]::GetFolderPath("Desktop") }
$sc3 = $ws.CreateShortcut("$desktop\Supa AI (CLI).lnk")
$sc3.TargetPath = "wt.exe"
$sc3.Arguments = "-d `"$INSTALL_DIR`" `"$INSTALL_DIR\supa-ai.exe`""
$sc3.WorkingDirectory = $INSTALL_DIR
$sc3.Save()

Write-Host ""
Write-Host "==> Installed successfully!" -ForegroundColor Green
Write-Host "    Location:     $INSTALL_DIR"
Write-Host "    Start Menu:   $startMenu"
Write-Host "    Desktop:      Supa AI (CLI).lnk"
Write-Host "    PATH:         supa-ai command available in NEW terminals"
Write-Host ""
Write-Host "Run now:"
Write-Host "    Supa AI.lnk        # 🖥️ NATIVE DESKTOP APP (double-click - no browser, like ChatGPT/Claude app)" -ForegroundColor Green
Write-Host "    supa-ai            # TUI coding agent (open a new terminal first)" -ForegroundColor Cyan
Write-Host "    supa-ai-web        # Web UI on http://localhost:3003" -ForegroundColor Cyan
