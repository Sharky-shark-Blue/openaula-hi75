@echo off
cd /d "%~dp0"
curl -s -m 1 http://127.0.0.1:7575/quit >nul 2>&1
timeout /t 1 /nobreak >nul
start "" pythonw agentd.py
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:7575/
