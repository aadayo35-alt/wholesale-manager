# Tests the shared helpers of the offline installer.
# Run with: pwsh -File installer/build/test-common.ps1

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $PSScriptRoot
. (Join-Path $here 'payload\lib\Common.ps1')

$script:EnvFile = Join-Path ([System.IO.Path]::GetTempPath()) ("wm-test-{0}.env" -f [guid]::NewGuid().ToString('N'))
$script:ServicePasswordFile = Join-Path ([System.IO.Path]::GetTempPath()) ("wm-test-pw-{0}.txt" -f [guid]::NewGuid().ToString('N'))

$failures = 0
function Check {
    param([string]$Name, [bool]$Condition)
    if ($Condition) {
        Write-Host "  OK   $Name" -ForegroundColor Green
    }
    else {
        Write-Host "  FAIL $Name" -ForegroundColor Red
        $script:failures++
    }
}

Write-Host 'The .env file' -ForegroundColor Cyan

Set-AppEnv -Name 'PORT' -Value '3000'
Set-AppEnv -Name 'JWT_SECRET' -Value 'a-secret-value'

Check 'the value is read back' ((Get-AppEnv -Name 'PORT') -eq '3000')
Check 'a missing key is null' ($null -eq (Get-AppEnv -Name 'DOES_NOT_EXIST'))

$bytes = [System.IO.File]::ReadAllBytes($script:EnvFile)
Check 'the file has no byte order mark' (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF))

Set-AppEnv -Name 'PORT' -Value '4000'
Check 'a value is replaced, not duplicated' ((Get-AppEnv -Name 'PORT') -eq '4000')
Check 'the key appears once' (((Get-Content $script:EnvFile | Where-Object { $_ -match '^PORT=' }) | Measure-Object).Count -eq 1)

# A file that an older installer wrote with a byte order mark must still be
# readable, because the first key is the one that is affected by it.
[System.IO.File]::WriteAllText($script:EnvFile, "`u{FEFF}NODE_ENV=production`nPORT=5000`n", (New-Object System.Text.UTF8Encoding($true)))
Check 'a file with a byte order mark is read' ((Get-AppEnv -Name 'NODE_ENV') -eq 'production')
Check 'the second key of such a file is read' ((Get-AppEnv -Name 'PORT') -eq '5000')

Write-Host 'The secrets' -ForegroundColor Cyan

$password = New-RandomPassword -Length 40
Check 'a password has the requested length' ($password.Length -eq 40)
Check 'a password is alphanumeric' ($password -match '^[A-Za-z0-9]+$')
Check 'two passwords differ' ((New-RandomPassword -Length 40) -ne $password)

Write-Host 'The connection string' -ForegroundColor Cyan

$encoded = ConvertTo-UrlEncodedValue -Value 'p@ss word/with?chars'
Check 'a password is encoded for the URL' ($encoded -eq 'p%40ss%20word%2Fwith%3Fchars')

Write-Host 'The service parameters' -ForegroundColor Cyan

Check 'a path without a space is not quoted' ((Quote-NssmArgument -Value 'C:\app\index.js') -eq 'C:\app\index.js')
Check 'a path with a space is quoted' ((Quote-NssmArgument -Value 'C:\Program Files\app\index.js') -eq '"C:\Program Files\app\index.js"')

Write-Host 'The text files' -ForegroundColor Cyan

$textFile = Join-Path ([System.IO.Path]::GetTempPath()) ("wm-test-text-{0}.txt" -f [guid]::NewGuid().ToString('N'))

Write-TextFile -Path $textFile -Lines @('first line', 'second line')
Check 'several lines are written' ((Get-Content $textFile).Count -eq 2)
Check 'the content is kept' ((Get-Content $textFile)[1] -eq 'second line')

Write-TextFile -Path $textFile -Lines 'only line'
Check 'a single line is written' ((Get-Content $textFile) -eq 'only line')

Write-TextFile -Path $textFile -Lines @()
Check 'an empty file is written' ((Get-Item $textFile).Length -eq 0)

$textBytes = [System.IO.File]::ReadAllBytes($textFile)
Check 'the file has no byte order mark' (-not ($textBytes.Length -ge 3 -and $textBytes[0] -eq 0xEF -and $textBytes[1] -eq 0xBB -and $textBytes[2] -eq 0xBF))

Remove-Item $textFile -Force -ErrorAction SilentlyContinue

Write-Host 'The service account password' -ForegroundColor Cyan

Set-Content -Path $script:ServicePasswordFile -Value 'pa55word' -Encoding ASCII
Check 'the password is read back' ((Get-ServiceUserPassword) -eq 'pa55word')

# A password file of an older installer may start with a byte order mark.
[System.IO.File]::WriteAllText($script:ServicePasswordFile, "`u{FEFF}pa55word`n", (New-Object System.Text.UTF8Encoding($true)))
Check 'a password file with a byte order mark is read' ((Get-ServiceUserPassword) -eq 'pa55word')

Remove-Item $script:EnvFile -Force -ErrorAction SilentlyContinue
Remove-Item $script:ServicePasswordFile -Force -ErrorAction SilentlyContinue

Write-Host ''
if ($failures -gt 0) {
    Write-Host "$failures test(s) failed" -ForegroundColor Red
    exit 1
}
Write-Host 'All tests passed' -ForegroundColor Green
