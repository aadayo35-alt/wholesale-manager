<#
.SYNOPSIS
    Prints the LAN addresses of this computer.

.DESCRIPTION
    Use the printed IPv4 address in the URL that staff phones open, for example
    http://192.168.1.10:3000

    Prefer an address reserved in the router's DHCP settings so the URL never
    changes.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

Write-Host '== Network addresses of this computer ==' -ForegroundColor Cyan
Write-Host ''

$addresses = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object IPAddress, InterfaceAlias, PrefixLength

foreach ($address in $addresses) {
    Write-Host ("  {0,-16} {1}  (/{2})" -f $address.IPAddress, $address.InterfaceAlias, $address.PrefixLength)
}

Write-Host ''
Write-Host 'Share the address on your Wi-Fi network with this URL pattern:'
foreach ($address in $addresses) {
    Write-Host ("  http://{0}:3000" -f $address.IPAddress) -ForegroundColor Green
}

Write-Host ''
Write-Host 'Reserve one of these addresses in your router for a stable URL.' -ForegroundColor Yellow
