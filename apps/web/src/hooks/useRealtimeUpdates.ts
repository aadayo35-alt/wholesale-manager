/**
 * Real-time connection.
 *
 * The server pushes a lightweight "something changed" signal; the client then
 * invalidates the relevant queries. This keeps the socket protocol tiny and
 * avoids duplicating business logic over the wire.
 */
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { SOCKET_EVENTS } from '@wholesale/constants';
import { API_BASE_URL } from '@/lib/apiConfig';

let socket: Socket | null = null;

function getSocket(): Socket {
  if (!socket) {
    socket = io(API_BASE_URL || window.location.origin, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
    });
  }
  return socket;
}

export function useRealtimeUpdates(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const instance = getSocket();

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: ['ledger'] });
    };

    instance.on(SOCKET_EVENTS.DASHBOARD_UPDATED, invalidate);
    instance.on(SOCKET_EVENTS.STOCK_UPDATED, invalidate);
    instance.on(SOCKET_EVENTS.SALE_CREATED, invalidate);
    instance.on(SOCKET_EVENTS.PURCHASE_CREATED, invalidate);
    instance.on(SOCKET_EVENTS.PAYMENT_CREATED, invalidate);
    instance.on(SOCKET_EVENTS.ADJUSTMENT_CREATED, invalidate);
    instance.on(SOCKET_EVENTS.RETURN_CREATED, invalidate);

    return () => {
      instance.off(SOCKET_EVENTS.DASHBOARD_UPDATED, invalidate);
      instance.off(SOCKET_EVENTS.STOCK_UPDATED, invalidate);
      instance.off(SOCKET_EVENTS.SALE_CREATED, invalidate);
      instance.off(SOCKET_EVENTS.PURCHASE_CREATED, invalidate);
      instance.off(SOCKET_EVENTS.PAYMENT_CREATED, invalidate);
      instance.off(SOCKET_EVENTS.ADJUSTMENT_CREATED, invalidate);
      instance.off(SOCKET_EVENTS.RETURN_CREATED, invalidate);
    };
  }, [queryClient]);
}
