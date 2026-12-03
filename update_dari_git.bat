@echo off
setlocal EnableExtensions
chcp 65001 >nul
title LabelCheck - Update Aman dari GitHub

cd /d "%~dp0"

echo ============================================================
echo   LabelCheck - Update Aman dari GitHub (Anti DB Corrupt)
echo ============================================================
echo.

:: 1. Hentikan server lama agar file SQLite tidak terkunci
echo [1/4] Menghentikan server LabelCheck lama di port 5178/5180...
for /f "tokens=2,4,5" %%a in ('netstat -ano -p TCP 2^>nul') do (
  if /i "%%b"=="LISTENING" call :stopOldServer "%%a" "%%c"
)

:: 2. Backup DB lokal & hapus file -wal/-shm agar tidak bentrok dengan git pull
echo [2/4] Mencadangkan database lokal dan membersihkan file WAL...
if not exist "storage\backups" mkdir "storage\backups"
if exist "storage\labelcheck.db" (
  node -e "try{const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('storage/labelcheck.db');d.exec('PRAGMA wal_checkpoint(TRUNCATE);');d.close();}catch(e){}" >nul 2>&1
  for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "TS=%%t"
  copy /Y "storage\labelcheck.db" "storage\backups\labelcheck_before_pull_%TS%.db" >nul
  echo       Backup tersimpan di storage\backups\labelcheck_before_pull_%TS%.db
)
if exist "storage\labelcheck.db-wal" del /F /Q "storage\labelcheck.db-wal"
if exist "storage\labelcheck.db-shm" del /F /Q "storage\labelcheck.db-shm"

:: 3. Pilih apakah mempertahankan data lokal atau menyamakan penuh dengan GitHub
echo.
echo [3/4] Mengambil pembaruan terbaru dari GitHub...
choice /C YN /M "Pertahankan data transaksi lokal komputer ini? (Y=Pertahankan DB Lokal, N=Ambil DB dari GitHub)"
if errorlevel 2 goto :takeGitDb

:keepLocalDb
copy /Y "storage\labelcheck.db" "storage\backups\_keep_local.db" >nul 2>&1
git checkout -- storage/labelcheck.db >nul 2>&1
git pull origin main
if exist "storage\backups\_keep_local.db" (
  copy /Y "storage\backups\_keep_local.db" "storage\labelcheck.db" >nul
  del /F /Q "storage\backups\_keep_local.db" >nul 2>&1
)
goto :afterPull

:takeGitDb
git checkout -- storage/labelcheck.db >nul 2>&1
git pull origin main
goto :afterPull

:afterPull
if exist "storage\labelcheck.db-wal" del /F /Q "storage\labelcheck.db-wal"
if exist "storage\labelcheck.db-shm" del /F /Q "storage\labelcheck.db-shm"

echo.
echo [4/4] Menjalankan LabelCheck (migrasi skema database otomatis)...
call jalankan.bat
exit /b 0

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
if errorlevel 1 exit /b 0
taskkill /F /PID %OLD_PID% >nul 2>&1
exit /b 0
