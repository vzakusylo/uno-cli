@echo off
rem mbappe: keeps joining haaland's table and playing it out, forever.
rem Start run-haaland.cmd first; this one waits and retries if no table is up.
setlocal
cd /d "%~dp0"
if not exist logs mkdir logs
rem Keep one old log rather than growing forever on a month-long run.
for %%I in ("logs\mbappe.log") do if %%~zI GTR 20000000 move /y "logs\mbappe.log" "logs\mbappe.old.log" >nul
echo. >> "logs\mbappe.log"
echo ==== started %date% %time% ==== >> "logs\mbappe.log"
node uno.js --user mbappe --chrome --headless --bot --hours 720 --forever ^
  --join haaland --idle 600 --color blue >> "logs\mbappe.log" 2>&1
echo ==== exited %date% %time% (code %errorlevel%) ==== >> "logs\mbappe.log"
endlocal
