@echo off
setlocal
title E-Baligya server
cd /d "%~dp0"
set "APP_DIR=%~dp0"

where npm >nul 2>nul || (
    echo Node.js was not found. Install it from https://nodejs.org and run this again.
    pause
    exit /b 1
)

rem Opens the site if this folder's servers are already up, and refuses to start while
rem something else holds one of their ports.
powershell -NoProfile -Command ^
    "$ids = Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' | Where-Object { $_.CommandLine -like '*vite.js*' -and $_.CommandLine.IndexOf($env:APP_DIR, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | ForEach-Object ProcessId;" ^
    "$listening = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue);" ^
    "$web = $listening | Where-Object { $ids -contains $_.OwningProcess } | Select-Object -First 1 -ExpandProperty LocalPort;" ^
    "if ($web -and $listening.LocalPort -contains 3001) { Write-Host ('E-Baligya is already running at http://localhost:' + $web); Start-Process ('http://localhost:' + $web); exit 10 }" ^
    "if ($web) { Write-Host 'The website is running but the API is not. Run stop.bat, then start.bat again.'; exit 11 }" ^
    "$busy = $listening | Where-Object { @(3001, 5173) -contains $_.LocalPort } | Select-Object -First 1;" ^
    "if ($busy) { Write-Host ('Port ' + $busy.LocalPort + ' is already used by ' + (Get-Process -Id $busy.OwningProcess).ProcessName + ' (PID ' + $busy.OwningProcess + '). Run stop.bat or close that program, then try again.'); exit 11 }"
if %errorlevel% equ 10 exit /b 0
if %errorlevel% equ 11 (
    pause
    exit /b 1
)

rem Reinstalls when dependencies are missing or package-lock.json changed since the last
rem install, such as after pulling an update.
powershell -NoProfile -Command ^
    "$installed = 'node_modules\.package-lock.json';" ^
    "$missing = @('node_modules\.bin\vite.cmd', 'node_modules\.bin\concurrently.cmd', $installed) | Where-Object { -not (Test-Path $_) };" ^
    "if ($missing -or (Get-Item 'package-lock.json').LastWriteTimeUtc -gt (Get-Item $installed -Force).LastWriteTimeUtc) { exit 10 }"
if %errorlevel% equ 10 (
    echo Installing dependencies, this can take a few minutes...
    call npm ci --no-fund --no-audit || goto :failed
)

if not exist ".env" (
    echo Creating .env with the local settings from .env.example.
    copy ".env.example" ".env" >nul || goto :failed
)

rem Adds the demo accounts and orders the first time. A seeded database is left as it is.
call npm run --silent seed:records -- --if-missing || echo Could not add the demo records, starting without them.

echo Starting E-Baligya. Run stop.bat or close this window to shut it down.
call npm run dev || goto :failed
exit /b 0

:failed
echo.
echo E-Baligya has stopped. If you did not run stop.bat, check the messages above for the cause.
pause
exit /b 1
