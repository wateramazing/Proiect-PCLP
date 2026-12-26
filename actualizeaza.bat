@echo off
rem Dublu click: descarca reducerile si actualizeaza site-ul.
cd /d "%~dp0"
call npm run sync
pause
