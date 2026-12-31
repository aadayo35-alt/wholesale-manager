<#
.SYNOPSIS
    Creates a backup of the Wholesale Manager database.

.DESCRIPTION
    The backup contains the whole database and the configuration file. It is
    written to the backup folder inside the data directory, which is never
    touched by a normal software update.

    Old backups are pruned, but the number of backups that are kept can be
    changed with -Keep. The backup folder is never emptied completely, so a
    machine that is used every day always keeps a usable restore point.

.PARAMETER Keep
    How many backups are kept. Defaults to 14 (two weeks of daily backups).

.PARAMETER OutputDirectory
    Where the backup is written. Defaults to the backup folder in the data
    directory.

.PARAMETER Label
    An optional label that is added to the file name.
#>
[CmdletBinding()]
param(
    [int]$Keep = 14,
    [string]$OutputDirectory,
    [string]$Label
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

if (-not $OutputDirectory) { $OutputDirectory = $script:BackupDir }
if (-not (Test-Path $OutputDirectory)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
}

Write-Step 'Creating the backup'

$pgPassword = Get-AppEnv 'WM_PG_SUPERPASSWORD'
if (-not $pgPassword) { throw 'WM_PG_SUPERPASSWORD is missing from the configuration file.' }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$name = "wholesale-manager-$stamp"
if ($Label) { $name += "-$Label" }
$dumpFile = Join-Path $OutputDirectory "$name.dump"
$configCopy = Join-Path $OutputDirectory "$name.env"

# The dump is written in the custom format, so it can be restored into an
# empty database with pg_restore.
$env:PGPASSWORD = $pgPassword
try {
    Invoke-External -FilePath (Get-PgDumpAllExe) `
        -Arguments @('-h', '127.0.0.1', '-p', $script:DbPort, '-U', 'postgres', '-Fc', '-f', $dumpFile) | Out-Null
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

if (-not (Test-Path $dumpFile)) { throw 'The backup file was not created.' }

# The configuration file is copied next to the dump, so a restore on another
# machine keeps the same secrets.
if (Test-Path $script:EnvFile) {
    Copy-Item -Path $script:EnvFile -Destination $configCopy -Force
}

$size = [math]::Round((Get-Item $dumpFile).Length / 1MB, 2)
Write-Success "Backup created: $dumpFile ($size MiB)"

# Prune the old backups.
$backups = Get-ChildItem -Path $OutputDirectory -Filter 'wholesale-manager-*.dump' |
    Sort-Object LastWriteTime -Descending
if ($backups.Count -gt $Keep) {
    foreach ($old in $backups[$Keep..($backups.Count - 1)]) {
        Remove-Item -Path $old.FullName -Force -ErrorAction SilentlyContinue
        $envCopy = $old.FullName -replace '\.dump$', '.env'
        Remove-Item -Path $envCopy -Force -ErrorAction SilentlyContinue
        Write-Info "Removed the old backup $(Split-Path -Leaf $old.FullName)"
    }
}

Write-Host ''
Write-Host "  Backup folder: $OutputDirectory" -ForegroundColor Gray
Write-Host "  Backups kept : $Keep" -ForegroundColor Gray
Write-Host ''
