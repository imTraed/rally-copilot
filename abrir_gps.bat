@echo off
setlocal
title Rally Copilot - Mantener esta ventana abierta
cd /d "%~dp0"
echo Abre http://127.0.0.1:8060 en tu navegador.
echo Mantén esta ventana abierta mientras utilizas el GPS.
"C:\Users\gayme\AppData\Local\Programs\Python\Python313\python.exe" -X utf8 -m flask --app app run --host 0.0.0.0 --port 8060
pause
