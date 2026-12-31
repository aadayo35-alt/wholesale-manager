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
