<#
.SYNOPSIS
    Configures the Windows Firewall for the shop computer.

.DESCRIPTION
    - Allows the Wholesale Manager API port from the local subnet only.
    - Blocks PostgreSQL (5432) from any remote network.

    Run this script from an elevated PowerShell prompt on the shop computer.

.PARAMETER Port
    API port, defaults to 3000.
#>
[CmdletBinding()]
param(
    [int]$Port = 3000,
    [string]$LocalSubnet = 'LocalSubnet'
)

$ErrorActionPreference = 'Stop'

Write-Host '== Wholesale Manager - firewall configuration ==' -ForegroundColor Cyan

# Allow the API from the local subnet
$apiRule = "Wholesale Manager API ($Port)"
Get-NetFirewallRule -DisplayName $apiRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
    -DisplayName $apiRule `
    -Direction Inbound `
    -Action Allow `
    -Protocol TCP `
    -LocalPort $Port `
    -RemoteAddress $LocalSubnet `
    -Profile Domain,Private `
    | Out-Null
Write-Host "  Rule added: allow TCP $Port from $LocalSubnet" -ForegroundColor Green

# Block PostgreSQL from remote networks
$dbRule = 'Block PostgreSQL from remote networks'
Get-NetFirewallRule -DisplayName $dbRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
    -DisplayName $dbRule `
    -Direction Inbound `
    -Action Block `
    -Protocol TCP `
    -LocalPort 5432 `
    -RemoteAddress Any `
    -Profile Any `
    | Out-Null
Write-Host "  Rule added: block TCP 5432 from remote networks" -ForegroundColor Green

Write-Host ''
Write-Host 'Firewall configuration complete.' -ForegroundColor Green
Write-Host 'Note: the local network profile must be set to "Private" for the rules to apply.' -ForegroundColor Yellow
