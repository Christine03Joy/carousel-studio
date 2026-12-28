<#
  setup.ps1 - installs Carousel Studio. Run once from this folder:  .\setup.ps1
  Afterwards add your API keys to the .env file (optional) and run .\start.ps1
#>
$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host 'Node.js is not installed. Install the LTS version from https://nodejs.org (or: winget install OpenJS.NodeJS.LTS), then run this again.' -ForegroundColor Red
  exit 1
}
$major = [int]((node --version).Trim().TrimStart('v').Split('.')[0])
if ($major -lt 24) { Write-Host "Node.js 24 or newer is required (found $(node --version))." -ForegroundColor Red; exit 1 }
Write-Host "Node.js $(node --version) found. Python is not needed." -ForegroundColor Green

Write-Host "`nInstalling dependencies..." -ForegroundColor Cyan
npm install --no-fund --no-audit
if ($LASTEXITCODE -ne 0) { Write-Host 'npm install failed. Check your internet connection and try again.' -ForegroundColor Red; exit 1 }

$envPath = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path $envPath)) {
  Copy-Item (Join-Path $PSScriptRoot '.env.example') $envPath
  Write-Host 'Created the .env settings file.' -ForegroundColor Green
}

Write-Host "`nBuilding the interface..." -ForegroundColor Cyan
npm run build | Out-Host
if ($LASTEXITCODE -ne 0) { Write-Host 'Build failed.' -ForegroundColor Red; exit 1 }

Write-Host "`nSetup complete." -ForegroundColor Green
Write-Host 'Optional: open .env in Notepad and add ANTHROPIC_API_KEY (Claude) and OPENAI_API_KEY (AI images).'
Write-Host 'Then start the app with: .\start.ps1'
