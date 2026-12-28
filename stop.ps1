<#
  stop.ps1 - stops Carousel Studio. Your projects are saved continuously, nothing is lost.
#>
$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot
$pidFile = Join-Path $PSScriptRoot '.run\server.pid'
if (-not (Test-Path $pidFile)) { Write-Host 'Carousel Studio is not running.' -ForegroundColor Yellow; exit 0 }
$appPid = [int](Get-Content $pidFile -Raw)
$proc = Get-Process -Id $appPid -ErrorAction SilentlyContinue
if ($proc -and $proc.ProcessName -eq 'node') { Stop-Process -Id $appPid -Force -Confirm:$false }
Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
Write-Host 'Carousel Studio stopped.' -ForegroundColor Green
