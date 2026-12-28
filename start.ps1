<#
  start.ps1 - starts the Carousel Studio in the background and opens it in your browser.
  Options:
    -NoBrowser   don't open the browser
    -Rebuild     rebuild the interface before starting
#>
param(
  [switch]$NoBrowser,
  [switch]$Rebuild
)
$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

$runDir = Join-Path $PSScriptRoot '.run'
$pidFile = Join-Path $runDir 'server.pid'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null

# Read PORT from .env (default 5179)
$port$port = 5188
$envPath = Join-Path $PSScriptRoot '.env'
if (Test-Path $envPath) {
  $m = Select-String -Path $envPath -Pattern '^\s*PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
} else {
  Write-Host 'No .env file found. Run .\setup.ps1 first.' -ForegroundColor Yellow
  exit 1
}
$url = "http://localhost:$port"

if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules'))) {
  Write-Host 'Dependencies are missing. Run .\setup.ps1 first.' -ForegroundColor Yellow
  exit 1
}

# Already running?
if (Test-Path $pidFile) {
  $oldPid = [int](Get-Content $pidFile -Raw)
  $proc = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -eq 'node') {
    Write-Host "Already running at $url (process $oldPid)." -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process $url }
    exit 0
  }
  Remove-Item $pidFile -Force
}

# Build the interface if needed (missing, or sources changed since last build)
$distIndex = Join-Path $PSScriptRoot 'dist\index.html'
$needBuild = $Rebuild -or -not (Test-Path $distIndex)
if (-not $needBuild) {
  $builtAt = (Get-Item $distIndex).LastWriteTime
  $newest = Get-ChildItem -Path (Join-Path $PSScriptRoot 'client') -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($newest -and $newest.LastWriteTime -gt $builtAt) { $needBuild = $true }
}
if ($needBuild) {
  Write-Host 'Building the interface...' -ForegroundColor Cyan
  npm run build | Out-Host
  if ($LASTEXITCODE -ne 0) { Write-Host 'Build failed.' -ForegroundColor Red; exit 1 }
}

$logOut = Join-Path $runDir 'server.log'
$logErr = Join-Path $runDir 'server-error.log'
$nodeExe = (Get-Command node).Source
$proc = Start-Process -FilePath $nodeExe -ArgumentList 'server/index.ts' -WorkingDirectory $PSScriptRoot `
  -WindowStyle Hidden -RedirectStandardOutput $logOut -RedirectStandardError $logErr -PassThru
Set-Content -Path $pidFile -Value $proc.Id -Encoding ascii

# Wait until the server answers (max ~20 seconds)
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  if ($proc.HasExited) { break }
  try {
    # 127.0.0.1, not localhost: on Windows "localhost" tries IPv6 first and can be slow.
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/status" -UseBasicParsing -TimeoutSec 3
    if ($r.StatusCode -eq 200) { $ready = $true; break }
  } catch { }
}

if (-not $ready) {
  Write-Host 'The server did not start. Error log:' -ForegroundColor Red
  if (Test-Path $logErr) { Get-Content $logErr -Tail 20 | Out-Host }
  if (Test-Path $logOut) { Get-Content $logOut -Tail 20 | Out-Host }
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -Confirm:$false }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  exit 1
}

Get-Content $logOut -ErrorAction SilentlyContinue | Out-Host
Write-Host "`nCarousel Studio is running at $url" -ForegroundColor Green
if (-not $NoBrowser) { Start-Process $url }
