<#
.SYNOPSIS
    Updates an existing Wholesale Manager installation.

.DESCRIPTION
    The update replaces the application files with the ones from the new
    payload and applies the pending database migrations.

    The database, the backups and the configuration are never touched:
      - a backup is created before anything is changed
      - the application folder is replaced, the data folder is not
      - the pending migrations are applied with `prisma migrate deploy`, which
        only adds what is missing

.PARAMETER BackupKeep
    How many backups are kept after the update. Defaults to 14.
#>
[CmdletBinding()]
param(
    [int]$BackupKeep = 14
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  Wholesale Manager - update' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor DarkCyan

try {
    Assert-Administrator

    if (-not (Test-Path $script:EnvFile)) {
        throw "There is no installation at $script:InstallDir. Run Install.ps1 first."
    }

    $port = Get-AppEnv 'PORT'
    if (-not $port) { $port = $script:AppPort }
    $useHttps = (Get-AppEnv 'COOKIE_SECURE') -eq 'true'

    # ----------------------------------------------------------------------
    # 1. Back up before anything is changed
    # ----------------------------------------------------------------------
    Write-Step 'Creating a backup before the update'
    & (Join-Path $PSScriptRoot 'Backup.ps1') -Keep $BackupKeep | Out-Null
    Write-Success 'The backup is in place'

    # ----------------------------------------------------------------------
    # 2. Stop the application
    # ----------------------------------------------------------------------
    Write-Step 'Stopping the application'
    if (Test-ServiceExists -Name $script:AppServiceName) {
        Stop-Service -Name $script:AppServiceName -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 3
    }
    Write-Success 'The application is stopped'

    # ----------------------------------------------------------------------
    # 3. Replace the application files
    # ----------------------------------------------------------------------
    Write-Step 'Installing the new application files'

    $appPayload = $script:PayloadAppRoot
    if (-not (Test-Path $appPayload)) { throw "The application payload is missing: $appPayload" }

    # The application folder is replaced completely, but the data folder, the
    # backups and the configuration file are not part of it.
    #
    # The previous version is kept in `app.previous` until the new version
    # works, so a failed update can be undone.
    $staging = Join-Path $script:InstallDir 'app.new'
    $previous = Join-Path $script:InstallDir 'app.previous'
    if (Test-Path $staging) { Remove-Item -Path $staging -Recurse -Force }
    if (Test-Path $previous) { Remove-Item -Path $previous -Recurse -Force }
    Copy-Item -Path (Join-Path $appPayload '*') -Destination $staging -Recurse -Force

    # The configuration file lives in the application folder but belongs to the
    # customer, so it is carried over to the new files.
    $savedEnvContent = $null
    if (Test-Path $script:EnvFile) {
        $savedEnvContent = Get-Content -Path $script:EnvFile -Raw
    }

    if (Test-Path $script:AppRoot) {
        Move-Item -Path $script:AppRoot -Destination $previous
    }
    Move-Item -Path $staging -Destination $script:AppRoot
    Write-Success 'The new application files are in place'

    if ($savedEnvContent) {
        Write-TextFile -Path $script:EnvFile -Lines ($savedEnvContent -split "`r?`n")
    }

    # ----------------------------------------------------------------------
    # 4. Apply the migrations
    # ----------------------------------------------------------------------
    Write-Step 'Applying the database migrations'

    $databaseUrl = Get-AppEnv 'DATABASE_URL'
    if (-not $databaseUrl) { throw 'DATABASE_URL is missing from the configuration file.' }

    $prismaCli = Join-Path $script:AppRoot 'node_modules\prisma\build\index.js'
    if (-not (Test-Path $prismaCli)) { throw "The Prisma CLI is missing: $prismaCli" }

    $environment = @{ DATABASE_URL = $databaseUrl }

    # The migration engine for Windows travels with the payload, so the update
    # works without an internet connection.
    $schemaEngine = Join-Path $script:PayloadDataRoot 'schema-engine.exe'
    if (Test-Path $schemaEngine) {
        $environment['PRISMA_SCHEMA_ENGINE_BINARY'] = $schemaEngine
    }

    Invoke-External -FilePath (Get-NodeExe) -Arguments @($prismaCli, 'migrate', 'deploy') `
        -WorkingDirectory $script:AppRoot -Environment $environment | Out-Null
    Write-Success 'The migrations are applied'

    # ----------------------------------------------------------------------
    # 5. Start the application again
    # ----------------------------------------------------------------------
    Write-Step 'Starting the application'
    Start-Service -Name $script:AppServiceName
    if (-not (Wait-ServiceRunning -Name $script:AppServiceName -TimeoutSeconds 60)) {
        throw 'The application service did not start after the update.'
    }

    $scheme = if ($useHttps) { 'https' } else { 'http' }
    $healthUrl = "${scheme}://127.0.0.1:$port/api/v1/health"
    if (-not (Wait-ApiHealthy -Url $healthUrl -TimeoutSeconds 60)) {
        throw "The API did not answer the health check on $healthUrl."
    }
    Write-Success 'The application is running again'

    # The update worked, so the old version is not needed any more.
    $previousFolder = Join-Path $script:InstallDir 'app.previous'
    if (Test-Path $previousFolder) {
        Remove-Item -Path $previousFolder -Recurse -Force -ErrorAction SilentlyContinue
    }

    Write-Host ''
    Write-Host '  The update is complete.' -ForegroundColor Green
    Write-Host "  The backup is in $script:BackupDir" -ForegroundColor Gray
    Write-Host ''
}
catch {
    Write-Host ''
    Write-Error2 $_.Exception.Message
    Write-Error2 "The installation log is at $script:LogDir\installer.log"

    # The previous version is put back, so a failed update leaves a working
    # installation behind.
    $previous = Join-Path $script:InstallDir 'app.previous'
    if (Test-Path $previous) {
        try {
            Write-Info 'The previous version is being restored.'
            if (Test-Path $script:AppRoot) {
                Remove-Item -Path $script:AppRoot -Recurse -Force -ErrorAction SilentlyContinue
            }
            Move-Item -Path $previous -Destination $script:AppRoot

            if (Test-ServiceExists -Name $script:AppServiceName) {
                Start-Service -Name $script:AppServiceName -ErrorAction SilentlyContinue
                if (-not (Wait-ServiceRunning -Name $script:AppServiceName -TimeoutSeconds 60)) {
                    throw 'The restored version did not start.'
                }
            }
            $restoreScheme = if ($useHttps) { 'https' } else { 'http' }
            $restoreHealth = "${restoreScheme}://127.0.0.1:$port/api/v1/health"
            if (-not (Wait-ApiHealthy -Url $restoreHealth -TimeoutSeconds 60)) {
                throw "The restored version did not answer the health check on $restoreHealth."
            }
            Write-Success 'The previous version is back in place and running.'
        }
        catch {
            Write-Error2 "The previous version could not be restored automatically: $($_.Exception.Message)"
            Write-Error2 "It is still in $previous"
        }
    }

    Write-Error2 'The database backup of the run before the update is still available.'
    exit 1
}
