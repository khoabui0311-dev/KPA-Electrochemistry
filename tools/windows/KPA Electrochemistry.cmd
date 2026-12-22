@echo off
rem Double-click to start KPA Electrochemistry. Nothing needs to be installed.
if not exist "%~dp0runtime\python.exe" (
  echo The folder is not complete. Right-click the zip file, choose "Extract All", and start this file from the extracted folder.
  pause
  exit /b 1
)
"%~dp0runtime\python.exe" -B "%~dp0run.py" %*
if errorlevel 1 pause
