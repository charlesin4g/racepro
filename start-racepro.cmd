@echo off
setlocal
set "RACEPRO_TEST_SCHEMA="
if not exist "%~dp0backend\node_modules\pg\package.json" (
  echo PostgreSQL driver missing. Run npm --prefix backend ci
  pause
  exit /b 1
)
cd /d "%~dp0"
if exist ".runtime\node.exe" (
  ".runtime\node.exe" backend\server.mjs
) else (
  node backend\server.mjs
)
if errorlevel 1 pause

