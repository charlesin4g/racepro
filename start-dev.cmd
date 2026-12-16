@echo off
setlocal
cd /d "%~dp0"

if not exist "backend\node_modules\pg\package.json" (
  echo Installing backend dependencies...
  call npm --prefix backend ci || exit /b 1
)
if not exist "frontend\node_modules\vite\package.json" (
  echo Installing frontend dependencies...
  call npm --prefix frontend ci || exit /b 1
)

start "RacePro API (8787)" cmd /c "cd /d %~dp0backend && npm start"
start "RacePro Frontend (5173)" cmd /c "cd /d %~dp0frontend && npm run dev -- --host 127.0.0.1"
start "RacePro Admin (5174)" cmd /c "cd /d %~dp0frontend && npm run dev:admin -- --host 127.0.0.1"

echo Started:
echo   API      http://127.0.0.1:8787/
echo   Frontend http://127.0.0.1:5173/
echo   Admin    http://127.0.0.1:5174/admin/
