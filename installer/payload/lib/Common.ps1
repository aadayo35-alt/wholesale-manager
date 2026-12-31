<#
.SYNOPSIS
    Shared helpers for the Wholesale Manager offline installer.

.DESCRIPTION
    Every script in the payload (install, uninstall, update, backup, restore)
    dot-sources this file so that paths, logging, service handling and the
    security helpers behave identically everywhere.

    The installer never downloads anything. Everything it needs (Node.js,
    PostgreSQL, NSSM, the application) is unpacked from the payload folder it
    was started from, so the whole installation works on a machine that has no
    internet connection at all.
#>

Set-StrictMode -Version Latest

# --------------------------------------------------------------------------
# Layout
# --------------------------------------------------------------------------

# The payload root: the folder that holds this library, the PowerShell
# scripts and the `data` folder with the runtime and the application.
#
#   <root>\Install.ps1
#   <root>\lib\Common.ps1          <- this file
#   <root>\data\node.zip           <- the bundled runtime
#   <root>\data\app\...            <- the compiled application
#
# `$PSScriptRoot` is `<root>\lib`, so the root is its parent.
$script:PayloadRoot = Split-Path -Parent $PSScriptRoot

# The folder with the bundled runtime and the compiled application.
$script:PayloadDataRoot = Join-Path $script:PayloadRoot 'data'

# The compiled application inside the payload.
$script:PayloadAppRoot = Join-Path $script:PayloadDataRoot 'app'

# The application itself (program files, read-only for the service account).
$script:InstallDir = Join-Path $(if ($env:ProgramFiles) { $env:ProgramFiles } else { '/opt/WholesaleManager' }) 'WholesaleManager'

# Mutable data: database files, certificates, logs and backups.
$script:DataDir = Join-Path $(if ($env:ProgramData) { $env:ProgramData } else { '/var/lib/WholesaleManager' }) 'WholesaleManager'

$script:AppRoot = Join-Path $script:InstallDir 'app'
$script:RuntimeDir = Join-Path $script:InstallDir 'runtime'
$script:NodeDir = Join-Path $script:RuntimeDir 'node'
$script:PgDir = Join-Path $script:RuntimeDir 'postgresql'
$script:NssmDir = Join-Path $script:RuntimeDir 'nssm'

$script:PgDataDir = Join-Path $script:DataDir 'postgres'
$script:CertDir = Join-Path $script:DataDir 'certificates'
$script:LogDir = Join-Path $script:DataDir 'logs'
$script:BackupDir = Join-Path $script:DataDir 'backups'

$script:EnvFile = Join-Path $script:AppRoot '.env'

# Names of the two Windows services.
$script:DbServiceName = 'WholesaleManagerDB'
$script:AppServiceName = 'WholesaleManagerServer'
$script:DbDisplayName = 'Wholesale Manager Database (PostgreSQL)'
$script:AppDisplayName = 'Wholesale Manager Server'

# Ports. The database is never reachable from the network.
$script:DbPort = 5432
$script:AppPort = 3000

# The local Windows account the services run under. PostgreSQL refuses to run
# as an administrator, so a dedicated non-privileged account is used.
$script:ServiceUser = 'WholesaleManagerSvc'
$script:ServicePasswordFile = Join-Path $script:DataDir 'service-account.password'

# --------------------------------------------------------------------------
# Logging
# --------------------------------------------------------------------------

$script:LogFile = Join-Path $script:LogDir 'installer.log'

function Write-Step {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "==> $Message" -ForegroundColor Cyan
    Write-InstallerLog "STEP  $Message"
}

function Write-Info {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    $Message" -ForegroundColor Gray
    Write-InstallerLog "INFO  $Message"
}

function Write-Success {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    $Message" -ForegroundColor Green
    Write-InstallerLog "OK    $Message"
}

function Write-Warning2 {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    $Message" -ForegroundColor Yellow
    Write-InstallerLog "WARN  $Message"
}

