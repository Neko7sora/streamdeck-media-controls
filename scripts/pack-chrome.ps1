param([switch]$Release)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location -LiteralPath $taskRoot
try {
  & npm.cmd run locales:check
  if ($LASTEXITCODE -ne 0) { throw 'Localization check failed' }
  & npm.cmd run chrome:check
  if ($LASTEXITCODE -ne 0) { throw 'Chrome syntax check failed' }
  if ($Release) { & npm.cmd run chrome:release:check }
  else { & npm.cmd run chrome:store:check }
  if ($LASTEXITCODE -ne 0) { throw 'Chrome store check failed' }
  $taskVersion = (Get-Content -LiteralPath 'app/chrome-extension/manifest.json' -Raw | ConvertFrom-Json).version
  $taskFiles = @(Get-ChildItem -LiteralPath (Join-Path $taskRoot 'app/chrome-extension') -Force | ForEach-Object { $_.FullName })
  $taskFiles += @('LICENSE', 'LICENSE-MIT', 'LICENSE-APACHE') | ForEach-Object { Join-Path $taskRoot $_ }
  $taskDist = [IO.Directory]::CreateDirectory((Join-Path $taskRoot 'dist'))
  $taskOutput = Join-Path $taskDist.FullName "media-bridge-$taskVersion.zip"
  Compress-Archive -LiteralPath $taskFiles -DestinationPath $taskOutput -Force
  Write-Host "Chrome review ZIP: $taskOutput"
  Write-Host 'Complete docs/chrome-program-policies.md and device/dashboard checks before submitting. Local checks do not certify compliance.'
} finally { Pop-Location }
