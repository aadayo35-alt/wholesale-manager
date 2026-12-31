<#
.SYNOPSIS
    Removes a Wholesale Manager installation from a Windows computer.

.DESCRIPTION
    The uninstaller stops and removes the Windows services, the shortcuts and
    the application files.

    The database, the backups and the certificate are kept by default, because
    a shop that reinstalls the application must not lose its data. The
    -RemoveData switch deletes the whole data folder, and -RemoveBackups
    deletes only the backups. Neither is done without being asked for.

.PARAMETER RemoveData
    Also delete the data folder, including the database.

.PARAMETER RemoveBackups
    Also delete the backup folder. The rest of the data is kept.

.PARAMETER RemoveServiceAccount
    Also delete the local service account.
#>
[CmdletBinding()]
param(
    [switch]$RemoveData,
    [switch]$RemoveBackups,
    [switch]$RemoveServiceAccount
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  Wholesale Manager - uninstall' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor DarkCyan

try {
    Assert-Administrator

    # ----------------------------------------------------------------------
    # 1. Stop the services
    # ----------------------------------------------------------------------
    Write-Step 'Stopping the services'

    if (Test-ServiceExists -Name $script:AppServiceName) {
        Stop-Service -Name $script:AppServiceName -Force -ErrorAction SilentlyContinue
    }
    if (Test-ServiceExists -Name $script:DbServiceName) {
        Stop-Service -Name $script:DbServiceName -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 3
    Write-Success 'The services are stopped'

    # ----------------------------------------------------------------------
    # 2. Remove the services
    # ----------------------------------------------------------------------
    Write-Step 'Removing the Windows services'
    Remove-WmService -Name $script:AppServiceName
    Remove-WmService -Name $script:DbServiceName
    Write-Success 'The services are removed'

    # ----------------------------------------------------------------------
    # 3. Remove the shortcuts
    # ----------------------------------------------------------------------
    Write-Step 'Removing the shortcuts'

    $startMenu = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'
    $desktop = [Environment]::GetFolderPath('Desktop')
    foreach ($shortcut in @(
            (Join-Path $startMenu 'Wholesale Manager.lnk'),
            (Join-Path $desktop 'Wholesale Manager.lnk')
        )) {
        if (Test-Path $shortcut) {
            Remove-Item -Path $shortcut -Force -ErrorAction SilentlyContinue
            Write-Info "Removed $(Split-Path -Leaf $shortcut)"
        }
    }
    Write-Success 'The shortcuts are removed'

    # ----------------------------------------------------------------------
    # 4. Remove the firewall rules
    # ----------------------------------------------------------------------
    Write-Step 'Removing the firewall rules'
    # The rule of the API carries the port in its name, so the rules of every
    # port that was ever used are removed.
    Get-NetFirewallRule -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like 'Wholesale Manager API*' } |
        Remove-NetFirewallRule -ErrorAction SilentlyContinue
    Get-NetFirewallRule -DisplayName 'Wholesale Manager - block database from the network' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    Write-Success 'The firewall rules are removed'

    # ----------------------------------------------------------------------
    # 5. Remove the application files
    # ----------------------------------------------------------------------
    Write-Step 'Removing the application files'
    if (Test-Path $script:InstallDir) {
        Remove-Item -Path $script:InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Success 'The application files are removed'

    # ----------------------------------------------------------------------
    # 6. The data folder
    # ----------------------------------------------------------------------
    if ($RemoveBackups) {
        Write-Step 'Removing the backups'
        if (Test-Path $script:BackupDir) {
            Remove-Item -Path $script:BackupDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        Write-Success 'The backups are removed'
    }

    if ($RemoveData) {
        Write-Step 'Removing the data folder'
        if (Test-Path $script:DataDir) {
            Remove-Item -Path $script:DataDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        Write-Success 'The data folder is removed'

        # The certificate is trusted in the store of the computer. It is only
        # removed together with the data, because the installation needs it.
        Write-Step 'Removing the trusted certificate'
        $rootStore = 'Cert:\LocalMachine\Root'
        Get-ChildItem -Path $rootStore -ErrorAction SilentlyContinue |
            Where-Object { $_.Subject -eq 'CN=Wholesale Manager, O=Wholesale Manager, L=Shop, C=PK' } |
            ForEach-Object { Remove-Item -Path $_.PSPath -Force -ErrorAction SilentlyContinue }
        Write-Success 'The trusted certificate is removed'
    }
    else {
        Write-Host ''
        Write-Host "  The data folder was kept: $script:DataDir" -ForegroundColor Yellow
        Write-Host '  It holds the database, the backups and the certificate.' -ForegroundColor Yellow
        Write-Host '  Use -RemoveData to delete it as well.' -ForegroundColor Yellow
    }

    # ----------------------------------------------------------------------
    # 7. The service account
    # ----------------------------------------------------------------------
    if ($RemoveServiceAccount) {
        Write-Step 'Removing the service account'
        if (Test-ServiceUserExists -Name $script:ServiceUser) {
            Remove-LocalUser -Name $script:ServiceUser -ErrorAction SilentlyContinue
        }
        Write-Success 'The service account is removed'
    }

    Write-Host ''
    Write-Host '  The uninstaller has finished.' -ForegroundColor Green
    Write-Host ''
}
catch {
    Write-Host ''
    Write-Error2 $_.Exception.Message
    exit 1
}
