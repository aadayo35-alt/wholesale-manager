<#
.SYNOPSIS
    Runs an installer script with the rights it needs.

.DESCRIPTION
    The command files in the root of the payload (Install.cmd, Update.cmd,
    Backup.cmd, Restore.cmd, Uninstall.cmd) call this script first.

    If the window is already running as administrator the target script is
    simply executed. Otherwise Windows is asked to start a new elevated
    PowerShell that runs the target script, and this process waits for it so
    the user still sees the result in the same window.

.PARAMETER Script
    The full path of the PowerShell script that should be run.

.PARAMETER ScriptArgs
    The arguments that are handed to the target script.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Script,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$ScriptArgs = @()
)

$ErrorActionPreference = 'Stop'

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Path -LiteralPath $Script)) {
    Write-Host "The script '$Script' was not found." -ForegroundColor Red
    exit 1
}

$scriptPath = (Resolve-Path -LiteralPath $Script).Path

# The arguments are joined into one string, because that is the only reliable
# way to keep a path with spaces intact on Windows PowerShell.
$argumentString = ''
foreach ($argument in $ScriptArgs) {
    if ($argument -match '\s') {
        $argumentString += " `"$argument`""
    }
    else {
        $argumentString += " $argument"
    }
}
$argumentString = $argumentString.Trim()

if (Test-IsAdministrator) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $scriptPath @ScriptArgs
    exit $LASTEXITCODE
}

Write-Host 'The installation needs administrator rights. Windows will ask for them.' -ForegroundColor Yellow

$elevatedArguments = "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`"$argumentString"
$process = Start-Process -FilePath 'powershell.exe' -ArgumentList $elevatedArguments -Verb RunAs -PassThru -Wait

exit $process.ExitCode
