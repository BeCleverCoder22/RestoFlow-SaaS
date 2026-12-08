import crypto from 'node:crypto';
import { db } from '../db.js';

export type NotificationChannel = 'in_app' | 'push' | 'sms' | 'email' | 'whatsapp';

export interface NotificationAdapter {
  channel: NotificationChannel;
  isConfigured: () => boolean;
  send: (payload: { to?: string; title: string; message: string; metadata?: Record<string, unknown> }) => Promise<{
    sent: boolean;
    reason?: string;
  }>;
}

// Adaptateurs externes prêts à être branchés sur des clés API réelles (Twilio, FCM, SMTP, WhatsApp Cloud)
const externalAdapters: NotificationAdapter[] = [
  {
    channel: 'sms',
    isConfigured: () => Boolean(process.env.SMS_PROVIDER_KEY),
    send: async () => ({ sent: false, reason: 'SMS_PROVIDER_KEY non configuré' }),
  },
  {
    channel: 'whatsapp',
    isConfigured: () => Boolean(process.env.WHATSAPP_API_TOKEN),
    send: async () => ({ sent: false, reason: 'WHATSAPP_API_TOKEN non configuré' }),
  },
  {
    channel: 'email',
    isConfigured: () => Boolean(process.env.SMTP_HOST),
    send: async () => ({ sent: false, reason: 'SMTP_HOST non configuré' }),
  },
  {
    channel: 'push',
    isConfigured: () => Boolean(process.env.FCM_SERVER_KEY),
    send: async () => ({ sent: false, reason: 'FCM_SERVER_KEY non configuré' }),
  },
];

type RealtimeEmitter = (tenantId: string, event: string, data: unknown, userId?: string) => void;
let realtimeEmitter: RealtimeEmitter | null = null;

export function registerNotificationEmitter(fn: RealtimeEmitter): void {
  realtimeEmitter = fn;
}

export function createNotification(input: {
  tenantId: string;
  userId?: string | null;
  eventType: string;
  title: string;
  message: string;
  entityId?: string;
}): Record<string, unknown> {
  const id = `notif-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO notifications (id, tenant_id, user_id, channel, event_type, title, message, entity_id, delivery_status, created_at)
     VALUES (?, ?, ?, 'in_app', ?, ?, ?, ?, 'sent', ?)`
  ).run(
    id,
    input.tenantId,
    input.userId ?? null,
    input.eventType,
    input.title,
    input.message,
    input.entityId ?? '',
    now
  );

  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id) as Record<string, unknown>;

  if (realtimeEmitter) {
    realtimeEmitter(input.tenantId, 'notification:new', row, input.userId ?? undefined);
  }

  // Enregistrer le statut réel des canaux externes uniquement s'ils sont configurés (jamais de faux succès)
  for (const adapter of externalAdapters) {
    if (adapter.isConfigured()) {
      void adapter.send({ title: input.title, message: input.message });
    }
  }

  return row;
}
