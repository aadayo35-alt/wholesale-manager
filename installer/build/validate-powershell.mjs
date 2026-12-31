/**
 * Parses every PowerShell script of the installer and reports the syntax
 * errors with the file and the line they are on.
 *
 * The check uses the PowerShell parser itself, so it reports the same
 * messages the customer would see when a script is started.
 *
 * Usage:
 *   pwsh -NoProfile -File installer/build/validate-powershell.ps1
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const payloadDir = path.join(repoRoot, 'installer', 'payload');

async function findScripts(directory) {
  const found = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await findScripts(absolute)));
    } else if (entry.name.endsWith('.ps1')) {
      found.push(absolute);
    }
  }
  return found;
}

const scripts = await findScripts(payloadDir);
const script = `
$errors = $null
$failed = $false
foreach ($file in @(${scripts.map((file) => `'${file.replace(/'/g, "''")}'`).join(',')})) {
    $tokens = $null
    $parseErrors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$parseErrors) | Out-Null
    if ($parseErrors -and $parseErrors.Count -gt 0) {
        $failed = $true
        foreach ($parseError in $parseErrors) {
            Write-Output ("{0}:{1} {2}" -f $file, $parseError.Extent.StartLineNumber, $parseError.Message)
        }
    }
    else {
        Write-Output ("OK {0}" -f $file)
    }
}
if ($failed) { exit 1 }
`;

try {
  const output = execFileSync('/home/user/pwsh/pwsh', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
  });
  process.stdout.write(output);
} catch (error) {
  process.stdout.write(error.stdout ?? '');
  process.stderr.write(error.stderr ?? '');
  process.exit(1);
}
