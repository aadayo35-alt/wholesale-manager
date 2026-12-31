<#
.SYNOPSIS
    Registers Wholesale Manager as a Windows service that starts automatically.

.DESCRIPTION
    Installs the Node.js based API server as a Windows service using
    NSSM (Non-Sucking Service Manager), so the shop computer starts serving
    automatically after a power cut or reboot.

    NSSM must be installed first (https://nssm.cc/download).

.PARAMETER ServiceName
    Name of the Windows service. Defaults to "WholesaleManager".

.PARAMETER AppDirectory
    Folder containing the built application (the folder with package.json).

.PARAMETER Port
    Port the API listens on.
#>
[CmdletBinding()]
param(
    [string]$ServiceName = 'WholesaleManager',
    [string]$AppDirectory = 'C:\WholesaleManager',
    [string]$NssmPath = 'C:\Program Files\nssm-2.24\win64\nssm.exe',
    [string]$BunPath = 'C:\Users\Public\wholesale-manager\bun.exe',
    [string]$Port = '3000',
    [string]$DisplayName = 'Wholesale Manager Server'
)

$ErrorActionPreference = 'Stop'

Write-Host '== Wholesale Manager - service installation ==' -ForegroundColor Cyan

if (-not (Test-Path $NssmPath)) {
    Write-Host "NSSM not found at $NssmPath" -ForegroundColor Yellow
    Write-Host 'Download NSSM from https://nssm.cc/download and re-run with -NssmPath.' -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $AppDirectory)) {
    Write-Host "Application directory $AppDirectory does not exist." -ForegroundColor Yellow
    exit 1
}

Write-Host "Installing service '$ServiceName'..."
& $NssmPath install $ServiceName "$BunPath" "run start"
& $NssmPath set $ServiceName DisplayName $DisplayName
& $NssmPath set $ServiceName Description "Wholesale Manager local business server (API + database access)"
& $NssmPath set $ServiceName AppDirectory $AppDirectory
& $NssmPath set $ServiceName Start SERVICE_AUTO_START
& $NssmPath set $ServiceName AppStdout (Join-Path $AppDirectory 'logs\service-out.log')
& $NssmPath set $ServiceName AppStderr (Join-Path $AppDirectory 'logs\service-err.log')
& $NssmPath set $ServiceName AppRotateFiles 1
& $NssmPath set $ServiceName AppRotateBytes 10485760
& $NssmPath set $ServiceName AppExit Default Restart
& $NssmPath set $ServiceName AppRestartDelay 5000

Write-Host 'Starting service...'
& $NssmPath start $ServiceName

Write-Host ''
Write-Host "Service '$ServiceName' installed and started." -ForegroundColor Green
Write-Host "Health check: http://127.0.0.1:$Port/api/v1/health"
