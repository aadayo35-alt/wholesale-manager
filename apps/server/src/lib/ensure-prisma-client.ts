/**
 * Keeps the generated Prisma Client in step with the schema.
 *
 * The generated client lives inside `node_modules`, so it can easily be older
 * than the schema - after a `git pull` that added a model, or after an
 * install where `prisma generate` could not replace the query engine file
 * because another process still held it (a regular occurrence on Windows).
 *
 * A stale client fails at the first write with
 * "Cannot read properties of undefined (reading 'create')" - an error the shop
 * cannot act on. This module therefore compares the schema with the generated
 * client and regenerates the client when they differ.
 *
 * It must not import `@prisma/client`: it has to run before the application
 * loads the client, otherwise the old copy would already be in memory.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { env } from '../config/env.js';
import { logger } from './logger.js';
import { findMissing, modelsAndFieldsFromSchema } from './prisma-schema.js';

const require = createRequire(import.meta.url);

/**
 * The schema file of the installation.
 *
 * In development it sits next to the server, in a packaged installation it
 * sits at the root of the application folder.
 */
function findSchemaFile(): string | null {
  const candidates = [
    path.join(env.serverRoot, 'prisma', 'schema.prisma'),
    path.join(env.repoRoot, 'prisma', 'schema.prisma'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * The folder holding the generated client.
 *
 * Prisma writes it next to the `@prisma/client` package, inside the same
 * `node_modules` folder - which differs between a flat npm install and the
 * isolated layout bun uses.
 */
function findGeneratedClientFolder(): string | null {
  let packageEntry: string;
  try {
    packageEntry = require.resolve('@prisma/client');
  } catch {
    return null;
  }

  const packageFolder = path.dirname(packageEntry);
  const candidates = [
    path.resolve(packageFolder, '..', '..', '.prisma', 'client'),
    path.resolve(packageFolder, '..', '.prisma', 'client'),
    path.resolve(env.repoRoot, 'node_modules', '.prisma', 'client'),
  ];

  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'schema.prisma'))) return candidate;
  }

  return null;
}

/** Runs `prisma generate` through the helper that also explains Windows lock errors. */
function regenerateClient(): boolean {
  const script = path.join(env.serverRoot, 'scripts', 'generate-client.mjs');
  const result = spawnSync(process.execPath, [script, '--strict'], {
    cwd: env.serverRoot,
    stdio: 'inherit',
  });
  return result.status === 0;
}

/**
 * Regenerates the client when the schema has moved ahead of it.
 *
 * A failure is reported but never fatal: the server still starts, and the
 * first write that touches a missing model returns one clear instruction
 * instead of a cryptic JavaScript error.
 */
export function ensurePrismaClientIsCurrent(): void {
  const schemaPath = findSchemaFile();
  if (!schemaPath) return;

  const expected = modelsAndFieldsFromSchema(schemaPath);
  const generatedFolder = findGeneratedClientFolder();

  if (generatedFolder) {
    const missing = findMissing(
      expected,
      modelsAndFieldsFromSchema(path.join(generatedFolder, 'schema.prisma')),
    );
    if (missing.length === 0) return;

    logger.warn('The generated Prisma Client is out of date, regenerating it', {
      missing: missing.slice(0, 10),
    });
  } else {
    logger.warn('No generated Prisma Client found, generating it now');
  }

  // The escape hatch is used by the tests, which check the behaviour of a
  // stale client without running the generator.
  if (process.env.WM_SKIP_PRISMA_REGENERATE === '1') {
    logger.warn('Skipping the regeneration because WM_SKIP_PRISMA_REGENERATE=1 is set');
    return;
  }

  if (!regenerateClient()) {
    logger.error(
      'The Prisma Client could not be regenerated. Close every running dev server and run "bunx prisma generate" in apps/server.',
    );
  }
}

// The check runs while this module is loaded, which happens before anything
// imports `@prisma/client`.
ensurePrismaClientIsCurrent();
