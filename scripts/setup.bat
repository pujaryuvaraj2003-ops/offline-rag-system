@echo off
setlocal enabledelayedexpansion

echo ============================================================
echo   LocalMind - Offline Multimodal RAG AI Setup (Windows)
echo ============================================================
echo.

set "FORCE_INSTALL=0"
if /I "%~1"=="--force" set "FORCE_INSTALL=1"

set "ROOT_DIR=%~dp0.."
for %%I in ("%ROOT_DIR%") do set "ROOT_DIR=%%~fI"
set "BACKEND_DIR=%ROOT_DIR%\backend"
set "FRONTEND_DIR=%ROOT_DIR%\frontend"

echo [1/5] Checking Python installation...
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python is not installed or not on PATH.
    echo Install Python 3.10+ from https://www.python.org/downloads/
    exit /b 1
)
python --version

echo.
echo [2/5] Checking Node.js and npm...
node --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not on PATH.
    echo Install Node.js 18+ from https://nodejs.org/
    exit /b 1
)
node --version
call npm --version
if errorlevel 1 (
    echo [ERROR] npm is not available on PATH.
    exit /b 1
)

echo.
echo [3/5] Checking Backend Python Virtual Environment...
if not exist "%BACKEND_DIR%\venv\Scripts\python.exe" (
    echo Creating virtual environment in backend\venv...
    python -m venv "%BACKEND_DIR%\venv"
    if errorlevel 1 (
        echo [ERROR] Failed to create Python virtual environment.
        exit /b 1
    )
    set "FORCE_INSTALL=1"
) else (
    echo Existing virtual environment found. Preserving existing setup and data.
)

if not exist "%BACKEND_DIR%\.env" (
    if exist "%BACKEND_DIR%\.env.example" (
        copy "%BACKEND_DIR%\.env.example" "%BACKEND_DIR%\.env" >nul
        echo Created backend\.env from .env.example
    )
)

set "NEED_PIP=0"
if "%FORCE_INSTALL%"=="1" (
    set "NEED_PIP=1"
) else (
    "%BACKEND_DIR%\venv\Scripts\python.exe" -c "import os,sys; [os.add_dll_directory(d) for d in (sys.prefix, os.path.join(sys.prefix,'Scripts')) if os.path.isdir(d)]; import fastapi,uvicorn,pydantic_settings,aiosqlite,httpx,chromadb,sentence_transformers,pymupdf,docx,bs4,PIL,pytesseract,faster_whisper,dotenv" >nul 2>&1
    if errorlevel 1 set "NEED_PIP=1"
)

if "%NEED_PIP%"=="1" (
    echo Installing backend Python dependencies...
    "%BACKEND_DIR%\venv\Scripts\python.exe" -m pip install --upgrade pip
    if errorlevel 1 (
        echo [ERROR] Failed to upgrade pip.
        exit /b 1
    )
    "%BACKEND_DIR%\venv\Scripts\pip.exe" install -r "%BACKEND_DIR%\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Failed to install Python dependencies.
        exit /b 1
    )
) else (
    echo Backend dependencies already installed ^(run with --force to reinstall^).
)

echo.
echo [4/5] Checking Frontend dependencies...
set "NEED_NPM=0"
if "%FORCE_INSTALL%"=="1" set "NEED_NPM=1"
if not exist "%FRONTEND_DIR%\node_modules\.bin\vite.cmd" set "NEED_NPM=1"

if "%NEED_NPM%"=="1" (
    echo Installing frontend npm dependencies...
    pushd "%FRONTEND_DIR%"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to install frontend dependencies.
        exit /b 1
    )
    popd
) else (
    echo Frontend dependencies already installed ^(run with --force to reinstall^).
)

echo.
echo [5/5] Checking Ollama local AI runtime...
where ollama >nul 2>&1
if errorlevel 1 (
    echo [WARNING] Ollama was not found on PATH.
    echo Download and install Ollama from https://ollama.com/download/windows
    echo Then run:
    echo   ollama pull llama3.2
    echo   ollama pull moondream    ^(optional, lightweight vision model^)
) else (
    ollama --version
    echo Checking installed Ollama models...
    ollama list
    if errorlevel 1 (
        echo [INFO] Ollama service may not be running yet. Start the Ollama app and run:
        echo   ollama pull llama3.2
        echo   ollama pull moondream
    )
)

echo.
echo ============================================================
echo   Setup complete! Run scripts\start.bat to launch LocalMind.
echo ============================================================
endlocal
