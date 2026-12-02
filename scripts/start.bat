@echo off
setlocal enabledelayedexpansion

echo ============================================================
echo   Starting LocalMind - Offline Multimodal RAG AI
echo ============================================================
echo.

set "OPEN_BROWSER=1"
if /I "%~1"=="--no-browser" set "OPEN_BROWSER=0"

set "ROOT_DIR=%~dp0.."
for %%I in ("%ROOT_DIR%") do set "ROOT_DIR=%%~fI"
set "BACKEND_DIR=%ROOT_DIR%\backend"
set "FRONTEND_DIR=%ROOT_DIR%\frontend"

if not exist "%BACKEND_DIR%\venv\Scripts\python.exe" (
    echo [ERROR] Backend virtual environment not found.
    echo Run scripts\setup.bat first.
    exit /b 1
)

if not exist "%FRONTEND_DIR%\node_modules\.bin\vite.cmd" (
    echo [ERROR] Frontend dependencies not found in frontend\node_modules.
    echo Run scripts\setup.bat first.
    exit /b 1
)

if not exist "%BACKEND_DIR%\.env" (
    if exist "%BACKEND_DIR%\.env.example" (
        copy "%BACKEND_DIR%\.env.example" "%BACKEND_DIR%\.env" >nul
        echo Created backend\.env from .env.example
    )
)

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue) { exit 10 }" >nul 2>&1
if errorlevel 10 (
    echo [INFO] Backend is already listening on http://127.0.0.1:8001
) else (
    echo Launching Backend ^(FastAPI + Uvicorn^) at http://127.0.0.1:8001 ...
    start "LocalMind Backend" /D "%BACKEND_DIR%" cmd /k "venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001"
)

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { exit 10 }" >nul 2>&1
if errorlevel 10 (
    echo [INFO] Frontend is already listening on http://127.0.0.1:5173
) else (
    echo Launching Frontend ^(Vite + React^) at http://127.0.0.1:5173 ...
    start "LocalMind Frontend" /D "%FRONTEND_DIR%" cmd /k "npm run dev"
)

echo.
echo Waiting for LocalMind services to become ready...
powershell -NoProfile -Command "$be=$false; $fe=$false; for($i=0; $i -lt 60; $i++){ if(-not $be){ try{ $r=Invoke-RestMethod -Uri 'http://127.0.0.1:8001/api/health' -TimeoutSec 2; if($r.backend.status -eq 'online'){ $be=$true } }catch{} }; if(-not $fe){ try{ $w=Invoke-WebRequest -Uri 'http://127.0.0.1:5173/' -UseBasicParsing -TimeoutSec 2; if($w.StatusCode -eq 200){ $fe=$true } }catch{} }; if($be -and $fe){ exit 0 }; Start-Sleep -Seconds 1 }; if(-not $be){ Write-Host '[ERROR] Backend did not respond at http://127.0.0.1:8001/api/health within 60s.' }; if(-not $fe){ Write-Host '[ERROR] Frontend did not respond at http://127.0.0.1:5173/ within 60s.' }; exit 1"
if errorlevel 1 (
    echo.
    echo [ERROR] One or more LocalMind services failed to start.
    echo Check the "LocalMind Backend" and "LocalMind Frontend" terminal windows or backend\logs\localmind.log.
    exit /b 1
)

echo.
echo LocalMind services are running:
echo   Frontend UI : http://127.0.0.1:5173
echo   Backend API : http://127.0.0.1:8001
echo   API Docs    : http://127.0.0.1:8001/docs
echo.

if "%OPEN_BROWSER%"=="1" (
    echo Opening http://127.0.0.1:5173 in your default browser...
    start "" "http://127.0.0.1:5173"
)

echo To stop LocalMind, close the "LocalMind Backend" and "LocalMind Frontend" terminal windows.
endlocal
