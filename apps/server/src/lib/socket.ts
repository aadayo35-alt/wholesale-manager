/**
 * Socket.IO real-time channel.
 *
 * Clients receive a lightweight "data changed" signal and then re-fetch the
 * affected endpoint. This keeps the payload small and avoids duplicating
 * business logic between HTTP and sockets.
 */
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { SOCKET_EVENTS } from '@wholesale/constants';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let io: Server | null = null;

export function initSocket(server: HttpServer): Server {
  io = new Server(server, {
    cors: {
      origin: env.corsOrigins === '*' ? '*' : env.corsOrigins,
      credentials: true,
    },
    // Long polling fallback keeps the connection working on flaky Wi-Fi.
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket) => {
    logger.debug('Socket connected', { id: socket.id });
    socket.emit('connected', { timestamp: new Date().toISOString() });
  });

  return io;
}

export function broadcast(event: string, payload: unknown): void {
  io?.emit(event, payload);
}

export const events = SOCKET_EVENTS;
