import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { PLANS, hasRolePermission, planHasFeature, type PlanId, type Role } from './plans.js';
import { db } from './db.js';

const AUTH_SECRET = process.env.RESTOFLOW_SECRET || 'restoflow-saas-dev-secret-2026-hmac-key';

export interface AuthPayload {
  userId: string;
  tenantId: string;
  role: Role;
  name: string;
  exp: number;
}

export interface AuthedRequest extends Request {
  auth?: AuthPayload;
  tenant?: {
    id: string;
    name: string;
    slug: string;
    type: string;
    plan_id: PlanId;
    subscription_status: string;
    currency: string;
    tax_rate: number;
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(derived, 'hex'));
}

export function signToken(payload: Omit<AuthPayload, 'exp'>): string {
  const full: AuthPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 jours
  };
  const data = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string): AuthPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AuthPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!token) {
    res.status(401).json({ error: 'Authentification requise' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expirée ou invalide' });
    return;
  }

  // Vérification stricte de l'existence de l'utilisateur actif et du tenant
  const user = db
    .prepare('SELECT id, tenant_id, role, name, active FROM users WHERE id = ? AND tenant_id = ?')
    .get(payload.userId, payload.tenantId) as
    | { id: string; tenant_id: string; role: Role; name: string; active: number }
    | undefined;

  if (!user || !user.active) {
    res.status(401).json({ error: 'Compte utilisateur désactivé ou introuvable' });
    return;
  }

  const tenant = db
    .prepare(
      'SELECT id, name, slug, type, plan_id, subscription_status, currency, tax_rate FROM tenants WHERE id = ?'
    )
    .get(payload.tenantId) as AuthedRequest['tenant'] | undefined;

  if (!tenant) {
    res.status(404).json({ error: 'Établissement introuvable' });
    return;
  }

  req.auth = {
    userId: user.id,
    tenantId: user.tenant_id,
    role: user.role,
    name: user.name,
    exp: payload.exp,
  };
  req.tenant = tenant;
  next();
}

export function requirePermission(perm: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Non authentifié' });
      return;
    }
    if (!hasRolePermission(req.auth.role, perm)) {
      res.status(403).json({
        error: `Accès refusé pour le rôle ${req.auth.role} (permission requise : ${perm})`,
      });
      return;
    }
    next();
  };
}

export function requireFeature(feature: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      res.status(401).json({ error: 'Tenant non résolu' });
      return;
    }
    if (!planHasFeature(req.tenant.plan_id, feature)) {
      const currentPlan = PLANS[req.tenant.plan_id];
      res.status(402).json({
        error: `Cette fonctionnalité nécessite un forfait supérieur (votre forfait actuel : ${currentPlan.name})`,
        requiredFeature: feature,
        currentPlan: req.tenant.plan_id,
      });
      return;
    }
    next();
  };
}
