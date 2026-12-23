# Supa AI — Windows build script
# Usage: powershell -ExecutionPolicy Bypass -File packaging\windows\build-windows.ps1
# Output: dist\windows\supa-ai.exe, dist\windows\supa-ai-web.exe, dist\windows\installer\SupaAI-Setup-2.0.0.exe

$ErrorActionPreference = "Stop"
$ROOT = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $ROOT

Write-Host "==> Building web server + CLI bundles..." -ForegroundColor Cyan
npm run build
npm run build:cli

Write-Host "==> Building single-file Windows EXEs (Node SEA)..." -ForegroundColor Cyan
node packaging\windows\build-exe.mjs

# Optional: build Inno Setup installer (requires Inno Setup 6 installed)
$iscc = Get-Command iscc -ErrorAction SilentlyContinue
if ($iscc) {
    Write-Host "==> Building Inno Setup installer..." -ForegroundColor Cyan
    & iscc packaging\windows\supa-ai.iss
    Write-Host "    Installer: dist\windows\installer\SupaAI-Setup-2.0.0.exe" -ForegroundColor Green
} else {
    Write-Host "==> Inno Setup not found — skipping installer. EXEs are ready in dist\windows\" -ForegroundColor Yellow
    Write-Host "    Install Inno Setup 6 from https://jrsoftware.org/isdl.php to build the installer." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "==> Done! Artifacts:" -ForegroundColor Green
Get-ChildItem dist\windows\*.exe | ForEach-Object { Write-Host "    $($_.Name) ($([math]::Round($_.Length/1MB,1)) MB)" }
if (Test-Path dist\windows\installer) {
    Get-ChildItem dist\windows\installer\*.exe | ForEach-Object { Write-Host "    installer\$($_.Name) ($([math]::Round($_.Length/1MB,1)) MB)" }
}
Write-Host ""
Write-Host "Portable use:  dist\windows\supa-ai.exe          (CLI)" -ForegroundColor Cyan
Write-Host "               dist\windows\supa-ai-web.exe      (Web UI :3003)" -ForegroundColor Cyan
