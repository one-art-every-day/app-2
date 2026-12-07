@echo off
rem Starts Daily Art on your computer for testing. Double-click this file.
cd /d "%~dp0"
python --version >nul 2>&1
if errorlevel 1 (
  echo Python was not found. Install it from python.org/downloads, tick "Add Python to PATH", then try again.
  pause
  exit /b
)
echo.
echo Daily Art is starting at http://localhost:8000
echo Leave this window open while you test. Close it to stop.
echo.
start "" http://localhost:8000
python -m http.server 8000
