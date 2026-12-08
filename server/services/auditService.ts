import crypto from 'node:crypto';
import { db } from '../db.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'pin',
  'pin_code',
  'pin_hash',
  'token',
  'refresh_token',
  'secret',
  'authorization',
]);

function sanitizeDetails(details: unknown): Record<string, unknown> {
  if (!details || typeof details !== 'object') return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = sanitizeDetails(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export interface AuditInput {
  tenantId: string;
  userId?: string;
  userName?: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}

export function logAudit(input: AuditInput): void {
  const safe = sanitizeDetails(input.details ?? {});
  db.prepare(
    `INSERT INTO audit_logs (id, tenant_id, user_id, user_name, action, entity_type, entity_id, details, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud-${crypto.randomUUID().slice(0, 10)}`,
    input.tenantId,
    input.userId ?? '',
    input.userName ?? '',
    input.action,
    input.entityType,
    input.entityId ?? '',
    JSON.stringify(safe),
    input.ipAddress ?? '',
    new Date().toISOString()
  );
}
