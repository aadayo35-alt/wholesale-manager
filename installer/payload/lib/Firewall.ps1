<#
.SYNOPSIS
    Configures the Windows firewall for the Wholesale Manager.

.DESCRIPTION
    - The API port is opened for the local network only.
    - The database port is blocked for remote networks, so the database can
      never be reached from a phone or from another computer.

    The local network profile has to be "Private" for the rules to apply. The
    script warns when the profile is still "Public".

.PARAMETER Port
    The API port, defaults to 3000.

.PARAMETER DbPort
    The database port, defaults to 5432.
#>
[CmdletBinding()]
param(
    [int]$Port = 3000,
    [int]$DbPort = 5432
)

$ErrorActionPreference = 'Stop'

$apiRule = "Wholesale Manager API ($Port)"
$dbRule = 'Wholesale Manager - block database from the network'

# The API is reachable from the local network.
Get-NetFirewallRule -DisplayName $apiRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
    -DisplayName $apiRule `
    -Direction Inbound `
    -Action Allow `
    -Protocol TCP `
    -LocalPort $Port `
    -RemoteAddress LocalSubnet `
    -Profile Domain,Private `
    | Out-Null
Write-Host "  Rule added: allow TCP $Port from the local network" -ForegroundColor Green

# The database is never reachable from the network.
Get-NetFirewallRule -DisplayName $dbRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
    -DisplayName $dbRule `
    -Direction Inbound `
    -Action Block `
    -Protocol TCP `
    -LocalPort $DbPort `
    -RemoteAddress Any `
    -Profile Any `
    | Out-Null
Write-Host "  Rule added: block TCP $DbPort from the network" -ForegroundColor Green

# A warning when the network profile is public, because the API rule does not
# apply to public networks.
$profiles = Get-NetConnectionProfile -ErrorAction SilentlyContinue
foreach ($profile in $profiles) {
    if ($profile.NetworkCategory -eq 'Public') {
        Write-Host "  Warning: the network '$($profile.Name)' is set to Public." -ForegroundColor Yellow
        Write-Host '  Set it to Private so the phones on this Wi-Fi can reach the application.' -ForegroundColor Yellow
    }
}
