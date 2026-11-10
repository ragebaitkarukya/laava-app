@echo off
rem Starts AskLaava as a desktop overlay (development build, with live reload).
rem Needs the local FreeLLMAPI proxy running on 127.0.0.1:31415.
rem Summon it with Alt+Space; quit from its tray icon.
cd /d "%~dp0"
call pnpm tauri dev
