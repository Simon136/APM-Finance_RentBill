Param()
Write-Host '--- Legacy Script Cleanup Start ---'
$ErrorActionPreference = 'Continue'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $base
$jsDir = Join-Path $base 'js'
$remove = @(
  'bat-generator.js',
  'data-handler.js',
  'edit-manager.js',
  'emergency-fix.js',
  'iframe-protection.js',
  'main-controller.js',
  'navigation-manager.js',
  'original-api.js',
  'original-init.js',
  'original-interactions.js',
  'original-rendering.js',
  'original-timers.js',
  'original-utils.js',
  'pagination-debug.js',
  'pagination-manager.js',
  'pdf-debug-console.js',
  'pdf-debug.js',
  'pdf-lazy-loader.js',
  'pdf-loader-fix-clean.js',
  'pdf-loader-fix.js',
  'pdf-manager.js',
  'pdf-optimized-loader.js',
  'protection-verification.js',
  'render-engine.js',
  'timer-manager-backup.js',
  'timer-manager-new.js',
  'timer-manager.js'
)
$kept = @('api-config.js','env-config.js','msal-browser.min.js','pdf-optimization-config.js','user-input-manager.js')
Write-Host 'Base directory:' $base
Write-Host 'Files to remove (' $remove.Count '):'
$remove | ForEach-Object { Write-Host '  -' $_ }
$removed = @()
$missing = @()
foreach($f in $remove){
  $p = Join-Path $jsDir $f
  if(Test-Path $p){
    try { Remove-Item $p -Force; Write-Host '[Deleted]' $f -ForegroundColor Green; $removed += $f }
    catch { Write-Warning "Failed to delete $f : $_" }
  } else { $missing += $f; Write-Host '[Skip - not found]' $f -ForegroundColor Yellow }
}
# root keyword-selector.js
$rootKs = Join-Path $base 'keyword-selector.js'
if(Test-Path $rootKs){ Remove-Item $rootKs -Force; Write-Host '[Deleted] keyword-selector.js (root)' -ForegroundColor Green }
Write-Host '--- Summary ---'
Write-Host 'Removed :' ($removed -join ', ')
Write-Host 'Missing :' ($missing -join ', ')
Write-Host 'Kept    :' ($kept -join ', ')
Write-Host 'Remaining js dir files:'
Get-ChildItem $jsDir | Select-Object -ExpandProperty Name | Sort-Object | ForEach-Object { Write-Host '  *' $_ }
Write-Host '--- Legacy Script Cleanup Done ---'
