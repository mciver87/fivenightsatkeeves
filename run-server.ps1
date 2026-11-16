# Runs the LAN server and keeps it running:
# - starts it again whenever an auto-update changes the server itself (serve.ps1 exits with code 3 when that happens)
# - and if it ever stops by accident, it starts back up a few seconds later, so the game keeps loading for everyone.
# (Close this window to stop the server for real.)
try { [Console]::TreatControlCAsInput = $true } catch { } # (a stray Ctrl+C signal must not stop it; closing the window still does)
while ($true) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'serve.ps1')
  $code = $LASTEXITCODE
  if ($code -eq 3) { Start-Sleep -Seconds 1; continue }
  Write-Host ""
  Write-Host "  The server stopped (code $code). Starting it again in 5 seconds..." -ForegroundColor Yellow
  Start-Sleep -Seconds 5
}
