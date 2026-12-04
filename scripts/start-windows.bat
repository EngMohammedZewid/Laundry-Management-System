@echo off
rem Starts the laundry system (production build) on port 3000.
rem Put a shortcut to this file in shell:startup to run it when Windows starts.
cd /d "%~dp0.."
title Laundry Management System
call npm start -- -p 3000
pause
