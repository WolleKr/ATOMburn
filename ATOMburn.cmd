@echo off
setlocal
cd /d "%~dp0"
title ATOMburn

set "ATOM_NODE_BIN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
set "ATOM_PNPM_BIN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\bin\fallback"
where node.exe >nul 2>&1 || if exist "%ATOM_NODE_BIN%\node.exe" set "PATH=%ATOM_NODE_BIN%;%PATH%"
where pnpm.cmd >nul 2>&1 || if exist "%ATOM_PNPM_BIN%\pnpm.cmd" set "PATH=%ATOM_PNPM_BIN%;%PATH%"
where pnpm.cmd >nul 2>&1 || goto :prerequisites
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :prerequisites

if not exist "node_modules\.bin\electron-vite.cmd" (
  call pnpm.cmd install --frozen-lockfile
  if errorlevel 1 goto :failed
)
call pnpm.cmd build
if errorlevel 1 goto :failed
call pnpm.cmd ensure:electron
if errorlevel 1 goto :failed
call pnpm.cmd exec electron .
if errorlevel 1 goto :failed
exit /b 0

:prerequisites
echo ATOMburn benoetigt Node.js 24 oder neuer und pnpm 11.
pause
exit /b 1

:failed
echo ATOMburn konnte nicht gestartet werden.
pause
exit /b 1
