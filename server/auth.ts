import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { hasRolePermission, planHasFeature, type PlanId, type Role } from './plans.js';
import { db } from './db.js';
import { getAuthSecret, hashSecret, sha256, verifySecret } from './security.js';
import { getPlansMap } from './services/planService.js';

export interface AuthPayload {
  userId: string;
  tenantId: string;
  role: Role;
  name: string;
  sessionId: string;
  isSuperAdmin?: boolean;
  exp: number;
}

export interface AuthedRequest extends Request {
  auth?: AuthPayload;
  tenant?: {
    id: string;
    name: string;
    slug: string;
    type: string;
    country: string;
    plan_id: PlanId;
    subscription_status: string;
    currency: string;
    tax_rate: number;
    address?: string;
    phone?: string;
    email?: string;
    latitude?: number | null;
    longitude?: number | null;
  };
}

export function hashPassword(password: string): string {
  return hashSecret(password);
}

export function verifyPassword(password: string, stored: string): boolean {
  return verifySecret(password, stored);
}

export function hashPin(pin: string): string {
  return hashSecret(pin);
}

export function verifyPin(pin: string, storedHash: string): boolean {
  return verifySecret(pin, storedHash);
}

export function signAccessToken(payload: Omit<AuthPayload, 'exp'>): string {
  const full: AuthPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 heures
  };
  const data = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string): AuthPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getAuthSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AuthPayload;
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.sessionId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createSession(params: {
  userId: string;
  tenantId: string;
  role: Role;
  name: string;
  isSuperAdmin?: boolean;
  userAgent?: string;
}): { token: string; refreshToken: string; sessionId: string } {
  const sessionId = `sess-${crypto.randomUUID()}`;
  const refreshToken = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14); // 14 jours

  db.prepare(
    `INSERT INTO sessions (id, user_id, tenant_id, refresh_token_hash, expires_at, revoked_at, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(
    sessionId,
    params.userId,
    params.tenantId,
    sha256(refreshToken),
    expiresAt.toISOString(),
    params.userAgent ?? '',
    now.toISOString()
  );

  const token = signAccessToken({
    userId: params.userId,
    tenantId: params.tenantId,
    role: params.role,
    name: params.name,
    sessionId,
    isSuperAdmin: params.isSuperAdmin,
  });

  return { token, refreshToken, sessionId };
}

export function setAuthCookies(res: Response, token: string, refreshToken: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('rf_access', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 1000 * 60 * 60 * 12,
  });
  res.cookie('rf_refresh', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 1000 * 60 * 60 * 24 * 14,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie('rf_access');
  res.clearCookie('rf_refresh');
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function extractTokenFromReq(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies.rf_access;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractTokenFromReq(req);
  if (!token) {
    res.status(401).json({ error: 'Authentification requise' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expirée ou invalide' });
    return;
  }

  // Vérification révocation de session
  const sessionRow = db
    .prepare('SELECT id, revoked_at, expires_at FROM sessions WHERE id = ? AND user_id = ?')
    .get(payload.sessionId, payload.userId) as
    | { id: string; revoked_at: string | null; expires_at: string }
    | undefined;

  if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: 'Session révoquée ou expirée' });
    return;
  }

  const user = db
    .prepare('SELECT id, tenant_id, role, name, active, is_super_admin FROM users WHERE id = ? AND tenant_id = ?')
    .get(payload.userId, payload.tenantId) as
    | { id: string; tenant_id: string; role: Role; name: string; active: number; is_super_admin: number }
    | undefined;

  if (!user || !user.active) {
    res.status(401).json({ error: 'Compte utilisateur désactivé ou introuvable' });
    return;
  }

  const tenant = db
    .prepare(
      `SELECT id, name, slug, type, country, plan_id, subscription_status, currency, tax_rate, address, phone, email, latitude, longitude
       FROM tenants WHERE id = ?`
    )
    .get(payload.tenantId) as AuthedRequest['tenant'] | undefined;

  if (!tenant) {
    res.status(404).json({ error: 'Établissement introuvable' });
    return;
  }

  if (tenant.subscription_status === 'suspended' && user.is_super_admin !== 1) {
    res.status(403).json({
      error: 'Compte établissement suspendu pour impayé ou décision administrative. Contactez le support RestoFlow.',
      subscriptionStatus: tenant.subscription_status,
    });
    return;
  }

  req.auth = {
    userId: user.id,
    tenantId: user.tenant_id,
    role: user.role,
    name: user.name,
    sessionId: payload.sessionId,
    isSuperAdmin: user.is_super_admin === 1,
    exp: payload.exp,
  };
  req.tenant = tenant;
  next();
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || !req.auth.isSuperAdmin || req.auth.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Accès réservé au Super Admin plateforme.' });
    return;
  }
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
    const plansMap = getPlansMap();
    if (!planHasFeature(req.tenant.plan_id, feature, plansMap)) {
      const currentPlan = plansMap[req.tenant.plan_id];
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
