import { io, type Socket } from 'socket.io-client';
import { getStoredToken } from './api';

export function createRealtimeSocket(trackingToken?: string): Socket {
  const token = getStoredToken();
  return io('/', {
    path: '/socket.io',
    auth: trackingToken ? undefined : { token },
    query: trackingToken ? { trackingToken } : undefined,
    transports: ['websocket', 'polling'],
  });
}
