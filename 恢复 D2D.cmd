@echo off
where node.exe >nul 2>nul
if errorlevel 1 (
  powershell.exe -NoProfile -WindowStyle Hidden -Command "Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show('D2D requires the installed Windows Node.js 24 runtime.','D2D Hub')"
  exit /b 1
)
node.exe --preserve-symlinks-main "%~dp0desktop-launch.mjs" --recovery