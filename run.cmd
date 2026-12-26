@echo off
rem Double-click to start KPA Electrochemistry (needs Python 3.8 or newer).
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 run.py %*
  goto done
)
where python >nul 2>nul
if not errorlevel 1 (
  python run.py %*
  goto done
)
echo Python 3 was not found. Install it from https://www.python.org/downloads/ and start again.
pause
exit /b 1
:done
if errorlevel 1 pause
