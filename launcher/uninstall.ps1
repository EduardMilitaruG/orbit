# Removes the shortcuts and the startup entry created by install.ps1 (leaves the app and your data).
$paths = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Orbit.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Orbit.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Startup')) 'Orbit (background).lnk')
)
foreach ($p in $paths) { if (Test-Path $p) { Remove-Item $p; Write-Host "Removed $p" } }
