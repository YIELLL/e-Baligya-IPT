@echo off
setlocal
set "APP_DIR=%~dp0"

rem Stops only processes belonging to this folder, so other Node apps are left alone.
rem The API runs as "node --watch server/index.js" with no folder in its command line, so
rem it is recognised by the modules it has loaded from here. The start.bat window sorts
rem ahead of node.exe and takes its child processes with it.
powershell -NoProfile -Command ^
    "function Test-InFolder($text) { $text -and $text.IndexOf($env:APP_DIR, [StringComparison]::OrdinalIgnoreCase) -ge 0 }" ^
    "$all = @(Get-CimInstance Win32_Process | Where-Object CommandLine);" ^
    "$web = @($all | Where-Object { ($_.Name -eq 'cmd.exe' -and (Test-InFolder $_.CommandLine) -and $_.CommandLine -like '*start.bat*') -or ($_.Name -eq 'node.exe' -and (Test-InFolder $_.CommandLine) -and $_.CommandLine -match 'vite\.js|concurrently\.js') });" ^
    "$api = @($all | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server[\\/]index\.js' } | Where-Object { (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).Modules | Where-Object { Test-InFolder $_.FileName } });" ^
    "$watchers = @($all | Where-Object { $_.CommandLine -match '--watch +server[\\/]index\.js' -and $api.ParentProcessId -contains $_.ProcessId });" ^
    "$found = @($web | Sort-Object Name) + $watchers + $api;" ^
    "if (-not $found) { Write-Host 'E-Baligya is not running.'; exit }" ^
    "foreach ($process in $found) { taskkill /PID $process.ProcessId /T /F 2>$null | Out-Null }" ^
    "Write-Host 'E-Baligya stopped.'"

rem Leaves the result on screen briefly. timeout fails when input is redirected, so ignore that.
timeout /t 3 >nul 2>nul
exit /b 0
