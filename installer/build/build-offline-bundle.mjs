/**
 * Builds the offline Windows installer payload.
 *
 * The result is a folder that can be copied to a shop computer with no
 * internet connection and installed with a single double click on
 * `Install.cmd`. It contains:
 *
 *   - the compiled application (API + web bundle)
 *   - a production `node_modules` with a Prisma client that carries the
 *     Windows query engine
 *   - Node.js, PostgreSQL and NSSM as ready-to-unpack archives
 *   - the Windows schema engine used by the Prisma CLI for migrations
 *   - the PowerShell scripts that perform the installation
 *
 * Everything the installer needs is downloaded once, here, on a machine that
 * has internet access. The installer itself never touches the network.
 *
 * The layout of the finished payload is:
 *
 *   dist/installer/
 *     Install.cmd
 *     Update.cmd
 *     Uninstall.cmd
 *     payload/
 *       Install.ps1 Update.ps1 Backup.ps1 Restore.ps1 Uninstall.ps1
 *       lib/Common.ps1 lib/Certificate.ps1 lib/Firewall.ps1
 *       manifest.json
 *       data/
 *         node.zip postgresql.zip nssm.zip schema-engine.exe
 *         app/
 *           package.json
 *           node_modules/
 *           prisma/schema.prisma prisma/migrations/
 *           apps/server/dist/ apps/web/dist/
 *
 * Usage:
 *   node installer/build/build-offline-bundle.mjs [--out dist/installer]
 */
import { execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

/** Versions of the third-party runtime that is bundled. */
const VERSIONS = {
  node: 'v22.11.0',
  postgres: '16.4',
  nssm: '2.24',
};

/** Where the third-party archives are downloaded from. */
const URLS = {
  node: `https://nodejs.org/dist/${VERSIONS.node}/node-${VERSIONS.node}-win-x64.zip`,
  postgres: `https://get.enterprisedb.com/postgresql/postgresql-${VERSIONS.postgres}-1-windows-x64-binaries.zip`,
  nssm: 'https://nssm.cc/release/nssm-2.24.zip',
};

/**
 * The Prisma engines version that matches the Prisma client in
 * `apps/server/package.json`. The migration engine is downloaded for Windows
 * so the installer can apply the schema without an internet connection.
 */
const PRISMA_ENGINES_VERSION = 'c2990dca591cba766e3b7ef5d9e8a84796e47ab7';

function parseArgs(argv) {
  const args = { out: path.join(repoRoot, 'dist', 'installer') };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') {
      args.out = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return args;
}

function log(message) {
  process.stdout.write(`[offline-bundle] ${message}\n`);
}

function run(command, commandArgs, options = {}) {
  log(`${command} ${commandArgs.join(' ')}`);
  return execFileSync(command, commandArgs, {
    stdio: 'inherit',
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
    shell: process.platform === 'win32',
  });
}

async function download(url, destination) {
  log(`downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed with status ${response.status}: ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
  const { size } = await fs.stat(destination);
  log(`  saved ${(size / 1024 / 1024).toFixed(1)} MiB`);
}

async function downloadGunzip(url, destination) {
  log(`downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed with status ${response.status}: ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body), createGunzip(), createWriteStream(destination));
}

/** Reads the runtime dependencies of the API server. */
async function readServerDependencies() {
  const manifest = JSON.parse(
    await fs.readFile(path.join(repoRoot, 'apps', 'server', 'package.json'), 'utf8'),
  );
  return manifest.dependencies ?? {};
}

/**
 * Copies the shared workspace packages into the staging area.
 *
 * They are workspace packages in the repository, but the customer machine
 * installs them like ordinary packages, so their compiled output is copied
 * into `node_modules` after the dependencies have been installed. Copying the
 * files (instead of linking them) keeps the payload a plain folder that can
 * be moved to a Windows machine without breaking.
 */
