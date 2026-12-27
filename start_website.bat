@echo off
rem Double-click to start the resume screener. Close this window to stop it.
cd /d "%~dp0"
set UV_LINK_MODE=copy
uv run web/server.py
pause