function Write-Error2 {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    $Message" -ForegroundColor Red
    Write-InstallerLog "ERROR $Message"
}

function Write-InstallerLog {
    param([Parameter(Mandatory = $true)][string]$Message)

    try {
        if (-not (Test-Path $script:LogDir)) {
            New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null
        }
        $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
        Add-Content -Path $script:LogFile -Value $line -Encoding UTF8
    }
    catch {
        # Logging must never break the installation.
    }
}

function Assert-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'This script must be run from an elevated PowerShell window (Run as administrator).'
    }
}

function Assert-SupportedWindows {
    $version = [System.Environment]::OSVersion.Version
    if ($version.Major -lt 10) {
        throw "Windows 10 or newer is required. This machine reports $version."
    }
    if (-not [Environment]::Is64BitOperatingSystem) {
        throw 'The 64-bit edition of Windows is required.'
    }
}

# --------------------------------------------------------------------------
# Small utilities
# --------------------------------------------------------------------------

function Get-LocalIPv4Address {
    <#
        Returns the IPv4 address of this computer on the local network.
        The address is used for the certificate and for the address the shop
        uses on the phones.
    #>
    try {
        $addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -notlike '127.*' -and
                $_.IPAddress -notlike '169.254.*' -and
                $_.PrefixOrigin -ne 'WellKnown'
            } |
            Sort-Object { if ($_.InterfaceAlias -match 'Wi-Fi|Wireless') { 0 } else { 1 } }

        foreach ($address in $addresses) {
            return $address.IPAddress
        }
    }
    catch {
        # Fall back to the DNS based lookup.
        try {
            return ([System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
                    Where-Object { $_.AddressFamily -eq 'InterNetwork' } |
                    Select-Object -First 1).ToString()
        }
        catch {
            return $null
        }
    }
    return $null
}

