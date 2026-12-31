<#
.SYNOPSIS
    Checks that a Wholesale Manager installation is healthy.

.DESCRIPTION
    The check answers three questions:

      1. Does the API answer the health check?
      2. Does the API answer on the local network (so the phones can reach it)?
      3. Is the database reachable from the local network? It must **not** be.

    The check is safe to run at any time and changes nothing.

.PARAMETER ServerAddress
    The address of the shop computer. Defaults to the local addresses of this
    computer, so the check can also be run on the shop computer itself.

.PARAMETER Port
    The API port. Defaults to the port of the installation.

.PARAMETER UseHttps
    Use HTTPS instead of HTTP. The local certificate is self signed, so it is
    accepted for this check only.
#>
[CmdletBinding()]
param(
    [string]$ServerAddress,
    [int]$Port = 0,
    [switch]$UseHttps
)

$ErrorActionPreference = 'Continue'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

if (-not $Port) {
    $configured = Get-AppEnv 'PORT'
    if ($configured) { $Port = [int]$configured } else { $Port = $script:AppPort }
}

if (-not $ServerAddress) {
    $local = Get-LocalIPv4Address
    if (-not $local) { $local = '127.0.0.1' }
    $ServerAddress = $local
}

if (-not $UseHttps) {
    $UseHttps = (Get-AppEnv 'COOKIE_SECURE') -eq 'true'
}

$scheme = if ($UseHttps) { 'https' } else { 'http' }

Write-Host '== Wholesale Manager - installation check ==' -ForegroundColor Cyan
Write-Host "Target: ${scheme}://${ServerAddress}:$Port"
Write-Host ''

# The certificate of the shop is self signed, so it is accepted for this
# check only. The call never leaves the local network.
$previous = [System.Net.ServicePointManager]::ServerCertificateValidationCallback
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }

$problems = 0

try {
    Write-Host '[1/3] API health endpoint...'
    try {
        $response = Invoke-RestMethod -Uri "${scheme}://${ServerAddress}:$Port/api/v1/health" -TimeoutSec 10
        if ($response.status -eq 'ok') {
            Write-Host "      OK - service $($response.service), database $($response.checks.database.status)" -ForegroundColor Green
        }
        else {
            Write-Host "      WARNING - the service answered with status '$($response.status)'" -ForegroundColor Yellow
            Write-Host "               database: $($response.checks.database.message)" -ForegroundColor Yellow
        }
    }
    catch {
        Write-Host "      FAILED - $($_.Exception.Message)" -ForegroundColor Red
        $problems++
    }

    Write-Host '[2/3] The public shop configuration (proves the API answers on the network)...'
    try {
        $config = Invoke-RestMethod -Uri "${scheme}://${ServerAddress}:$Port/api/v1/config" -TimeoutSec 10
        Write-Host "      OK - $($config.data.shop.name), $($config.data.shop.city)" -ForegroundColor Green
    }
    catch {
        Write-Host "      FAILED - $($_.Exception.Message)" -ForegroundColor Red
        $problems++
    }

    Write-Host '[3/3] The database must not be reachable from the network...'
    $test = Test-NetConnection -ComputerName $ServerAddress -Port $script:DbPort -WarningAction SilentlyContinue
    if ($test.TcpTestSucceeded) {
        Write-Host "      SECURITY PROBLEM - port $($script:DbPort) is reachable from this device." -ForegroundColor Red
        Write-Host '      Bind PostgreSQL to 127.0.0.1 only (see docs/database.md).' -ForegroundColor Red
        $problems++
    }
    else {
        Write-Host "      OK - port $($script:DbPort) is not reachable from the network" -ForegroundColor Green
    }
}
finally {
    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $previous
}

Write-Host ''
if ($problems -gt 0) {
    Write-Host "$problems problem(s) were found. See the logs in $script:LogDir" -ForegroundColor Red
    exit 1
}
Write-Host 'Everything is fine.' -ForegroundColor Green