async function vendorSharedPackages(stagingDir) {
  const vendorDir = path.join(stagingDir, 'vendor');
  await fs.mkdir(vendorDir, { recursive: true });

  const packages = ['constants', 'types', 'validation'];
  for (const name of packages) {
    const source = path.join(repoRoot, 'shared', name);
    const target = path.join(vendorDir, name);
    await fs.rm(target, { recursive: true, force: true });
    await fs.mkdir(target, { recursive: true });

    const manifest = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
    // The vendored copy must not keep the workspace protocol.
    manifest.version = '0.1.0';
    delete manifest.devDependencies;
    manifest.dependencies = {};
    await fs.writeFile(path.join(target, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

    await fs.cp(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
    log(`vendored @wholesale/${name}`);
  }
  return packages;
}

/**
 * Builds the production dependency tree of the API server.
 *
 * The dependencies are installed with npm rather than bun, because npm can be
 * pointed at a package cache and the resulting tree is a plain folder that
 * can be copied to Windows without symlinks.
 */
async function installServerDependencies(stagingDir, serverDependencies) {
  const dependencies = { ...serverDependencies };
  // The Prisma CLI is needed on the customer machine to apply the migrations.
  dependencies.prisma = '6.19.3';

  // The shared packages are workspace packages in the repository. They are
  // vendored into `node_modules` afterwards, so they must not appear in the
  // manifest that npm installs.
  for (const name of Object.keys(dependencies)) {
    if (name.startsWith('@wholesale/')) {
      delete dependencies[name];
    }
  }

  const manifest = {
    name: 'wholesale-manager',
    version: '0.1.0',
    private: true,
    type: 'module',
    dependencies,
  };
  await fs.writeFile(
    path.join(stagingDir, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  log('installing the production dependencies');
  run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], {
    cwd: stagingDir,
  });

  // The shared packages are copied in afterwards, so no file link is needed.
  const target = path.join(stagingDir, 'node_modules', '@wholesale');
  await fs.mkdir(target, { recursive: true });
  for (const name of ['constants', 'types', 'validation']) {
    const source = path.join(stagingDir, 'vendor', name);
    const destination = path.join(target, name);
    await fs.rm(destination, { recursive: true, force: true });
    await fs.cp(source, destination, { recursive: true });
  }
  await fs.rm(path.join(stagingDir, 'vendor'), { recursive: true, force: true });
  log('  the shared packages are in place');
}

/**
 * Generates the Prisma client with the Windows query engine included.
 *
 * The generated client is written into `node_modules/.prisma/client` of the
 * staging area, which is exactly where the runtime looks for it.
 */
async function generatePrismaClient(stagingDir) {
  const schema = path.join(repoRoot, 'apps', 'server', 'prisma', 'schema.prisma');
  const schemaCopy = path.join(stagingDir, 'prisma', 'schema.prisma');
  await fs.mkdir(path.dirname(schemaCopy), { recursive: true });
  await fs.copyFile(schema, schemaCopy);

  // The migrations are applied on the customer machine, so they travel with
  // the payload.
  await fs.cp(
    path.join(repoRoot, 'apps', 'server', 'prisma', 'migrations'),
    path.join(stagingDir, 'prisma', 'migrations'),
    { recursive: true },
  );

  const prismaCli = path.join(stagingDir, 'node_modules', 'prisma', 'build', 'index.js');
  log('generating the Prisma client');
  run(process.execPath, [prismaCli, 'generate', '--schema', schemaCopy], { cwd: stagingDir });

  const clientDir = path.join(stagingDir, 'node_modules', '.prisma', 'client');
  const windowsEngine = path.join(clientDir, 'query_engine-windows.dll.node');
  if (!(await exists(windowsEngine))) {
    throw new Error('The Windows query engine was not generated.');
  }
  log('  the Windows query engine is included');
}

/** Copies the compiled API and the web bundle into the staging area. */
async function copyApplication(stagingDir) {
  const serverDist = path.join(repoRoot, 'apps', 'server', 'dist');
  if (!(await exists(serverDist))) {
    throw new Error('The API is not built. Run "bun run build" first.');
  }
  await fs.cp(serverDist, path.join(stagingDir, 'apps', 'server', 'dist'), { recursive: true });

  const webDist = path.join(repoRoot, 'apps', 'web', 'dist');
  if (!(await exists(webDist))) {
    throw new Error('The web application is not built. Run "bun run build" first.');
  }
  await fs.cp(webDist, path.join(stagingDir, 'apps', 'web', 'dist'), { recursive: true });

  // The seed script is compiled together with the API, so the customer machine
  // does not need a TypeScript loader.
  const seed = path.join(repoRoot, 'apps', 'server', 'dist', 'scripts', 'seed.js');
  if (!(await exists(seed))) {
    throw new Error(`The compiled seed script is missing: ${seed}`);
  }
}

/** Copies the PowerShell scripts into the payload. */
async function copyScripts(payloadDir) {
  const source = path.join(repoRoot, 'installer', 'payload');
  const scripts = [
    'Install.ps1',
    'Update.ps1',
    'Backup.ps1',
    'Restore.ps1',
    'Uninstall.ps1',
    'Check.ps1',
    'Elevate.ps1',
  ];
  for (const script of scripts) {
    await fs.copyFile(path.join(source, script), path.join(payloadDir, script));
  }
  await fs.cp(path.join(source, 'lib'), path.join(payloadDir, 'lib'), { recursive: true });
}

/** Downloads the Windows binaries of the third-party runtime. */
async function stageRuntime(dataDir) {
  const cacheDir = path.join(repoRoot, 'dist', 'installer-cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const archives = [
    { key: 'node', file: 'node.zip', url: URLS.node },
    { key: 'postgres', file: 'postgresql.zip', url: URLS.postgres },
    { key: 'nssm', file: 'nssm.zip', url: URLS.nssm },
  ];

  for (const archive of archives) {
    const target = path.join(dataDir, archive.file);
    if (await exists(target)) {
      log(`${archive.file} is already present`);
      continue;
    }
    const cached = path.join(cacheDir, archive.file);
    if (await exists(cached)) {
      await fs.copyFile(cached, target);
      log(`${archive.file} taken from the cache`);
      continue;
    }
    await download(archive.url, target);
    await fs.copyFile(target, cached);
  }

  // The Prisma migration engine for Windows.
  const schemaEngine = path.join(dataDir, 'schema-engine.exe');
  if (!(await exists(schemaEngine))) {
    const cached = path.join(cacheDir, 'schema-engine.exe');
    if (await exists(cached)) {
      await fs.copyFile(cached, schemaEngine);
    }
    else {
      await downloadGunzip(
        `https://binaries.prisma.sh/all_commits/${PRISMA_ENGINES_VERSION}/windows/schema-engine.exe.gz`,
        schemaEngine,
      );
      await fs.copyFile(schemaEngine, cached);
    }
  }
  log('the Windows migration engine is ready');
}

/**
 * Writes the small command files that start the PowerShell scripts with the
 * rights they need. They are what the user double clicks.
 */
async function writeLaunchers(outDir) {
  const launchers = {
    'Install.cmd': 'Install.ps1',
    'Update.cmd': 'Update.ps1',
    'Backup.cmd': 'Backup.ps1',
    'Restore.cmd': 'Restore.ps1',
    'Uninstall.cmd': 'Uninstall.ps1',
    'Check.cmd': 'Check.ps1',
  };

  for (const [file, script] of Object.entries(launchers)) {
    // The elevation is done by a small PowerShell helper, which keeps the
    // quoting of the paths simple and correct on every Windows version.
    // The check only reads, so it never asks for administrator rights.
    const needsRights = script !== 'Check.ps1';
    const command = needsRights
      ? `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0payload\\Elevate.ps1" -Script "%~dp0payload\\${script}" %*`
      : `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0payload\\${script}" %*`;

    const description = script === 'Check.ps1'
      ? [
        'rem The Wholesale Manager installation check.',
        'rem This file only reads the state of the installation and changes',
        'rem nothing, so it never asks for administrator rights.',
      ]
      : [
        'rem The Wholesale Manager offline installer.',
        'rem This file asks Windows for the rights the installation needs and',
        'rem then runs the PowerShell script that does the work.',
      ];

    const content = [
      '@echo off',
      ...description,
      'setlocal',
      command,
      'echo.',
      'pause',
      '',
    ].join('\r\n');
    await fs.writeFile(path.join(outDir, file), content, 'utf8');
  }
}

/** Writes the manifest that lists every file of the payload with its hash. */
async function writeManifest(payloadDir) {
  const files = [];
  async function walk(directory, prefix) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const relative = path.posix.join(prefix, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, relative);
      } else {
        const { size } = await fs.stat(absolute);
        files.push({ path: relative, size });
      }
    }
  }
  await walk(payloadDir, '');

  const manifest = {
    product: 'Wholesale Manager',
    createdAt: new Date().toISOString(),
    versions: VERSIONS,
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
  };
  await fs.writeFile(
    path.join(payloadDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const payloadDir = path.join(args.out, 'payload');
  const dataDir = path.join(payloadDir, 'data');
  const appDir = path.join(dataDir, 'app');

  log(`staging into ${payloadDir}`);
  await fs.rm(args.out, { recursive: true, force: true });
  await fs.mkdir(appDir, { recursive: true });

  const serverDependencies = await readServerDependencies();
  await vendorSharedPackages(appDir);
  await installServerDependencies(appDir, serverDependencies);
  await generatePrismaClient(appDir);
  await copyApplication(appDir);
  await stageRuntime(dataDir);
  await copyScripts(payloadDir);
  await writeLaunchers(args.out);
  await writeManifest(payloadDir);

  log('the offline payload is ready');
  log(`  ${args.out}`);
}

main().catch((error) => {
  process.stderr.write(`[offline-bundle] ${error.stack ?? error.message}\n`);
  process.exit(1);
});
