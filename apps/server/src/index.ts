/**
 * Server entry point.
 */
// The client bootstrap must run before anything imports `@prisma/client`,
// otherwise an out of date client would already be in memory.
import './lib/ensure-prisma-client.js';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma, disconnectPrisma, assertPrismaClientIsCurrent } from './lib/prisma.js';
import { ensureDatabaseSchemaIsCurrent } from './lib/ensure-database-schema.js';
import { initSocket } from './lib/socket.js';

async function main(): Promise<void> {
  // A generated client that is older than the schema is reported here.
  //
  // The server keeps running on purpose: the shop has to be able to open the
  // other screens and to read the data that the client still knows. Only the
  // writes that touch a missing model fail, and those return one clear
  // instruction instead of a cryptic JavaScript error. Stopping the whole
  // server would turn one stale file into "no application at all".
  try {
    assertPrismaClientIsCurrent();
  } catch (error) {
    logger.error(error instanceof Error ? error.message : String(error));
  }

  // Fail fast with a clear message when the database is unreachable.
  try {
    await prisma.$connect();
    logger.info('Database connection established');
  } catch (error) {
    logger.error('Unable to connect to the database. Check DATABASE_URL and that PostgreSQL is running.', {
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }

  // The database has to have the columns the schema describes. When a
  // migration was not applied on this computer, the pending ones are applied
  // here - otherwise every query that touches the missing column fails with
  // "the column does not exist in the current database" (Prisma P2022).
  try {
    await ensureDatabaseSchemaIsCurrent();
  } catch (error) {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const app = createApp();

  // HTTPS is used when a local certificate is configured (required for the
  // PWA on phones). Otherwise the server listens on plain HTTP.
  const server = env.useHttps
    ? createHttpsServer(
        {
          key: readFileSync(env.SSL_KEY_PATH!),
          cert: readFileSync(env.SSL_CERT_PATH!),
        },
        app,
      )
    : createServer(app);

  initSocket(server);

  const protocol = env.useHttps ? 'https' : 'http';

  server.listen(env.PORT, env.HOST, () => {
    logger.info('Wholesale Manager API listening', {
      host: env.HOST,
      port: env.PORT,
      protocol,
      env: env.NODE_ENV,
      lanUrl: `${protocol}://<this-machine-ip>:${env.PORT}`,
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info('Shutting down', { signal });
    server.close();
    await disconnectPrisma();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
