@echo off
setlocal EnableExtensions
title ATOMburn - Lokaler Test
cd /d "%~dp0"

rem Codex Desktop bundles Node outside the normal PATH. Use it only when needed.
set "ATOM_NODE_BIN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
set "ATOM_FALLBACK_BIN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\bin\fallback"

where node.exe >nul 2>&1
if errorlevel 1 (
  if exist "%ATOM_NODE_BIN%\node.exe" (
    set "PATH=%ATOM_NODE_BIN%;%ATOM_FALLBACK_BIN%;%PATH%"
  )
)

where node.exe >nul 2>&1
if errorlevel 1 goto :missing_node

node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto :unsupported_node

where pnpm.cmd >nul 2>&1
if errorlevel 1 if exist "%ATOM_FALLBACK_BIN%\pnpm.cmd" set "PATH=%ATOM_FALLBACK_BIN%;%PATH%"
where pnpm.cmd >nul 2>&1
if errorlevel 1 goto :missing_pnpm

if not exist "package.json" goto :wrong_folder
call :ensure_dependencies
if errorlevel 1 goto :dependency_failure

:menu
cls
echo ============================================================
echo                    ATOMburn - Lokaler Test
echo ============================================================
echo.
echo  Installierte Projektversion: ATOMburn 0.55.0.
echo  Simulator und Gate A bleiben hardwarelos. Reale Hardware wird nur
echo  nach ausdruecklicher Freigabe in den beaufsichtigten Dialogen verbunden.
echo.
echo  [1] App im Entwicklungsmodus starten
echo  [2] Produktionsbuild erstellen und starten
echo  [3] Vollstaendiges hardwareloses Gate A ausfuehren
echo  [4] Fokussierten Stabilitaetstest im Simulator ausfuehren
echo  [5] Beenden
echo.
set "ATOM_CHOICE="
set /p "ATOM_CHOICE=Auswahl [1-5]: "

if "%ATOM_CHOICE%"=="1" goto :dev
if "%ATOM_CHOICE%"=="2" goto :preview
if "%ATOM_CHOICE%"=="3" goto :gate
if "%ATOM_CHOICE%"=="4" goto :stability
if "%ATOM_CHOICE%"=="5" exit /b 0
goto :menu

:dev
cls
echo ATOMburn wird im Entwicklungsmodus gestartet...
echo Zum Beenden die App schliessen und danach Strg+C druecken.
echo.
call pnpm.cmd dev
set "ATOM_RESULT=%ERRORLEVEL%"
goto :result

:preview
cls
echo Projektabhaengigkeiten werden geprueft...
call :ensure_dependencies
if errorlevel 1 goto :preview_failed
echo Electron-Laufzeit wird geprueft...
call pnpm.cmd ensure:electron
if errorlevel 1 goto :preview_failed
echo Produktionsbuild wird erstellt...
echo.
call pnpm.cmd build
if errorlevel 1 goto :preview_failed
if not exist "out\main\index.js" goto :preview_failed
if not exist "out\preload\index.cjs" goto :preview_failed
if not exist "out\renderer\index.html" goto :preview_failed
echo.
echo Produktionsbuild wird gestartet...
call pnpm.cmd preview:direct
set "ATOM_RESULT=%ERRORLEVEL%"
goto :result

:preview_failed
set "ATOM_RESULT=%ERRORLEVEL%"
if "%ATOM_RESULT%"=="0" set "ATOM_RESULT=1"
goto :result

:gate
cls
echo Gate A wird vollstaendig ohne reale Hardware ausgefuehrt...
echo.
call pnpm.cmd gate:a
set "ATOM_RESULT=%ERRORLEVEL%"
goto :result

:stability
cls
echo Der fokussierte Stabilitaetstest laeuft vollstaendig im Simulator...
echo.
call pnpm.cmd test:stability
set "ATOM_RESULT=%ERRORLEVEL%"
goto :result

:result
echo.
if "%ATOM_RESULT%"=="0" (
  echo Vorgang erfolgreich beendet.
) else (
  echo Vorgang mit Fehlercode %ATOM_RESULT% beendet.
)
echo.
pause
goto :menu

:missing_node
echo FEHLER: Node.js wurde nicht gefunden.
echo Installiere Node.js 24 oder neuer und starte diese Datei erneut.
goto :fatal

:missing_pnpm
echo FEHLER: pnpm wurde nicht gefunden.
echo Installiere pnpm 11.16.0, zum Beispiel mit: corepack enable
goto :fatal

:unsupported_node
echo FEHLER: Node.js 24 oder neuer wird benoetigt.
echo Gefunden wurde:
node.exe --version
goto :fatal

:wrong_folder
echo FEHLER: package.json fehlt. Die CMD muss im ATOMburn-Projektstamm liegen.
goto :fatal

:missing_dependencies
echo FEHLER: Die Projektabhaengigkeiten konnten nicht repariert werden.
echo Oeffne PowerShell in diesem Ordner und fuehre einmal aus:
echo.
echo   pnpm install --frozen-lockfile --force
goto :fatal

:dependency_failure
goto :missing_dependencies

:ensure_dependencies
rem A marker file alone is not enough: pnpm can leave a corrupted package tree
rem behind after a store change. Verify the actual build tool import as well.
if not exist "node_modules\.modules.yaml" goto :repair_dependencies
if not exist "node_modules\.bin\electron-vite.cmd" goto :repair_dependencies
node.exe -e "import('electron-vite').then(()=>process.exit(0)).catch(()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 exit /b 0

:repair_dependencies
echo Abhaengigkeiten fehlen oder sind unvollstaendig. pnpm install wird ausgefuehrt...
call pnpm.cmd install --frozen-lockfile
call :validate_dependencies
if not errorlevel 1 exit /b 0

echo Der lokale pnpm-Store ist nicht konsistent. Reparatur wird erzwungen...
call pnpm.cmd install --frozen-lockfile --force
call :validate_dependencies
if not errorlevel 1 exit /b 0

echo pnpm-Store wird neu aufgebaut...
call pnpm.cmd fetch --force --frozen-lockfile
if errorlevel 1 exit /b 1
call pnpm.cmd install --frozen-lockfile
call :validate_dependencies
if not errorlevel 1 exit /b 0
exit /b 1

:validate_dependencies
if not exist "node_modules\.modules.yaml" exit /b 1
if not exist "node_modules\.bin\electron-vite.cmd" exit /b 1
node.exe -e "import('electron-vite').then(()=>process.exit(0)).catch(()=>process.exit(1))" >nul 2>&1
if errorlevel 1 exit /b 1
exit /b 0

:fatal
echo.
pause
exit /b 1
