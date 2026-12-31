/**
 * Prisma client bootstrap.
 *
 * The generated client lives inside `node_modules`, so it can easily be older
 * than the schema - after a `git pull` that added a model, or after an
 * install where `prisma generate` could not replace the query engine file
 * because another process still held it (a regular occurrence on Windows).
 *
 * A stale client fails at the first write with
 * "Cannot read properties of undefined (reading 'create')", which tells the
 * shop nothing. The client is therefore checked against the schema at boot
 * and the server refuses to start with one clear instruction instead.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { findMissing, modelsAndFieldsFromSchema } from './prisma-schema.js';

export const prisma = new PrismaClient({
  log: env.isDevelopment ? ['warn', 'error'] : ['error'],
});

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
 * Checks that the generated client matches the schema.
 *
 * @throws When the client is missing models or fields, with the command that
 *   fixes it.
 */
export function assertPrismaClientIsCurrent(): void {
  const schemaPath = findSchemaFile();
  if (!schemaPath) return;

  const generated = new Map<string, Set<string>>();
  for (const model of Prisma.dmmf?.datamodel?.models ?? []) {
    generated.set(
      model.name,
      new Set(model.fields.map((field) => field.name)),
    );
  }

  const missing = findMissing(modelsAndFieldsFromSchema(schemaPath), generated);
  if (missing.length === 0) return;

  throw new Error(
    `The generated Prisma Client is out of date (missing: ${missing.slice(0, 10).join(', ')}). ` +
      'Run "bunx prisma generate" in apps/server and start the server again.',
  );
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
