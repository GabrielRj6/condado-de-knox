@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Condado de Knox - Servidor Local (ZeroTier / LAN)
if not defined PORT set "PORT=3000"
call npm ls --depth=0 >nul 2>&1
if errorlevel 1 (
  call npm ci
  if errorlevel 1 goto :erro
)
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\configurar-zerotier.ps1"
if errorlevel 1 echo Aviso: confira o ZeroTier e o Firewall se seus amigos nao conseguirem entrar.

echo ============================================================
echo   CONDADO DE KNOX - SERVIDOR LOCAL (PORTA %PORT%)
echo ============================================================
echo.

set "ZT_IP="
set "LAN_IP="

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$zt = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceAlias -match 'ZeroTier' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1 -ExpandProperty IPAddress; if (-not $zt) { $zt = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -like '10.147.*' } | Select-Object -First 1 -ExpandProperty IPAddress }; if ($zt) { Write-Output $zt }"`) do set "ZT_IP=%%I"
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$lan = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'ZeroTier|vEthernet|Loopback' } | Select-Object -First 1 -ExpandProperty IPAddress; if ($lan) { Write-Output $lan }"`) do set "LAN_IP=%%I"

echo   Acesso local:      http://localhost:%PORT%
if defined ZT_IP echo   Link ZeroTier:     http://!ZT_IP!:%PORT%
if defined LAN_IP echo   Link Rede Local:   http://!LAN_IP!:%PORT%
echo.
echo   Mantenha esta janela aberta enquanto joga.
echo ============================================================
echo   Aguardando servidor ficar pronto na porta %PORT% antes de abrir o navegador...
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$proto = if ((Test-Path '%~dp0certs\cert.pem') -and (Test-Path '%~dp0certs\key.pem')) { 'https' } else { 'http' }; $url = ('{0}://localhost:{1}' -f $proto, %PORT%); for ($i = 0; $i -lt 100; $i++) { try { $tcp = New-Object System.Net.Sockets.TcpClient('127.0.0.1', [int]%PORT%); $tcp.Close(); Start-Sleep -Milliseconds 250; Start-Process $url; break } catch { Start-Sleep -Milliseconds 300 } }"
node server.mjs
:erro
pause

