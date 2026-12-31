<#
.SYNOPSIS
    Installs and configures PostgreSQL for a Wholesale Manager installation.

.DESCRIPTION
    Creates the database role and the database used by the API, and applies
    the pending Prisma migrations. The script is idempotent: running it twice
    does not break an existing installation.

.PARAMETER Superuser
    PostgreSQL superuser to run the SQL as. Defaults to "postgres".

.PARAMETER DbPassword
    Password for the application database role.

.EXAMPLE
    .\setup-database.ps1 -DbPassword "strong-password"
#>
[CmdletBinding()]
param(
    [string]$Superuser = 'postgres',
    [Parameter(Mandatory = $true)]
    [string]$DbPassword,
    [string]$DbName = 'wholesale_manager',
    [string]$DbUser = 'wholesale',
    [string]$PsqlPath = 'C:\Program Files\PostgreSQL\16\bin\psql.exe',
    [string]$RepositoryRoot = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
)

$ErrorActionPreference = 'Stop'

function Invoke-Psql {
    param(
        [Parameter(Mandatory = $true)][string]$Sql,
        [string]$Database = 'postgres'
    )

    $env:PGPASSWORD = $env:PGPASSWORD_SUPERUSER
    & $PsqlPath -h 127.0.0.1 -U $Superuser -d $Database -v ON_ERROR_STOP=1 -c $Sql
    if ($LASTEXITCODE -ne 0) {
        throw "psql failed with exit code $LASTEXITCODE"
    }
}

Write-Host '== Wholesale Manager - database setup ==' -ForegroundColor Cyan

if (-not (Test-Path $PsqlPath)) {
    Write-Host "psql not found at $PsqlPath" -ForegroundColor Yellow
    Write-Host 'Install PostgreSQL 16 from https://www.postgresql.org/download/windows/ and re-run with -PsqlPath.' -ForegroundColor Yellow
    exit 1
}

# The superuser password is read from the environment so it never appears in
# the shell history or in the PowerShell transcript.
if (-not $env:PGPASSWORD_SUPERUSER) {
    $secure = Read-Host -Prompt 'PostgreSQL superuser password' -AsSecureString
    $env:PGPASSWORD_SUPERUSER = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    )
}

Write-Host 'Creating role and database (if they do not exist)...'
$escapedPassword = $DbPassword.Replace("'", "''")
Invoke-Psql -Sql "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DbUser') THEN CREATE ROLE $DbUser LOGIN PASSWORD '$escapedPassword'; END IF; END \$\$;"
Invoke-Psql -Sql "SELECT 'CREATE DATABASE $DbName OWNER $DbUser' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DbName')\gexec"

Write-Host 'Applying database migrations...'
Push-Location (Join-Path $RepositoryRoot 'apps/server')
try {
    $env:DATABASE_URL = "postgresql://$DbUser`:$DbPassword@127.0.0.1:5432/$DbName`?schema=public"
    bun run db:deploy
    if ($LASTEXITCODE -ne 0) { throw 'Migrations failed' }

    Write-Host 'Seeding shop profile and owner account...'
    bun run db:seed
    if ($LASTEXITCODE -ne 0) { throw 'Seeding failed' }
}
finally {
    Pop-Location
    Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'Database setup complete.' -ForegroundColor Green
Write-Host "DATABASE_URL=postgresql://$DbUser`:$DbPassword@127.0.0.1:5432/$DbName`?schema=public"
