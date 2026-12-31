<#
.SYNOPSIS
    Restores a backup of the Wholesale Manager database.

.DESCRIPTION
    The selected backup replaces the current database. The current data is
    backed up first, so a restore can be undone.

    The application service is stopped while the restore runs and started
    again afterwards.

.PARAMETER BackupFile
    The backup to restore. Defaults to the newest backup in the backup folder.

.PARAMETER SkipBackup
    Do not create a safety backup before the restore.
#>
[CmdletBinding()]
param(
    [string]$BackupFile,
    [switch]$SkipBackup
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Write-Step 'Preparing the restore'

if (-not $BackupFile) {
    $newest = Get-ChildItem -Path $script:BackupDir -Filter 'wholesale-manager-*.dump' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $newest) {
        throw "No backup was found in $script:BackupDir"
    }
    $BackupFile = $newest.FullName
}

if (-not (Test-Path $BackupFile)) { throw "The backup file does not exist: $BackupFile" }
Write-Info "Restoring from $(Split-Path -Leaf $BackupFile)"

if (-not $SkipBackup) {
    & (Join-Path $PSScriptRoot 'Backup.ps1') | Out-Null
    Write-Success 'A safety backup was created before the restore'
}

$pgPassword = Get-AppEnv 'WM_PG_SUPERPASSWORD'
if (-not $pgPassword) { throw 'WM_PG_SUPERPASSWORD is missing from the configuration file.' }

# The application must not write to the database while it is replaced.
Write-Step 'Stopping the application'
if (Test-ServiceExists -Name $script:AppServiceName) {
    Stop-Service -Name $script:AppServiceName -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

Write-Step 'Restoring the database'

$env:PGPASSWORD = $pgPassword
try {
    # The database is dropped and recreated, so the restore always ends in a
    # clean state.
    Invoke-Psql -Sql 'DROP DATABASE IF EXISTS wholesale_manager WITH (FORCE);' -User 'postgres' -Password $pgPassword | Out-Null
    Invoke-Psql -Sql 'CREATE DATABASE wholesale_manager OWNER wholesale;' -User 'postgres' -Password $pgPassword | Out-Null

    $pgRestore = Join-Path $script:PgDir 'bin\pg_restore.exe'
    if (-not (Test-Path $pgRestore)) { throw "pg_restore.exe is missing: $pgRestore" }

    # A failing restore must not be reported as a successful one, so the
    # error is not suppressed here.
    Invoke-External -FilePath $pgRestore `
        -Arguments @('-h', '127.0.0.1', '-p', $script:DbPort, '-U', 'postgres', '-d', 'wholesale_manager', '--no-owner', '--no-privileges', '--exit-on-error', $BackupFile) |
        Out-Null

    # The ownership of the restored tables belongs to the application role.
    Invoke-Psql -Sql 'GRANT ALL ON SCHEMA public TO wholesale;' -Database 'wholesale_manager' -User 'postgres' -Password $pgPassword | Out-Null
    Invoke-Psql -Sql 'GRANT ALL ON ALL TABLES IN SCHEMA public TO wholesale;' -Database 'wholesale_manager' -User 'postgres' -Password $pgPassword | Out-Null
    Invoke-Psql -Sql 'GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO wholesale;' -Database 'wholesale_manager' -User 'postgres' -Password $pgPassword | Out-Null
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

Write-Success 'The database was restored'

Write-Step 'Starting the application'
Start-Service -Name $script:AppServiceName
if (-not (Wait-ServiceRunning -Name $script:AppServiceName -TimeoutSeconds 60)) {
    throw 'The application service did not start after the restore.'
}

Write-Host ''
Write-Host '  The restore is complete.' -ForegroundColor Green
Write-Host ''
