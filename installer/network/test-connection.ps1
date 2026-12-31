<#
.SYNOPSIS
    Checks that the shop server is reachable from another device on the Wi-Fi.

.PARAMETER ServerAddress
    IP address of the shop computer.

.PARAMETER Port
    API port, defaults to 3000.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ServerAddress,
    [int]$Port = 3000
)

$ErrorActionPreference = 'Continue'

Write-Host '== Wholesale Manager - connection check ==' -ForegroundColor Cyan
Write-Host "Target: $ServerAddress`:$Port"
Write-Host ''

# 1. API health endpoint
Write-Host '[1/3] API health endpoint...'
try {
    $response = Invoke-RestMethod -Uri "http://$ServerAddress`:$Port/api/v1/health" -TimeoutSec 10
    if ($response.status -eq 'ok') {
        Write-Host "      OK - service $($response.service), database $($response.checks.database.status)" -ForegroundColor Green
    }
    else {
        Write-Host "      WARNING - service responded with status '$($response.status)'" -ForegroundColor Yellow
        Write-Host "               database: $($response.checks.database.message)" -ForegroundColor Yellow
    }
}
catch {
    Write-Host "      FAILED - $($_.Exception.Message)" -ForegroundColor Red
}

# 2. Shop configuration (public endpoint, proves the API answers on the LAN)
Write-Host '[2/3] Public shop configuration...'
try {
    $config = Invoke-RestMethod -Uri "http://$ServerAddress`:$Port/api/v1/config" -TimeoutSec 10
    Write-Host "      OK - $($config.data.shop.name), $($config.data.shop.city)" -ForegroundColor Green
}
catch {
    Write-Host "      FAILED - $($_.Exception.Message)" -ForegroundColor Red
}

# 3. Database must NOT be reachable from the LAN
Write-Host '[3/3] PostgreSQL exposure check (must be blocked)...'
$dbPort = 5432
$test = Test-NetConnection -ComputerName $ServerAddress -Port $dbPort -WarningAction SilentlyContinue
if ($test.TcpTestSucceeded) {
    Write-Host "      SECURITY PROBLEM - port $dbPort is reachable from this device." -ForegroundColor Red
    Write-Host '      Bind PostgreSQL to 127.0.0.1 only (see docs/database.md).' -ForegroundColor Red
}
else {
    Write-Host "      OK - port $dbPort is not reachable from the LAN" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Done.'
