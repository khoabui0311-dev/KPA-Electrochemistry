@echo off
setlocal
pushd "%~dp0"
py -3.12 -c "import sys; assert sys.version_info[:2] == (3,12)" >nul 2>nul
if errorlevel 1 (
  echo Python 3.12 is required for this Windows spike.
  echo Install or enable Python 3.12, then rerun launch.cmd.
  popd
  exit /b 1
)
py -3.12 server.py
set "EXIT_CODE=%ERRORLEVEL%"
popd
exit /b %EXIT_CODE%