function Test-Command {
    param([Parameter(Mandatory = $true)][string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function New-RandomPassword {
    param([int]$Length = 32)

    # Alphanumeric only, so the value can be used in a connection string and a
    # .env file without any escaping.
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
    $bytes = New-Object 'System.Byte[]' $Length

    # `RandomNumberGenerator.Fill` only exists on .NET Core, so the older
    # Windows PowerShell uses the service provider instead.
    if ([System.Security.Cryptography.RandomNumberGenerator].GetMethod('Fill') -ne $null) {
        [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    }
    else {
        $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
        try {
            $rng.GetBytes($bytes)
        }
        finally {
            $rng.Dispose()
        }
    }

    $chars = for ($i = 0; $i -lt $Length; $i++) {
        $alphabet[$bytes[$i] % $alphabet.Length]
    }
    return -join $chars
}

function Quote-NssmArgument {
    <#
        Wraps a value in double quotes when it contains a space.

        The Windows service manager stores the program path and the parameters
        as plain strings, so a path like `C:\Program Files\...` has to be
        quoted explicitly or the service fails to start.
    #>
    param([Parameter(Mandatory = $true)][string]$Value)

    if ($Value -match '\s') {
        return '"' + $Value + '"'
    }
    return $Value
}

function ConvertTo-UrlEncodedValue {
    <#
        Encodes a value so it can be used inside the password part of a
        PostgreSQL connection string.
    #>
    param([Parameter(Mandatory = $true)][string]$Value)

    return [System.Uri]::EscapeDataString($Value)
}

function ConvertTo-Sha256 {
    param([Parameter(Mandatory = $true)][string]$Path)

    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        try {
            $hash = $sha.ComputeHash($stream)
        }
        finally {
            $stream.Dispose()
        }
    }
    finally {
        $sha.Dispose()
    }
    return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Get-NodeExe {
    return Join-Path $script:NodeDir 'node.exe'
}

function Get-PsqlExe {
    return Join-Path $script:PgDir 'bin\psql.exe'
}

function Get-PgDumpAllExe {
    return Join-Path $script:PgDir 'bin\pg_dumpall.exe'
}

function Get-NssmExe {
    return Join-Path $script:NssmDir 'nssm.exe'
}

function Write-TextFile {
    <#
        Writes a text file without a byte order mark.

        Windows PowerShell 5.1 writes a BOM when the encoding is "UTF8". The
        mark would end up in the first line of the configuration file and in
        the SQL files, so every file is written with this helper instead.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][AllowEmptyString()][string[]]$Lines
    )

    $encoding = New-Object System.Text.UTF8Encoding($false)
    if ($null -eq $Lines -or $Lines.Count -eq 0) {
        [System.IO.File]::WriteAllText($Path, '', $encoding)
        return
    }
    [System.IO.File]::WriteAllLines($Path, [string[]]$Lines, $encoding)
}

function Get-AppEnv {
    param([Parameter(Mandatory = $true)][string]$Name)

    if (-not (Test-Path $script:EnvFile)) { return $null }
    foreach ($line in Get-Content -Path $script:EnvFile) {
        if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
        # A byte order mark of an older installation is removed here, so the
        # first key of the file is found as well.
        $key = $line.Split('=')[0].Trim().TrimStart([char]0xFEFF)
        if ($key -eq $Name) {
            return $line.Split('=', 2)[1].Trim().Trim('"')
        }
    }
    return $null
}

function Set-AppEnv {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Value
    )

    if (-not (Test-Path $script:EnvFile)) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $script:EnvFile) -Force | Out-Null
    }

    $lines = @()
    $replaced = $false
    if (Test-Path $script:EnvFile) {
        foreach ($line in Get-Content -Path $script:EnvFile) {
            if ($line -notmatch '^\s*#' -and $line -match '=') {
                $key = $line.Split('=')[0].Trim()
                if ($key -eq $Name) {
                    $lines += "$Name=$Value"
                    $replaced = $true
                    continue
                }
            }
            $lines += $line
        }
    }

    if (-not $replaced) {
        $lines += "$Name=$Value"
    }

    Write-TextFile -Path $script:EnvFile -Lines $lines
}

function Sync-AppEnv {
    <#
        Makes sure every key of the configuration exists in the `.env` file.

        A key that is already there keeps its value, so a secret that was
        generated during the first installation is never replaced by an
        update. A key that is missing is added with the given value.
    #>
    param(
        [Parameter(Mandatory = $true)][hashtable]$Values
    )

    foreach ($name in $Values.Keys) {
        $current = Get-AppEnv -Name $name
        if ([string]::IsNullOrWhiteSpace($current)) {
            Set-AppEnv -Name $name -Value ([string]$Values[$name])
        }
    }
}

# --------------------------------------------------------------------------
# Processes and services
# --------------------------------------------------------------------------

function Stop-ProcessByPath {
    param([Parameter(Mandatory = $true)][string]$Path)

    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Path, [StringComparison]::OrdinalIgnoreCase) } |
        ForEach-Object {
            Write-Info "Stopping process $($_.ProcessId) ($($_.Name))"
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
}

function Test-ServiceExists {
    param([Parameter(Mandatory = $true)][string]$Name)
    return $null -ne (Get-Service -Name $Name -ErrorAction SilentlyContinue)
}

function Remove-WmService {
    param([Parameter(Mandatory = $true)][string]$Name)

    if (-not (Test-ServiceExists -Name $Name)) { return }

    Write-Info "Stopping service '$Name'"
    Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2

    $nssm = Get-NssmExe
    if (Test-Path $nssm) {
        & $nssm remove $Name confirm | Out-Null
    }
    else {
        sc.exe delete $Name | Out-Null
    }
    Write-Success "Service '$Name' removed"
}

function Get-ServiceState {
    param([Parameter(Mandatory = $true)][string]$Name)
    $service = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if ($null -eq $service) { return 'Missing' }
    return $service.Status.ToString()
}

