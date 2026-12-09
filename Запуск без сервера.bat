@echo off
rem ==========================================================
rem  School layout - run WITHOUT a server.
rem  Opens index.html via file:// in Chrome or Edge with
rem  --allow-file-access-from-files so local modules, 3D
rem  models and textures are allowed to load.
rem  (Russian instructions: see README.md)
rem ==========================================================
set "HERE=%~dp0"
set "URL=file:///%HERE:\=/%index.html"
set "PROFILE=%TEMP%\maket_browser_profile"

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if exist "%CHROME%" goto runchrome
if exist "%EDGE%" goto runedge
echo Chrome or Edge was not found. Install Google Chrome,
echo or start the model with serve.bat instead.
pause
exit /b

:runchrome
start "" "%CHROME%" --allow-file-access-from-files --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check "%URL%"
exit /b

:runedge
start "" "%EDGE%" --allow-file-access-from-files --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check "%URL%"
exit /b