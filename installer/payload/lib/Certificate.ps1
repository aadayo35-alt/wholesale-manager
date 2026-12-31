<#
.SYNOPSIS
    Creates the self-signed TLS certificate used for HTTPS on the shop network.

.DESCRIPTION
    The PWA needs a secure context to install itself and to cache files for
    offline use, so the local server is reached over HTTPS.

    The certificate is created with the .NET certificate APIs, which are part
    of Windows. Nothing is downloaded and no extra tool is needed.

    The certificate is trusted on this computer, so the local browser accepts
    it without a warning. The phones have to install the certificate once -
    see docs/network-setup.md.

    The private key is written in the PKCS#1 PEM format ("BEGIN RSA PRIVATE
    KEY"), which Node.js reads directly.

.PARAMETER Hosts
    The names and IP addresses the certificate is valid for.

.PARAMETER OutputDirectory
    Where the .key and .crt files are written.

.PARAMETER KeyPath
    Full path of the private key file.

.PARAMETER CertPath
    Full path of the certificate file.
#>
[CmdletBinding()]
param(
    [string[]]$Hosts = @('localhost', '127.0.0.1'),
    [string]$OutputDirectory,
    [string]$KeyPath,
    [string]$CertPath
)

$ErrorActionPreference = 'Stop'

# --------------------------------------------------------------------------
# DER helpers
#
# Windows PowerShell has no built-in PEM export, so the small amount of
# ASN.1 that a PKCS#1 private key needs is written by hand.
# --------------------------------------------------------------------------

function ConvertTo-DerIntegerContent {
    param([Parameter(Mandatory = $true)][byte[]]$Value)

    $bytes = New-Object System.Collections.Generic.List[byte]
    $bytes.AddRange($Value)
    # A leading zero byte keeps the value positive.
    if ($bytes.Count -gt 0 -and ($bytes[0] -band 0x80) -ne 0) {
        $bytes.Insert(0, 0)
    }
    return $bytes.ToArray()
}

function ConvertTo-Der {
    param(
        [Parameter(Mandatory = $true)][byte]$Tag,
        [Parameter(Mandatory = $true)][byte[]]$Content
    )

    $result = New-Object System.Collections.Generic.List[byte]
    $result.Add($Tag)

    $length = $Content.Length
    if ($length -lt 0x80) {
        $result.Add([byte]$length)
    }
    elseif ($length -lt 0x100) {
        $result.Add(0x81)
        $result.Add([byte]$length)
    }
    elseif ($length -lt 0x10000) {
        $result.Add(0x82)
        $result.Add([byte](($length -shr 8) -band 0xFF))
        $result.Add([byte]($length -band 0xFF))
    }
    else {
        $result.Add(0x83)
        $result.Add([byte](($length -shr 16) -band 0xFF))
        $result.Add([byte](($length -shr 8) -band 0xFF))
        $result.Add([byte]($length -band 0xFF))
    }
    $result.AddRange($Content)
    return $result.ToArray()
}

function ConvertTo-DerInteger {
    param([Parameter(Mandatory = $true)][byte[]]$Value)
    return ConvertTo-Der -Tag 0x02 -Content (ConvertTo-DerIntegerContent -Value $Value)
}

function ConvertTo-Pem {
    param(
        [Parameter(Mandatory = $true)][byte[]]$Der,
        [Parameter(Mandatory = $true)][string]$Label
    )

    $base64 = [System.Convert]::ToBase64String($Der)
    $lines = [System.Text.RegularExpressions.Regex]::Split($base64, '(.{64})') | Where-Object { $_ }
    return (@("-----BEGIN $Label-----") + $lines + @("-----END $Label-----")) -join "`n"
}

function ConvertTo-PemCertificate {
    param([Parameter(Mandatory = $true)]$Certificate)

    $der = $Certificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)
    return ConvertTo-Pem -Der $der -Label 'CERTIFICATE'
}

function ConvertTo-PemPrivateKey {
    param([Parameter(Mandatory = $true)]$Parameters)

    # PKCS#1: SEQUENCE { n, e, d, p, q, dp, dq, qinv }
    $content = New-Object System.Collections.Generic.List[byte]
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.Modulus))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.Exponent))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.D))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.P))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.Q))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.DP))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.DQ))
    $content.AddRange((ConvertTo-DerInteger -Value $Parameters.InverseQ))

    $der = ConvertTo-Der -Tag 0x30 -Content $content.ToArray()
    return ConvertTo-Pem -Der $der -Label 'RSA PRIVATE KEY'
}