function Wait-ServiceRunning {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [int]$TimeoutSeconds = 60
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-ServiceExists -Name $Name) {
            $service = Get-Service -Name $Name
            if ($service.Status -eq 'Running') { return $true }
        }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Invoke-External {
    <#
        Runs an external program and throws when it fails.
        Stdout and stderr are streamed to the installer log and returned.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [string]$WorkingDirectory,
        [hashtable]$Environment,
        [switch]$AllowFailure,
        [string]$StandardOutputFile,
        [string]$StandardErrorFile
    )

    $previous = @{}
    if ($Environment) {
        foreach ($key in $Environment.Keys) {
            $previous[$key] = [Environment]::GetEnvironmentVariable($key)
            [Environment]::SetEnvironmentVariable($key, $Environment[$key])
        }
    }

    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $FilePath
        $psi.WorkingDirectory = if ($WorkingDirectory) { $WorkingDirectory } else { $script:PayloadRoot }
        $psi.UseShellExecute = $false
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true

        # Windows PowerShell 5.1 runs on .NET Framework, which has no
        # `ArgumentList` collection. The arguments are joined into one string
        # there, and every argument with a space is quoted.
        if ($psi.PSObject.Properties.Name -contains 'ArgumentList') {
            foreach ($argument in $Arguments) {
                $psi.ArgumentList.Add($argument)
            }
        }
        else {
            $psi.Arguments = (($Arguments | ForEach-Object {
                    if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
                }) -join ' ')
        }

        $process = [System.Diagnostics.Process]::Start($psi)
        $stdout = $process.StandardOutput.ReadToEnd()
        $stderr = $process.StandardError.ReadToEnd()
        $process.WaitForExit()

        if ($stdout) { Write-InstallerLog "OUT   $($stdout.Trim())" }
        if ($stderr) { Write-InstallerLog "ERR   $($stderr.Trim())" }
        if ($StandardOutputFile) {
            Write-TextFile -Path $StandardOutputFile -Lines $stdout
        }
        if ($StandardErrorFile) {
            Write-TextFile -Path $StandardErrorFile -Lines $stderr
        }

        if ($process.ExitCode -ne 0 -and -not $AllowFailure) {
            throw "'$FilePath $($Arguments -join ' ')' failed with exit code $($process.ExitCode). $stderr"
        }

        return [pscustomobject]@{
            ExitCode = $process.ExitCode
            StdOut   = $stdout
            StdErr   = $stderr
        }
    }
    finally {
        if ($Environment) {
            foreach ($key in $previous.Keys) {
                [Environment]::SetEnvironmentVariable($key, $previous[$key])
            }
        }
    }
}

function Invoke-Psql {
    <#
        Runs a SQL statement as the given database user.
        The password is passed through PGPASSWORD so it never appears in the
        process list.

        The result object holds the exit code, the standard output and the
        standard error of the call.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$Sql,
        [string]$Database = 'postgres',
        [string]$User = 'postgres',
        [string]$Password,
        [string]$Host_ = '127.0.0.1',
        [int]$Port = 5432,
        [switch]$AllowFailure,
        [string]$File
    )

    $env:PGPASSWORD = $Password
    $arguments = @('-h', $Host_, '-p', $Port, '-U', $User, '-d', $Database, '-v', 'ON_ERROR_STOP=1', '-t', '-A')
    if ($File) {
        $arguments += @('-f', $File)
    }
    else {
        $arguments += @('-c', $Sql)
    }

    try {
        return Invoke-External -FilePath (Get-PsqlExe) -Arguments $arguments -AllowFailure:$AllowFailure
    }
    finally {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
}

