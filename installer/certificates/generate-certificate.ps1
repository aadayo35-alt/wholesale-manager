<#
.SYNOPSIS
    Creates a self-signed TLS certificate for the local HTTPS endpoint.

.DESCRIPTION
    The PWA requires a secure context (HTTPS) for service workers and offline
    caching. A self-signed certificate is generated for the local IP address
    and the machine hostname, and trusted by the local machine.

    Because the certificate is self-signed, each phone must trust it once -
    see docs/network-setup.md for the exact steps.

.PARAMETER Hosts
    Comma separated list of names and IP addresses to include in the certificate.

.PARAMETER OutputDirectory
    Where the .pfx and .pem files are written.
#>
[CmdletBinding()]
param(
    [string[]]$Hosts = @('localhost', '127.0.0.1'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\certificates'),
    [string]$Password = 'ChangeMe123!',
    [int]$ValidityDays = 825
)

$ErrorActionPreference = 'Stop'

Write-Host '== Wholesale Manager - local certificate ==' -ForegroundColor Cyan

if (-not (Test-Path $OutputDirectory)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
}

$pfxPath = Join-Path $OutputDirectory 'wholesale-manager.pfx'
$crtPath = Join-Path $OutputDirectory 'wholesale-manager.crt'
$keyPath = Join-Path $OutputDirectory 'wholesale-manager.key'

# Build the SAN list - modern browsers ignore the Common Name field.
$sanEntries = ($Hosts | ForEach-Object {
    if ($_ -match '^\d{1,3}(\.\d{1,3}){3}$') { "IPAddress:$_" } else { "DNS:$_" }
}) -join ', '

$inf = Join-Path $env:TEMP 'wm-openssl.cnf'
@"
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
CN = Wholesale Manager

[v3_req]
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
$sanEntries
"@ | Set-Content -Path $inf -Encoding UTF8

Write-Host "Generating certificate for: $($Hosts -join ', ')"
& openssl req -x509 -nodes -days $ValidityDays -newkey rsa:2048 `
    -keyout $keyPath -out $crtPath -config $inf

Write-Host 'Exporting PKCS#12 bundle...'
& openssl pkcs12 -export -out $pfxPath -inkey $keyPath -in $crtPath -password "pass:$Password"

Write-Host ''
Write-Host 'Trusting the certificate on this machine...'
$store = 'Cert:\LocalMachine\Root'
Import-Certificate -FilePath $crtPath -CertStoreLocation $store | Out-Null

Remove-Item $inf -ErrorAction SilentlyContinue

Write-Host ''
Write-Host 'Certificate created.' -ForegroundColor Green
Write-Host "  PFX: $pfxPath"
Write-Host "  CRT: $crtPath"
Write-Host "  KEY: $keyPath"
Write-Host ''
Write-Host 'Copy the .crt file to each phone and install it as a CA certificate' -ForegroundColor Yellow
Write-Host 'before opening the app over HTTPS. See docs/network-setup.md.'
