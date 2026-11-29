@echo off
rem haaland: hosts a table, plays whoever is seated, opens a new one, forever.
rem Pairs with run-mbappe.cmd, which keeps rejoining this table.
setlocal
cd /d "%~dp0"
if not exist logs mkdir logs
rem Keep one old log rather than growing forever on a month-long run.
for %%I in ("logs\haaland.log") do if %%~zI GTR 20000000 move /y "logs\haaland.log" "logs\haaland.old.log" >nul
echo. >> "logs\haaland.log"
echo ==== started %date% %time% ==== >> "logs\haaland.log"
node uno.js --user haaland --chrome --headless --bot --hours 720 --forever ^
  --idle 600 --format 1v1 --players 2 --color red >> "logs\haaland.log" 2>&1
echo ==== exited %date% %time% (code %errorlevel%) ==== >> "logs\haaland.log"
endlocal
