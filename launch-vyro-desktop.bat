@echo off
cd /d "%~dp0"

if not exist "node_modules" (
  call npm.cmd install
)

if not exist "dist\index.html" (
  call npm.cmd run build:renderer
) else (
  powershell -NoProfile -Command "$dist=(Get-Item 'dist\index.html').LastWriteTimeUtc; $src=(Get-ChildItem 'src' -Recurse -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc; if($src -gt $dist){ exit 10 }"
  if errorlevel 10 call npm.cmd run build:renderer
)

if not exist "dist-electron\electron\main.js" (
  call npm.cmd run build:main
) else (
  powershell -NoProfile -Command "$main=(Get-Item 'dist-electron\electron\main.js').LastWriteTimeUtc; $src=(Get-ChildItem 'electron' -Recurse -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).LastWriteTimeUtc; if($src -gt $main){ exit 10 }"
  if errorlevel 10 call npm.cmd run build:main
)

start "" ".\node_modules\.bin\electron.cmd" .
