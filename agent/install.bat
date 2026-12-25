@echo off
rem 一键安装: 依赖 + 开机自启 + 启动
cd /d "%~dp0"
python -m pip install -q hidapi
set STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
> "%STARTUP%\hi75-agent.vbs" echo CreateObject("WScript.Shell").Run "pythonw ""%~dp0agentd.py""", 0, False
call start.bat
