import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { verifyToken } from './auth.js';
import { db } from './db.js';
import { registerNotificationEmitter } from './services/notificationService.js';

let io: SocketIOServer | null = null;

export function initRealtime(httpServer: HttpServer, allowedOrigins: string[] | '*'): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  // Namespace principal authentifié (KDS, Dashboard, Livreurs)
  io.on('connection', (socket) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      (socket.handshake.headers.authorization?.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7)
        : undefined);

    const trackToken = socket.handshake.query?.trackingToken as string | undefined;

    if (trackToken) {
      // Connexion publique limitée exclusivement au suivi d'une livraison par jeton unique
      const del = db
        .prepare('SELECT id, tracking_token FROM deliveries WHERE tracking_token = ?')
        .get(String(trackToken)) as { id: string; tracking_token: string } | undefined;
      if (!del) {
        socket.disconnect(true);
        return;
      }
      socket.join(`track:${del.tracking_token}`);
      return;
    }

    if (!token) {
      socket.disconnect(true);
      return;
    }

    const payload = verifyToken(token);
    if (!payload) {
      socket.disconnect(true);
      return;
    }

    const sess = db
      .prepare('SELECT id, revoked_at FROM sessions WHERE id = ? AND user_id = ?')
      .get(payload.sessionId, payload.userId) as { id: string; revoked_at: string | null } | undefined;
    if (!sess || sess.revoked_at) {
      socket.disconnect(true);
      return;
    }

    socket.join(`tenant:${payload.tenantId}`);
    socket.join(`user:${payload.userId}`);
    if (['OWNER', 'ADMIN', 'KITCHEN', 'WAITER'].includes(payload.role)) {
      socket.join(`kds:${payload.tenantId}`);
    }
    if (payload.role === 'DELIVERY_DRIVER') {
      socket.join(`driver:${payload.userId}`);
    }
  });

  registerNotificationEmitter((tenantId, event, data, userId) => {
    if (!io) return;
    if (userId) io.to(`user:${userId}`).emit(event, data);
    else io.to(`tenant:${tenantId}`).emit(event, data);
  });

  return io;
}

export function emitKdsUpdate(tenantId: string, event: string, payload: unknown): void {
  io?.to(`kds:${tenantId}`).emit(event, payload);
  io?.to(`tenant:${tenantId}`).emit(event, payload);
}

export function emitDeliveryUpdate(
  tenantId: string,
  trackingToken: string,
  event: string,
  payload: unknown,
  driverUserId?: string | null
): void {
  io?.to(`tenant:${tenantId}`).emit(event, payload);
  io?.to(`track:${trackingToken}`).emit(event, payload);
  if (driverUserId) {
    io?.to(`driver:${driverUserId}`).emit(event, payload);
  }
}