# --------------------------------------------------------------------------
# Certificate
# --------------------------------------------------------------------------

if (-not $OutputDirectory) { $OutputDirectory = (Join-Path $PWD 'certificates') }
if (-not $KeyPath) { $KeyPath = Join-Path $OutputDirectory 'server.key' }
if (-not $CertPath) { $CertPath = Join-Path $OutputDirectory 'server.crt' }

if (-not (Test-Path $OutputDirectory)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
}

# Split the hosts into names and IP addresses, because the subject alternative
# name extension needs both kinds in separate fields.
$dnsNames = @()
$ipAddresses = @()
foreach ($host in $Hosts) {
    $parsed = $null
    if ([System.Net.IPAddress]::TryParse($host, [ref]$parsed)) {
        $ipAddresses += $parsed.ToString()
    }
    else {
        $dnsNames += $host
    }
}

# The subject alternative name extension (OID 2.5.29.17).
$sanParts = @()
foreach ($name in $dnsNames) { $sanParts += "DNS=$name" }
foreach ($address in $ipAddresses) { $sanParts += "IP=$address" }
$san = $sanParts -join '&'

# Remove the certificates of earlier installations, so the store does not fill
# up with duplicates after every update.
Get-ChildItem -Path 'Cert:\LocalMachine\My' -ErrorAction SilentlyContinue |
    Where-Object { $_.Subject -eq 'CN=Wholesale Manager, O=Wholesale Manager, L=Shop, C=PK' } |
    ForEach-Object { Remove-Item -Path $_.PSPath -Force -ErrorAction SilentlyContinue }

$certificate = New-SelfSignedCertificate `
    -Subject 'CN=Wholesale Manager, O=Wholesale Manager, L=Shop, C=PK' `
    -Type Custom `
    -KeyUsage DigitalSignature, KeyEncipherment `
    -KeyExportPolicy Exportable `
    -KeyAlgorithm RSA `
    -KeyLength 2048 `
    -HashAlgorithm SHA256 `
    -CertStoreLocation 'Cert:\LocalMachine\My' `
    -NotBefore (Get-Date).AddDays(-1) `
    -NotAfter (Get-Date).AddYears(5) `
    -TextExtension @("2.5.29.17={text}$san")

# Export the private key and the certificate in the PEM format that Node.js
# reads. The export happens through a temporary PFX file.
$pfxPath = Join-Path $env:TEMP 'wm-certificate.pfx'
$password = [System.Guid]::NewGuid().ToString('N')
Export-PfxCertificate -Cert $certificate -FilePath $pfxPath -Password (ConvertTo-SecureString $password -AsPlainText -Force) | Out-Null

try {
    $loaded = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(
        $pfxPath,
        $password,
        [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::Exportable
    )

    $rsa = $loaded.PrivateKey
    $parameters = $rsa.ExportParameters($true)

    Set-Content -Path $KeyPath -Value (ConvertTo-PemPrivateKey -Parameters $parameters) -Encoding ASCII
    Set-Content -Path $CertPath -Value (ConvertTo-PemCertificate -Certificate $loaded) -Encoding ASCII
}
finally {
    Remove-Item $pfxPath -Force -ErrorAction SilentlyContinue
}

# Trust the certificate on this machine so the local browser accepts it.
$rootStore = 'Cert:\LocalMachine\Root'
Get-ChildItem -Path $rootStore -ErrorAction SilentlyContinue |
    Where-Object { $_.Subject -eq 'CN=Wholesale Manager, O=Wholesale Manager, L=Shop, C=PK' } |
    ForEach-Object { Remove-Item -Path $_.PSPath -Force -ErrorAction SilentlyContinue }
Import-Certificate -FilePath $CertPath -CertStoreLocation $rootStore | Out-Null

Write-Host "Certificate created for: $($Hosts -join ', ')" -ForegroundColor Green
Write-Host "  Key:  $KeyPath"
Write-Host "  Cert: $CertPath"
