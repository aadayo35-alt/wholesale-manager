<#
.SYNOPSIS
    Installs the Wholesale Manager offline bundle on a Windows computer.

.DESCRIPTION
    This is the one-click installer. It runs entirely offline: Node.js,
    PostgreSQL, NSSM and the application are unpacked from the payload folder
    next to this script.

    The installation consists of:
      - a local, unprivileged Windows account the services run under
      - a private PostgreSQL cluster that listens on 127.0.0.1 only
      - the application database, the schema and the owner account
      - the API as an auto-starting Windows service
      - a self-signed certificate for HTTPS on the local network
      - firewall rules that open the API to the local network only

    The installer is idempotent: running it again over an existing installation
    keeps the database, the backups, the certificate and the secrets.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File Install.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File Install.ps1 -AdminEmail owner@shop.local -AdminPassword 'secret'
#>
[CmdletBinding()]
param(
    [string]$InstallDir,
    [string]$DataDir,
    [int]$Port = 0,
    [string]$AdminEmail,
    [string]$AdminPassword,
    [string]$AdminName = 'Owner',
    [string]$ShopName = 'Wholesale Manager',
    [switch]$SkipHttps,
    [switch]$SkipFirewall
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

if ($InstallDir) { $script:InstallDir = $InstallDir }
if ($DataDir) { $script:DataDir = $DataDir }

# Derived paths follow the two directories above.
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
$script:ServicePasswordFile = Join-Path $script:DataDir 'service-account.password'

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  Wholesale Manager - offline installation' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor DarkCyan

try {
    Assert-Administrator
    Assert-SupportedWindows

    # ----------------------------------------------------------------------
    # 0. The configuration that already exists
    # ----------------------------------------------------------------------
    # The configuration file belongs to the customer. It is read before
    # anything is changed, so an update never loses a secret.
    $existing = @{}
    if (Test-Path $script:EnvFile) {
        foreach ($line in Get-Content -Path $script:EnvFile) {
            if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
            $key = $line.Split('=')[0].Trim().TrimStart([char]0xFEFF)
            $value = $line.Split('=', 2)[1].Trim()
            # A value that was written in quotes is read without them, so it is
            # not quoted twice when the file is written again.
            $existing[$key] = $value.Trim('"')
        }
    }

    # The port is only changed when it is asked for. Otherwise the port of
    # the existing installation is kept, so the phones keep their address.
    if ($Port -le 0) {
        if ($existing.ContainsKey('PORT') -and $existing['PORT']) {
            $Port = [int]$existing['PORT']
        }
        else {
            $Port = $script:AppPort
        }
    }

    Write-Step 'Checking the system'

    $targetRoot = Split-Path -Parent $script:InstallDir
    if (-not (Test-Path $targetRoot)) {
        New-Item -ItemType Directory -Path $targetRoot -Force | Out-Null
    }

    foreach ($folder in @($script:InstallDir, $script:DataDir, $script:PgDataDir, $script:CertDir, $script:LogDir, $script:BackupDir, $script:RuntimeDir)) {
        if (-not (Test-Path $folder)) {
            New-Item -ItemType Directory -Path $folder -Force | Out-Null
        }
    }
    Write-Success 'Directories are ready'

    # ----------------------------------------------------------------------
    # 1. Unpack the runtime
    # ----------------------------------------------------------------------
    Write-Step 'Unpacking Node.js, PostgreSQL and NSSM'

    $runtime = $script:PayloadDataRoot
    if (-not (Test-Path $runtime)) { throw "The payload data folder is missing: $runtime" }

    function Expand-PayloadArchive {
        param(
            [Parameter(Mandatory = $true)][string]$Archive,
            [Parameter(Mandatory = $true)][string]$Destination
        )

        if (-not (Test-Path $Archive)) { throw "Missing payload file: $Archive" }
        Write-Info "Extracting $(Split-Path -Leaf $Archive)"
        if (Test-Path $Destination) { Remove-Item -Path $Destination -Recurse -Force }
        New-Item -ItemType Directory -Path $Destination -Force | Out-Null
        Expand-Archive -Path $Archive -DestinationPath $Destination -Force
    }

    # Every archive contains a single top level folder, which is flattened
    # into the destination so the paths of the runtime are predictable.
    function Expand-FlattenedArchive {
        param(
            [Parameter(Mandatory = $true)][string]$Archive,
            [Parameter(Mandatory = $true)][string]$Destination
        )

        Expand-PayloadArchive -Archive $Archive -Destination $Destination
        $inner = Get-ChildItem -Path $Destination -Directory | Select-Object -First 1
        if ($inner) {
            Get-ChildItem -Path $inner.FullName -Force | Move-Item -Destination $Destination -Force
            Remove-Item -Path $inner.FullName -Recurse -Force
        }
    }

    Expand-FlattenedArchive -Archive (Join-Path $runtime 'node.zip') -Destination $script:NodeDir
    Expand-FlattenedArchive -Archive (Join-Path $runtime 'postgresql.zip') -Destination $script:PgDir
    Expand-FlattenedArchive -Archive (Join-Path $runtime 'nssm.zip') -Destination $script:NssmDir

    # NSSM ships both a 32-bit and a 64-bit build; only the 64-bit one is used.
    if (Test-Path (Join-Path $script:NssmDir 'win32')) {
        Remove-Item -Path (Join-Path $script:NssmDir 'win32') -Recurse -Force
    }

    if (-not (Test-Path (Get-NodeExe))) { throw 'Node.js was not unpacked correctly.' }
    if (-not (Test-Path (Get-PsqlExe))) { throw 'PostgreSQL was not unpacked correctly.' }
    if (-not (Test-Path (Get-NssmExe))) { throw 'NSSM was not unpacked correctly.' }
    Write-Success 'Runtime unpacked'

    # ----------------------------------------------------------------------
    # 2. Unpack the application
    # ----------------------------------------------------------------------
    Write-Step 'Unpacking the application'

    $appPayload = $script:PayloadAppRoot
    if (-not (Test-Path $appPayload)) { throw "The application payload is missing: $appPayload" }

    # The database and the backups live outside the application folder, so the
    # application folder can be replaced during an update without touching the
    # data. The configuration file is carried over to the new files.
    if (Test-Path $script:AppRoot) {
        Remove-Item -Path $script:AppRoot -Recurse -Force
    }
    New-Item -ItemType Directory -Path $script:AppRoot -Force | Out-Null
    Copy-Item -Path (Join-Path $appPayload '*') -Destination $script:AppRoot -Recurse -Force
    Write-Success 'Application unpacked'

    # ----------------------------------------------------------------------
    # 3. Service account
    # ----------------------------------------------------------------------
    Write-Step 'Preparing the service account'
    Ensure-ServiceUser -Name $script:ServiceUser
    Grant-DirectoryAccess -Path $script:DataDir
    Grant-DirectoryAccess -Path $script:InstallDir
    Write-Success 'The service account is ready'

    # ----------------------------------------------------------------------
    # 4. Environment file
    # ----------------------------------------------------------------------
    Write-Step 'Writing the configuration'

    # The secrets are generated once and then never replaced.
    $dbPassword = if ($existing.ContainsKey('WM_DB_PASSWORD') -and $existing['WM_DB_PASSWORD']) {
        $existing['WM_DB_PASSWORD']
    }
    else {
        New-RandomPassword -Length 32
    }

    $pgPassword = if ($existing.ContainsKey('WM_PG_SUPERPASSWORD') -and $existing['WM_PG_SUPERPASSWORD']) {
        $existing['WM_PG_SUPERPASSWORD']
    }
    else {
        New-RandomPassword -Length 32
    }

    $jwtSecret = if ($existing.ContainsKey('JWT_SECRET') -and $existing['JWT_SECRET']) {
        $existing['JWT_SECRET']
    }
    else {
        New-RandomPassword -Length 64
    }

    $databaseUrl = "postgresql://wholesale:$(ConvertTo-UrlEncodedValue -Value $dbPassword)@127.0.0.1:$($script:DbPort)/wholesale_manager?schema=public"

    # The owner account is only seeded the first time. An existing owner keeps
    # the password of the running installation.
    $seedEmail = if ($AdminEmail) { $AdminEmail } elseif ($existing.ContainsKey('SEED_ADMIN_EMAIL') -and $existing['SEED_ADMIN_EMAIL']) { $existing['SEED_ADMIN_EMAIL'] } else { 'admin@wholesale.local' }
    $seedPassword = if ($AdminPassword) { $AdminPassword } elseif ($existing.ContainsKey('SEED_ADMIN_PASSWORD') -and $existing['SEED_ADMIN_PASSWORD']) { $existing['SEED_ADMIN_PASSWORD'] } else { New-RandomPassword -Length 16 }
    $seedName = if ($AdminName) { $AdminName } elseif ($existing.ContainsKey('SEED_ADMIN_NAME') -and $existing['SEED_ADMIN_NAME']) { $existing['SEED_ADMIN_NAME'] } else { 'Owner' }
    $seedShop = if ($ShopName) { $ShopName } elseif ($existing.ContainsKey('SEED_SHOP_NAME') -and $existing['SEED_SHOP_NAME']) { $existing['SEED_SHOP_NAME'] } else { 'Wholesale Manager' }

    @(
        '# Wholesale Manager configuration',
        '# Generated by the offline installer. Keep this file private.',
        'NODE_ENV=production',
        "PORT=$Port",
        'HOST=0.0.0.0',
        "DATABASE_URL=$databaseUrl",
        "JWT_SECRET=$jwtSecret",
        'SESSION_TTL_HOURS=12',
        'COOKIE_SECURE=false',
        'CORS_ORIGINS=*',
        'TRUST_PROXY=false',
        'LOG_LEVEL=info',
        'ENABLE_SWAGGER=false',
        "WM_DB_PASSWORD=$dbPassword",
        "WM_PG_SUPERPASSWORD=$pgPassword",
        "SEED_ADMIN_EMAIL=$seedEmail",
        "SEED_ADMIN_PASSWORD=$seedPassword",
        "SEED_ADMIN_NAME=`"$seedName`"",
        "SEED_SHOP_NAME=`"$seedShop`""
    ) | Write-TextFile -Path $script:EnvFile

    Write-Success 'Configuration written'

    # ----------------------------------------------------------------------
    # 5. PostgreSQL
    # ----------------------------------------------------------------------
    Write-Step 'Setting up the local database'

    $initdb = Join-Path $script:PgDir 'bin\initdb.exe'
    if (-not (Test-Path $initdb)) { throw 'initdb.exe is missing from the PostgreSQL payload.' }

    if (-not (Test-Path (Join-Path $script:PgDataDir 'PG_VERSION'))) {
        Write-Info 'Initialising the database cluster'
        # PostgreSQL refuses to run as an administrator, so the cluster is
        # created as the unprivileged service account.
        $servicePassword = Get-ServiceUserPassword
        $credential = New-Object System.Management.Automation.PSCredential(
            $script:ServiceUser,
            (ConvertTo-SecureString $servicePassword -AsPlainText -Force)
        )

        $passwordFile = Join-Path $env:TEMP 'wm-pg-superpassword.txt'
        Set-Content -Path $passwordFile -Value $pgPassword -Encoding ASCII

        $process = Start-Process -FilePath $initdb `
            -ArgumentList @('-D', $script:PgDataDir, '-U', 'postgres', '--pwfile', $passwordFile, '-E', 'UTF8', '--auth-host=scram-sha-256', '--auth-local=trust') `
            -Credential $credential -NoNewWindow -Wait -PassThru `
            -RedirectStandardOutput (Join-Path $env:TEMP 'wm-initdb-out.log') `
            -RedirectStandardError (Join-Path $env:TEMP 'wm-initdb-err.log')

        Remove-Item $passwordFile -Force -ErrorAction SilentlyContinue
        if ($process.ExitCode -ne 0) {
            $stderr = Get-Content (Join-Path $env:TEMP 'wm-initdb-err.log') -Raw -ErrorAction SilentlyContinue
            throw "initdb failed: $stderr"
        }
        Write-Success 'Database cluster created'
    }
    else {
        Write-Info 'Database cluster already exists'
    }

    # The database only listens on the loopback interface, never on the LAN.
    $postgresqlConf = Join-Path $script:PgDataDir 'postgresql.conf'
    if (Test-Path $postgresqlConf) {
        $conf = Get-Content $postgresqlConf
        $conf = $conf | ForEach-Object {
            if ($_ -match '^\s*#?\s*listen_addresses') { "listen_addresses = '127.0.0.1'" }
            elseif ($_ -match '^\s*#?\s*port\s*=') { "port = $($script:DbPort)" }
            else { $_ }
        }
        if ($conf -notcontains "listen_addresses = '127.0.0.1'") {
            $conf += "listen_addresses = '127.0.0.1'"
        }
        if ($conf -notcontains "port = $($script:DbPort)") {
            $conf += "port = $($script:DbPort)"
        }
        Write-TextFile -Path $postgresqlConf -Lines $conf
    }

    # ----------------------------------------------------------------------
    # 6. Services
    # ----------------------------------------------------------------------
    Write-Step 'Registering the Windows services'

    $nssm = Get-NssmExe
    $servicePassword = Get-ServiceUserPassword

    # --- PostgreSQL ---
    Remove-WmService -Name $script:DbServiceName
    $postgresExe = Join-Path $script:PgDir 'bin\postgres.exe'
    if (-not (Test-Path $postgresExe)) { throw "The PostgreSQL server is missing: $postgresExe" }

    & $nssm install $script:DbServiceName $postgresExe | Out-Null
    & $nssm set $script:DbServiceName AppParameters "-D `"$($script:PgDataDir)`"" | Out-Null
    & $nssm set $script:DbServiceName DisplayName $script:DbDisplayName | Out-Null
    & $nssm set $script:DbServiceName Description 'Local PostgreSQL database for Wholesale Manager (loopback only)' | Out-Null
    & $nssm set $script:DbServiceName ObjectName "$script:ServiceUser" $servicePassword | Out-Null
    & $nssm set $script:DbServiceName Start SERVICE_AUTO_START | Out-Null
    & $nssm set $script:DbServiceName AppStdout (Join-Path $script:LogDir 'postgres-stdout.log') | Out-Null
    & $nssm set $script:DbServiceName AppStderr (Join-Path $script:LogDir 'postgres-stderr.log') | Out-Null
    & $nssm set $script:DbServiceName AppRotateFiles 1 | Out-Null
    & $nssm set $script:DbServiceName AppRotateBytes 10485760 | Out-Null
    Write-Success "Service '$script:DbServiceName' registered"

    # --- API ---
    Remove-WmService -Name $script:AppServiceName
    $serverEntry = Join-Path $script:AppRoot 'apps\server\dist\index.js'
    if (-not (Test-Path $serverEntry)) { throw "The server entry point is missing: $serverEntry" }

    & $nssm install $script:AppServiceName (Get-NodeExe) | Out-Null
    & $nssm set $script:AppServiceName AppParameters (Quote-NssmArgument -Value $serverEntry) | Out-Null
    & $nssm set $script:AppServiceName DisplayName $script:AppDisplayName | Out-Null
    & $nssm set $script:AppServiceName Description 'Wholesale Manager API and web application' | Out-Null
    & $nssm set $script:AppServiceName AppDirectory $script:AppRoot | Out-Null
    & $nssm set $script:AppServiceName ObjectName "$script:ServiceUser" $servicePassword | Out-Null
    & $nssm set $script:AppServiceName Start SERVICE_AUTO_START | Out-Null
    & $nssm set $script:AppServiceName AppStdout (Join-Path $script:LogDir 'server-stdout.log') | Out-Null
    & $nssm set $script:AppServiceName AppStderr (Join-Path $script:LogDir 'server-stderr.log') | Out-Null
    & $nssm set $script:AppServiceName AppRotateFiles 1 | Out-Null
    & $nssm set $script:AppServiceName AppRotateBytes 10485760 | Out-Null
    & $nssm set $script:AppServiceName AppExit Default Restart | Out-Null
    & $nssm set $script:AppServiceName AppRestartDelay 5000 | Out-Null
    Write-Success "Service '$script:AppServiceName' registered"

    # Start the database and wait for it to accept connections.
    Start-Service -Name $script:DbServiceName
    if (-not (Wait-ServiceRunning -Name $script:DbServiceName -TimeoutSeconds 60)) {
        throw 'The database service did not start. See the logs in the data folder.'
    }
    Write-Success 'Database service started'

    # ----------------------------------------------------------------------
    # 7. Schema, role and owner account
    # ----------------------------------------------------------------------
    Write-Step 'Creating the database, the schema and the owner account'

    # The statements are written to a file, so the quoting of the password
    # inside the SQL is never a problem.
    $sqlFile = Join-Path $env:TEMP 'wm-create-database.sql'
    $escapedDbPassword = $dbPassword.Replace("'", "''")
    Write-TextFile -Path $sqlFile -Lines @(
        'DO $$',
        'BEGIN',
        "   IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wholesale') THEN",
        "      CREATE ROLE wholesale LOGIN PASSWORD '$escapedDbPassword';",
        '   ELSE',
        "      ALTER ROLE wholesale WITH LOGIN PASSWORD '$escapedDbPassword';",
        '   END IF;',
        'END',
        '$$;'
    )

    Invoke-Psql -File $sqlFile -Database 'postgres' -User 'postgres' -Password $pgPassword | Out-Null
    Remove-Item $sqlFile -Force -ErrorAction SilentlyContinue

    if (-not (Test-PsqlCondition -Sql "SELECT 1 FROM pg_database WHERE datname = 'wholesale_manager'" -Database 'postgres' -User 'postgres' -Password $pgPassword)) {
        Invoke-Psql -Sql 'CREATE DATABASE wholesale_manager OWNER wholesale' -Database 'postgres' -User 'postgres' -Password $pgPassword | Out-Null
    }
    Write-Success 'Database and role created'

    # The migrations are applied with the Prisma CLI from the application.
    Write-Info 'Applying the database migrations'
    $prismaCli = Join-Path $script:AppRoot 'node_modules\prisma\build\index.js'
    if (-not (Test-Path $prismaCli)) { throw "The Prisma CLI is missing: $prismaCli" }

    $appDir = $script:AppRoot
    $migrateEnvironment = @{ DATABASE_URL = $databaseUrl }

    # The migration engine for Windows travels with the payload, so the
    # installation works without an internet connection.
    $schemaEngine = Join-Path $runtime 'schema-engine.exe'
    if (Test-Path $schemaEngine) {
        $migrateEnvironment['PRISMA_SCHEMA_ENGINE_BINARY'] = $schemaEngine
    }

    Invoke-External -FilePath (Get-NodeExe) -Arguments @($prismaCli, 'migrate', 'deploy') `
        -WorkingDirectory $appDir `
        -Environment $migrateEnvironment | Out-Null
    Write-Success 'Migrations applied'

    Write-Info 'Creating the owner account'
    $seedScript = Join-Path $script:AppRoot 'apps\server\dist\scripts\seed.js'
    if (-not (Test-Path $seedScript)) { throw "The seed script is missing: $seedScript" }

    Invoke-External -FilePath (Get-NodeExe) -Arguments @($seedScript) `
        -WorkingDirectory $appDir `
        -Environment @{
            DATABASE_URL = $databaseUrl
            SEED_ADMIN_EMAIL = $seedEmail
            SEED_ADMIN_PASSWORD = $seedPassword
            SEED_ADMIN_NAME = $seedName
            SEED_SHOP_NAME = $seedShop
        } | Out-Null
    Write-Success "Owner account '$seedEmail' is ready"

    # ----------------------------------------------------------------------
    # 8. HTTPS
    # ----------------------------------------------------------------------
    $useHttps = -not $SkipHttps
    if ($useHttps) {
        Write-Step 'Creating the HTTPS certificate'

        $keyPath = Join-Path $script:CertDir 'server.key'
        $certPath = Join-Path $script:CertDir 'server.crt'

        if (-not (Test-Path $keyPath) -or -not (Test-Path $certPath)) {
            $hosts = @('localhost', '127.0.0.1')
            $ip = Get-LocalIPv4Address
            if ($ip) { $hosts += $ip }
            $computerName = $env:COMPUTERNAME.ToLower()
            $hosts += $computerName

            & (Join-Path $PSScriptRoot 'lib\Certificate.ps1') `
                -Hosts $hosts `
                -OutputDirectory $script:CertDir `
                -KeyPath $keyPath `
                -CertPath $certPath | Out-Null

            Write-Success 'Certificate created'
        }
        else {
            Write-Info 'Certificate already exists'
        }

        Set-AppEnv -Name 'SSL_KEY_PATH' -Value $keyPath
        Set-AppEnv -Name 'SSL_CERT_PATH' -Value $certPath
        Set-AppEnv -Name 'COOKIE_SECURE' -Value 'true'
        Write-Success 'HTTPS enabled'
    }
    else {
        Set-AppEnv -Name 'COOKIE_SECURE' -Value 'false'
        Write-Info 'HTTPS is disabled'
    }

    # ----------------------------------------------------------------------
    # 9. Firewall
    # ----------------------------------------------------------------------
    if (-not $SkipFirewall) {
        Write-Step 'Configuring the Windows firewall'
        & (Join-Path $PSScriptRoot 'lib\Firewall.ps1') -Port $Port
        Write-Success 'Firewall configured'
    }

    # ----------------------------------------------------------------------
    # 10. Start the application
    # ----------------------------------------------------------------------
    Write-Step 'Starting the application'

    Start-Service -Name $script:AppServiceName
    if (-not (Wait-ServiceRunning -Name $script:AppServiceName -TimeoutSeconds 60)) {
        throw 'The application service did not start. See the logs in the data folder.'
    }

    $scheme = if ($useHttps) { 'https' } else { 'http' }
    $healthUrl = "${scheme}://127.0.0.1:$Port/api/v1/health"
    if (-not (Wait-ApiHealthy -Url $healthUrl -TimeoutSeconds 60)) {
        throw "The API did not answer the health check on $healthUrl. See the logs in the data folder."
    }
    Write-Success 'The application is running'

    # ----------------------------------------------------------------------
    # 11. Shortcuts
    # ----------------------------------------------------------------------
    Write-Step 'Creating the shortcuts'

    $startMenu = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'
    $desktop = [Environment]::GetFolderPath('Desktop')

    # The desktop application of the payload is used when it was built for
    # Windows. Otherwise the application is opened in the default browser,
    # where it can be installed as an app.
    #
    # The launcher is a small command file in both cases, because the desktop
    # application needs to know the address of the local server.
    $desktopApp = Join-Path $script:AppRoot 'WholesaleManager.exe'
    $launcher = Join-Path $script:InstallDir 'OpenWholesaleManager.cmd'
    $appUrl = "${scheme}://127.0.0.1:$Port"

    if (Test-Path $desktopApp) {
        Write-TextFile -Path $launcher -Lines @(
            '@echo off',
            'rem Starts the Wholesale Manager desktop application.',
            ('set "WHOLESALE_APP_URL={0}"' -f $appUrl),
            ('start "{0}"' -f $desktopApp)
        )
    }
    else {
        Write-TextFile -Path $launcher -Lines @(
            '@echo off',
            'rem Opens the Wholesale Manager in the default browser.',
            ('start "{0}"' -f $appUrl)
        )
    }

    $shell = New-Object -ComObject WScript.Shell
    foreach ($shortcutPath in @(
            (Join-Path $startMenu 'Wholesale Manager.lnk'),
            (Join-Path $desktop 'Wholesale Manager.lnk')
        )) {
        $shortcut = $shell.CreateShortcut($shortcutPath)
        $shortcut.TargetPath = $launcher
        $shortcut.WorkingDirectory = $script:InstallDir
        $shortcut.Description = 'Wholesale Manager'
        $shortcut.Save()
    }

    Write-Success 'Shortcuts created'

    # ----------------------------------------------------------------------
    Write-Host ''
    Write-Host '============================================================' -ForegroundColor DarkCyan
    Write-Host '  Installation complete' -ForegroundColor Green
    Write-Host '============================================================' -ForegroundColor DarkCyan
    Write-Host ''
    Write-Host "  Application : ${scheme}://127.0.0.1:$Port"
    Write-Host "  Owner login : $seedEmail"
    Write-Host "  Data folder : $script:DataDir"
    Write-Host "  Logs        : $script:LogDir"
    Write-Host ''
    Write-Host '  Open the application on a phone by using the address of this' -ForegroundColor Gray
    Write-Host '  computer on the shop Wi-Fi (see docs/network-setup.md).' -ForegroundColor Gray
    Write-Host ''
}
catch {
    Write-Host ''
    Write-Error2 $_.Exception.Message
    Write-Error2 "The installation log is at $script:LogDir\installer.log"
    exit 1
}
