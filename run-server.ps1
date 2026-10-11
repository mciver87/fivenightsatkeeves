# Runs the LAN server, and starts it again whenever an auto-update changes the server itself
# (serve.ps1 exits with code 3 when that happens).
while ($true) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'serve.ps1')
  if ($LASTEXITCODE -ne 3) { break }
  Start-Sleep -Seconds 1
}
