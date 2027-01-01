/**
 * Health controller - used by the installer, the PWA client and monitoring.
 */
import type { Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import type { HealthResponse } from '@wholesale/types';
import { env } from '../config/env.js';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const startedAt = Date.now();
  let databaseStatus: HealthResponse['checks']['database'] = {
    status: 'down',
    latencyMs: 0,
    message: 'Database not reachable',
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseStatus = { status: 'up', latencyMs: Date.now() - startedAt };

    // The name of the database is only reported when it is asked for, so a
    // normal installation does not tell anything about its own setup. The
    // browser verification scripts use it to make sure they never write into
    // the database of the shop.
    if (env.EXPOSE_DATABASE_NAME) {
      const rows = await prisma.$queryRawUnsafe<{ name: string }[]>(
        'SELECT current_database() AS name',
      );
      databaseStatus.name = rows[0]?.name ?? '';
    }
  } catch (error) {
    databaseStatus = {
      status: 'down',
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : 'Unknown database error',
    };
  }

  const payload: HealthResponse = {
    status: databaseStatus.status === 'up' ? 'ok' : 'degraded',
    service: 'wholesale-manager-api',
    version: '0.1.0',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    checks: { database: databaseStatus },
  };

  res.status(databaseStatus.status === 'up' ? 200 : 503).json(payload);
}
