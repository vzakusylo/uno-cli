@echo off
rem Launcher for the scheduled 24h bot run.  Usage: run-bot.cmd <username>
rem Appends to logs\<username>.log so a scheduled task leaves a trail.
setlocal
cd /d "%~dp0"
if "%~1"=="" (
  echo usage: run-bot.cmd ^<username^>
  exit /b 1
)
if not exist logs mkdir logs
echo. >> "logs\%~1.log"
echo ==== started %date% %time% ==== >> "logs\%~1.log"
node uno.js --user %~1 --chrome --headless --bot --hours 24 --idle 1800 --players 4 >> "logs\%~1.log" 2>&1
echo ==== exited %date% %time% (code %errorlevel%) ==== >> "logs\%~1.log"
endlocal
