@echo off
title La Poule Qui Rit
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js n'est pas installe. Telechargez-le sur https://nodejs.org puis relancez ce fichier. & pause & exit /b)
if not exist config.json copy config.example.json config.json >nul
start "" http://localhost:3000
node server.js
pause