function Test-PsqlCondition {
    <#
        Runs a query that returns a single row and reports whether the row
        exists. Used to check for a role or a database before creating it.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$Sql,
        [string]$Database = 'postgres',
        [string]$User = 'postgres',
        [string]$Password
    )

    $result = Invoke-Psql -Sql $Sql -Database $Database -User $User -Password $Password -AllowFailure
    if ($result.ExitCode -ne 0) { return $false }
    return $null -ne $result.StdOut -and $result.StdOut.Trim() -ne ''
}

function Wait-ApiHealthy {
    <#
        Waits until the API answers the health check.

        The local certificate is self signed, so the certificate validation is
        relaxed for this call only. The call never leaves the computer.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$Url,
        [int]$TimeoutSeconds = 60
    )

    $previous = [System.Net.ServicePointManager]::ServerCertificateValidationCallback
    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }

    try {
        $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
        while ((Get-Date) -lt $deadline) {
            try {
                $response = Invoke-RestMethod -Uri $Url -TimeoutSec 5
                if ($response) { return $true }
            }
            catch {
                # The service is still starting.
            }
            Start-Sleep -Seconds 2
        }
        return $false
    }
    finally {
        [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $previous
    }
}

# --------------------------------------------------------------------------
# Local service account
# --------------------------------------------------------------------------
function Test-ServiceUserExists {
    param([Parameter(Mandatory = $true)][string]$Name)
    return $null -ne (Get-LocalUser -Name $Name -ErrorAction SilentlyContinue)
}

function Ensure-ServiceUser {
    <#
        Creates the unprivileged local account the services run under.

        PostgreSQL refuses to start as an administrator, and a service that runs
        as LocalSystem has far more rights than it needs, so a dedicated
        account is created with a random password that is stored next to the
        data directory.
    #>
    param([Parameter(Mandatory = $true)][string]$Name)

    if (Test-ServiceUserExists -Name $Name) {
        if (Test-Path $script:ServicePasswordFile) {
            Write-Info "Service account '$Name' already exists"
            return
        }

        # The account is there but its password file was lost. The password is
        # set again, because the services cannot start without it.
        Write-Info "Service account '$Name' exists, but its password file is missing. The password is reset."
        $newPassword = New-RandomPassword -Length 40
        $secure = ConvertTo-SecureString $newPassword -AsPlainText -Force
        $user = Get-LocalUser -Name $Name
        $user | Set-LocalUser -Password $secure
        Set-Content -Path $script:ServicePasswordFile -Value $newPassword -Encoding ASCII
        return
    }

    $password = New-RandomPassword -Length 40
    Write-Info "Creating service account '$Name'"

    $secure = ConvertTo-SecureString $password -AsPlainText -Force
    $user = New-LocalUser -Name $Name -Password $secure -PasswordNeverExpires -UserMayNotChangePassword -Description 'Service account for the Wholesale Manager application'
    $user | Add-LocalGroupMember -Group 'Users'

    Set-Content -Path $script:ServicePasswordFile -Value $password -Encoding ASCII
    Write-Success "Service account '$Name' created"
}

function Get-ServiceUserPassword {
    if (Test-Path $script:ServicePasswordFile) {
        $raw = (Get-Content -Path $script:ServicePasswordFile -Raw)
        if ($null -eq $raw) { $raw = '' }
        # A byte order mark of an older installation is stripped, otherwise the
        # password would not match the one of the account.
        return $raw.Trim().TrimStart([char]0xFEFF).Trim()
    }
    throw "The password of the service account is missing. Expected it at $script:ServicePasswordFile"
}

function Grant-DirectoryAccess {
    <#
        Grants the service account full control over a directory.
    #>
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [string]$Account = $script:ServiceUser
    )

    if (-not (Test-Path $Path)) {
        New-Item -ItemType Directory -Path $Path -Force | Out-Null
    }

    # The owner needs full control, and the service account needs full control
    # as well. The inheritance flag keeps child items covered.
    & icacls.exe $Path /grant:r "$Account`:(OI)(CI)F" /T /C | Out-Null
}
