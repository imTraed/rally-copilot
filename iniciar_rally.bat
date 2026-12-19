@echo off
title Rally Copilot - GPS Off-Road
cd /d "%~dp0"
echo ========================================================
echo   Iniciando Rally Copilot (GPS Off-Road & Modo Fantasma)
echo ========================================================
"C:\Users\gayme\AppData\Local\Programs\Python\Python313\python.exe" app.py
if %ERRORLEVEL% NEQ 0 (
    python app.py
)
pause
