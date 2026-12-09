@echo off
setlocal
rem ==========================================================
rem  Play from a PHONE or a tablet.
rem  Starts the local server for your Wi-Fi network and shows
rem  the address to open in the phone browser.
rem  The phone must use the SAME Wi-Fi as this computer.
rem ==========================================================
set "HERE=%~dp0"
set "IP=192.168.x.x"
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=1" %%b in ("%%a") do set "IP=%%b"
echo.
echo   ======================================================
echo    PLAY FROM YOUR PHONE  (same Wi-Fi network)
echo.
echo        http://%IP%:8766/
echo.
echo    Keep this window open while playing.
echo    Windows Firewall may ask about Python on first start -
echo    allow access for private networks.
echo   ======================================================
echo.
start "" "http://localhost:8766/"
python -m http.server 8766 --bind 0.0.0.0 --directory "%HERE:~0,-1%"
endlocal