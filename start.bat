@echo off
rem Double-click this file to start the whole project on Windows.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org
  echo Then close this window and double-click start.bat again.
  pause
  exit /b 1
)

if not exist "backend\node_modules" (
  echo First run: installing the backend packages...
  pushd backend
  call npm install
  if errorlevel 1 goto failed
  popd
)
if not exist "frontend\node_modules" (
  echo First run: installing the frontend packages...
  pushd frontend
  call npm install
  if errorlevel 1 goto failed
  popd
)

start "PS54 backend" /d "%~dp0backend" cmd /k npm start
start "PS54 frontend" /d "%~dp0frontend" cmd /k npm run dev -- --open
exit /b 0

:failed
echo The installation failed. Check your internet connection and try again.
pause
exit /b 1
