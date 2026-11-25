@echo off
setlocal EnableExtensions
chcp 65001 >nul
title LabelCheck - Sistem Verifikasi Hangtag dan Care Label

:: Pindah ke folder tempat file ini berada
cd /d "%~dp0"

echo ============================================================
echo   LabelCheck - Sistem Verifikasi Hangtag dan Care Label
echo   Frontend PWA + Backend REST API + Database SQLite
echo ============================================================
echo.

:: 1. Periksa Node.js
echo [1/3] Memeriksa Node.js...
set "NODE_VER="
for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VER=%%v"
if not defined NODE_VER (
  echo.
  echo [ERROR] Node.js tidak terdeteksi di komputer ini.
  echo Silakan pasang Node.js versi 22 ke atas dari https://nodejs.org/
  echo.
  pause
  exit /b 1
)
echo       Node.js terdeteksi: %NODE_VER%
echo.

:: 2. Hentikan HANYA server LabelCheck lama (node.exe) di port 5178 / 5180.
::    Proses lain (explorer.exe, browser, dll.) TIDAK akan pernah disentuh.
echo [2/3] Memeriksa server LabelCheck lama di port 5178 dan 5180...
for /f "tokens=2,4,5" %%a in ('netstat -ano -p TCP 2^>nul') do (
  if /i "%%b"=="LISTENING" call :stopOldServer "%%a" "%%c"
)
echo       Selesai.
echo.

:: 3. Jalankan server (browser dibuka otomatis oleh serve.js di port yang benar)
echo [3/3] Menjalankan server LabelCheck...
echo.
echo ============================================================
echo   Browser akan terbuka otomatis setelah server siap.
echo   Bersihkan cache lama: http://localhost:5178/bersihkan
echo   Tekan [Ctrl + C] atau tutup jendela ini untuk berhenti.
echo ============================================================
echo.

set "LABELCHECK_OPEN_BROWSER=1"
node serve.js
if errorlevel 1 (
  echo.
  echo [PERINGATAN] Server berhenti dengan kode error %errorlevel%.
)
pause
exit /b 0

:: ------------------------------------------------------------
:: Subrutin: matikan PID hanya jika alamat lokal berakhir :5178/:5180
:: DAN prosesnya adalah node.exe
:: ------------------------------------------------------------
:stopOldServer
set "LOCAL_ADDR=%~1"
set "OLD_PID=%~2"
if "%OLD_PID%"=="" exit /b 0
if "%OLD_PID%"=="0" exit /b 0
set "PORT_OK="
if "%LOCAL_ADDR:~-5%"==":5178" set "PORT_OK=1"
if "%LOCAL_ADDR:~-5%"==":5180" set "PORT_OK=1"
if not defined PORT_OK exit /b 0
tasklist /FI "PID eq %OLD_PID%" /NH 2>nul | find /I "node.exe" >nul
if errorlevel 1 (
  echo       Port %LOCAL_ADDR% dipakai program lain ^(PID %OLD_PID%^), dibiarkan.
  exit /b 0
)
echo       Menghentikan server LabelCheck lama ^(node.exe PID %OLD_PID%^)...
taskkill /F /PID %OLD_PID% >nul 2>&1
exit /b 0
