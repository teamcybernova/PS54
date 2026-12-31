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
rem This package was added later, so an older installation also gets it.
if not exist "frontend\node_modules\qrcode-generator" (
  echo Installing the frontend packages...
  pushd frontend
  call npm install
  if errorlevel 1 goto failed
  popd
)

rem First run: create the handler (admin) login. Nothing is asked if there already is one.
pushd backend
call npm run --silent setup -- --if-missing
if errorlevel 1 goto nologin
popd

start "PS54 backend" /d "%~dp0backend" cmd /k npm start
start "PS54 frontend" /d "%~dp0frontend" cmd /k npm run dev -- --open
exit /b 0

:nologin
echo The handler login was not created. Double-click start.bat to try again.
pause
exit /b 1

:failed
echo The installation failed. Check your internet connection and try again.
pause
exit /b 1
