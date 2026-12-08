import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db, withTransaction } from '../db.js';
import {
  clearAuthCookies,
  createSession,
  hashPassword,
  hashPin,
  requireAuth,
  setAuthCookies,
  signAccessToken,
  verifyPassword,
  verifyPin,
  type AuthedRequest,
} from '../auth.js';
import { ROLE_PERMISSIONS, type PlanId, type Role } from '../plans.js';
import { getPlansMap } from '../services/planService.js';
import { isValidCurrency, suggestCurrencyForCountry, SUPPORTED_CURRENCIES } from '../currencies.js';
import { sha256 } from '../security.js';
import { logAudit } from '../services/auditService.js';
import { loginSchema, pinLoginSchema, registerTenantSchema, validateBody } from '../validators/schemas.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
});

const pinLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives PIN. Veuillez patienter.' },
});

function isDemoModeEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.RESTOFLOW_DEMO_MODE === 'true';
}

// Liste des devises ISO 4217 supportées
authRouter.get('/currencies', (_req, res) => {
  res.json({ currencies: SUPPORTED_CURRENCIES });
});

// Liste des établissements démo (DÉSACTIVÉ en production, sans JAMAIS exposer pin_code ou mots de passe)
authRouter.get('/demo-tenants', (_req, res) => {
  if (!isDemoModeEnabled()) {
    res.status(404).json({ error: 'Mode démonstration désactivé en production.' });
    return;
  }

  const plansMap = getPlansMap();
  const tenants = db
    .prepare(
      `SELECT id, name, slug, type, country, currency, address, plan_id, subscription_status
       FROM tenants WHERE type != 'platform' ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    slug: string;
    type: string;
    country: string;
    currency: string;
    address: string;
    plan_id: PlanId;
    subscription_status: string;
  }>;

  const result = tenants.map((t) => {
    const users = db
      .prepare(
        `SELECT id, name, email, role FROM users WHERE tenant_id = ? AND active = 1 ORDER BY role`
      )
      .all(t.id);
    return { ...t, planName: plansMap[t.plan_id]?.name ?? t.plan_id, users };
  });

  res.json({ tenants: result, plans: Object.values(plansMap) });
});

// Connexion rapide démo en développement uniquement (sans exposer les PIN dans l'API)
authRouter.post('/demo-login', (req, res) => {
  if (!isDemoModeEnabled()) {
    res.status(403).json({ error: 'Accès démo désactivé en production.' });
    return;
  }
  const { tenantId, userId } = req.body ?? {};
  if (!tenantId || !userId) {
    res.status(400).json({ error: 'tenantId et userId requis.' });
    return;
  }

  const user = db
    .prepare('SELECT id, tenant_id, name, email, role, active, is_super_admin FROM users WHERE id = ? AND tenant_id = ? AND active = 1')
    .get(String(userId), String(tenantId)) as
    | { id: string; tenant_id: string; name: string; email: string; role: Role; is_super_admin: number }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Profil démo introuvable.' });
    return;
  }

  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(String(tenantId)) as Record<string, unknown>;
  const { token, refreshToken } = createSession({
    userId: user.id,
    tenantId: user.tenant_id,
    role: user.role,
    name: user.name,
    isSuperAdmin: user.is_super_admin === 1,
    userAgent: req.headers['user-agent'],
  });
  setAuthCookies(res, token, refreshToken);

  logAudit({
    tenantId: user.tenant_id,
    userId: user.id,
    userName: user.name,
    action: 'DEMO_LOGIN',
    entityType: 'session',
    ipAddress: req.ip,
  });

  res.json({
    token,
    refreshToken,
    user: { id: user.id, tenantId: user.tenant_id, name: user.name, email: user.email, role: user.role },
    tenant,
  });
});

// Inscription d'un nouvel établissement (Onboarding Multi-Tenant SaaS)
authRouter.post('/register-tenant', authLimiter, validateBody(registerTenantSchema), (req, res) => {
  const {
    restaurantName,
    type,
    country,
    currency,
    address,
    phone,
    ownerName,
    email,
    password,
    pinCode,
    planId,
    seedStarterMenu,
  } = req.body;

  const chosenCurrency = isValidCurrency(currency)
    ? currency.toUpperCase()
    : suggestCurrencyForCountry(country);
  const plansMap = getPlansMap();
  const validPlan: PlanId = planId in plansMap ? (planId as PlanId) : 'pro';
  const plan = plansMap[validPlan];

  const baseSlug = String(restaurantName)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const slug = `${baseSlug || 'resto'}-${crypto.randomBytes(2).toString('hex')}`;

  const tenantId = `tenant-${crypto.randomUUID().slice(0, 8)}`;
  const ownerId = `user-${crypto.randomUUID().slice(0, 8)}`;
  const ownerPin = pinCode || String(Math.floor(1000 + Math.random() * 9000));
  const now = new Date();
  const cycleEnd = new Date(now);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);
  const trialEnd = new Date(now);
  trialEnd.setDate(trialEnd.getDate() + 14);

  const normalizedEmail = String(email).trim().toLowerCase();
  const created = withTransaction(() => {
    db.prepare(
      `INSERT INTO tenants (id, name, slug, type, country, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, trial_ends_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 10.0, ?, 'trialing', ?, ?, ?, ?)`
    ).run(
      tenantId,
      restaurantName,
      slug,
      type,
      country.toUpperCase(),
      address,
      phone,
      normalizedEmail,
      chosenCurrency,
      validPlan,
      now.toISOString(),
      cycleEnd.toISOString(),
      trialEnd.toISOString(),
      now.toISOString()
    );

    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, 'OWNER', ?, 25, 1, ?)`
    ).run(ownerId, tenantId, ownerName, normalizedEmail, hashPassword(password), hashPin(ownerPin), phone, now.toISOString());

    db.prepare(
      `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, period_start, period_end, invoice_number, created_at)
       VALUES (?, ?, ?, 0, 'EUR', 'paid', 'trial', ?, ?, ?, ?)`
    ).run(
      `subinv-${crypto.randomUUID().slice(0, 8)}`,
      tenantId,
      validPlan,
      now.toISOString(),
      trialEnd.toISOString(),
      `TRIAL-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      now.toISOString()
    );

    if (seedStarterMenu) {
      const cat1 = `cat-${crypto.randomUUID().slice(0, 8)}`;
      const cat2 = `cat-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(
        `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, 'Plats Signature', '#ea580c', 'flame', 1, 1)`
      ).run(cat1, tenantId);
      db.prepare(
        `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, 'Boissons', '#2563eb', 'wine', 2, 1)`
      ).run(cat2, tenantId);

      const starterPrice = chosenCurrency === 'XOF' || chosenCurrency === 'XAF' ? 5000 : 16.5;
      const starterCost = chosenCurrency === 'XOF' || chosenCurrency === 'XAF' ? 1800 : 4.5;
      const drinkPrice = chosenCurrency === 'XOF' || chosenCurrency === 'XAF' ? 1500 : 4.0;
      const drinkCost = chosenCurrency === 'XOF' || chosenCurrency === 'XAF' ? 400 : 0.8;

      db.prepare(
        `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
         VALUES (?, ?, ?, 'Plat du Jour', 'Préparé chaque matin par le chef', ?, ?, 10, 12, 'cuisine', 1, '', ?)`
      ).run(`prod-${crypto.randomUUID().slice(0, 8)}`, tenantId, cat1, starterPrice, starterCost, now.toISOString());

      db.prepare(
        `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
         VALUES (?, ?, ?, 'Boisson Fraîche 33cl', 'Au choix', ?, ?, 5.5, 1, 'bar', 1, '', ?)`
      ).run(`prod-${crypto.randomUUID().slice(0, 8)}`, tenantId, cat2, drinkPrice, drinkCost, now.toISOString());

      for (let i = 1; i <= 4; i++) {
        db.prepare(
          `INSERT INTO tables (id, tenant_id, name, zone, capacity, status) VALUES (?, ?, ?, 'Salle principale', 4, 'free')`
        ).run(`tab-${crypto.randomUUID().slice(0, 8)}`, tenantId, `Table ${i}`);
      }
    }

    logAudit({
      tenantId,
      userId: ownerId,
      userName: ownerName,
      action: 'TENANT_REGISTERED',
      entityType: 'tenant',
      entityId: tenantId,
      details: { restaurantName, planId: plan.id, currency: chosenCurrency },
      ipAddress: req.ip,
    });

    return db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  });

  const { token, refreshToken } = createSession({
    userId: ownerId,
    tenantId,
    role: 'OWNER',
    name: ownerName,
    userAgent: req.headers['user-agent'],
  });
  setAuthCookies(res, token, refreshToken);

  res.status(201).json({
    token,
    refreshToken,
    user: { id: ownerId, tenantId, name: ownerName, email: normalizedEmail, role: 'OWNER' },
    tenant: created,
  });
});

// Connexion Email + Mot de passe (avec verrouillage anti-brute-force & multi-tenant propre)
authRouter.post('/login', authLimiter, validateBody(loginSchema), (req, res) => {
  const { email, password, tenantId, tenantSlug } = req.body;
  const normalizedEmail = String(email).trim().toLowerCase();

  let resolvedTenantId = tenantId;
  if (!resolvedTenantId && tenantSlug) {
    const t = db.prepare('SELECT id FROM tenants WHERE slug = ?').get(tenantSlug) as { id: string } | undefined;
    if (!t) {
      res.status(404).json({ error: 'Établissement introuvable.' });
      return;
    }
    resolvedTenantId = t.id;
  }

  let users: Array<Record<string, unknown>>;
  if (resolvedTenantId) {
    const u = db
      .prepare('SELECT * FROM users WHERE email = ? AND tenant_id = ?')
      .get(normalizedEmail, resolvedTenantId) as Record<string, unknown> | undefined;
    users = u ? [u] : [];
  } else {
    users = db.prepare('SELECT * FROM users WHERE email = ?').all(normalizedEmail) as Array<Record<string, unknown>>;
  }

  if (users.length > 1) {
    res.status(409).json({
      error: 'Plusieurs établissements utilisent cet email. Veuillez sélectionner votre établissement.',
      tenants: users.map((u) => {
        const t = db.prepare('SELECT id, name, slug FROM tenants WHERE id = ?').get(String(u.tenant_id));
        return t;
      }),
    });
    return;
  }

  const user = users[0];
  if (!user) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  // Vérification verrouillage temporaire
  if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
    res.status(429).json({ error: 'Compte temporairement verrouillé suite à plusieurs échecs. Réessayez plus tard.' });
    return;
  }

  if (!verifyPassword(String(password), String(user.password_hash))) {
    const attempts = Number(user.failed_login_attempts || 0) + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
    db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
      attempts,
      lockUntil,
      String(user.id)
    );
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  if (!user.active) {
    res.status(403).json({ error: 'Ce compte employé est désactivé.' });
    return;
  }

  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(String(user.tenant_id)) as
    | Record<string, unknown>
    | undefined;
  if (!tenant) {
    res.status(404).json({ error: 'Établissement introuvable.' });
    return;
  }

  if (tenant.subscription_status === 'suspended' && user.is_super_admin !== 1) {
    res.status(403).json({ error: 'Compte établissement suspendu. Contactez le support RestoFlow.' });
    return;
  }

  db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(String(user.id));

  const { token, refreshToken } = createSession({
    userId: String(user.id),
    tenantId: String(user.tenant_id),
    role: user.role as Role,
    name: String(user.name),
    isSuperAdmin: user.is_super_admin === 1,
    userAgent: req.headers['user-agent'],
  });
  setAuthCookies(res, token, refreshToken);

  logAudit({
    tenantId: String(user.tenant_id),
    userId: String(user.id),
    userName: String(user.name),
    action: 'LOGIN',
    entityType: 'session',
    ipAddress: req.ip,
  });

  res.json({
    token,
    refreshToken,
    user: {
      id: user.id,
      tenantId: user.tenant_id,
      name: user.name,
      email: user.email,
      role: user.role,
      isSuperAdmin: user.is_super_admin === 1,
    },
    tenant,
  });
});

// Connexion rapide par code PIN (vérifiée contre pin_hash scrypt)
authRouter.post('/pin-login', pinLimiter, validateBody(pinLoginSchema), (req, res) => {
  const { tenantId, userId, pinCode } = req.body;

  const candidates = userId
    ? (db
        .prepare('SELECT * FROM users WHERE id = ? AND tenant_id = ? AND active = 1')
        .all(userId, tenantId) as Array<Record<string, unknown>>)
    : (db
        .prepare('SELECT * FROM users WHERE tenant_id = ? AND active = 1')
        .all(tenantId) as Array<Record<string, unknown>>);

  const user = candidates.find((c) => {
    if (c.locked_until && new Date(String(c.locked_until)).getTime() > Date.now()) return false;
    return verifyPin(pinCode, String(c.pin_hash || ''));
  });

  if (!user) {
    if (userId && candidates[0]) {
      const attempts = Number(candidates[0].failed_login_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : null;
      db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
        attempts,
        lockUntil,
        String(candidates[0].id)
      );
    }
    res.status(401).json({ error: 'Code PIN invalide pour cet établissement.' });
    return;
  }

  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId) as Record<string, unknown> | undefined;
  if (!tenant) {
    res.status(404).json({ error: 'Établissement introuvable.' });
    return;
  }
  if (tenant.subscription_status === 'suspended' && user.is_super_admin !== 1) {
    res.status(403).json({ error: 'Compte établissement suspendu.' });
    return;
  }

  db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(String(user.id));

  const { token, refreshToken } = createSession({
    userId: String(user.id),
    tenantId: String(user.tenant_id),
    role: user.role as Role,
    name: String(user.name),
    isSuperAdmin: user.is_super_admin === 1,
    userAgent: req.headers['user-agent'],
  });
  setAuthCookies(res, token, refreshToken);

  logAudit({
    tenantId: String(user.tenant_id),
    userId: String(user.id),
    userName: String(user.name),
    action: 'PIN_LOGIN',
    entityType: 'session',
    ipAddress: req.ip,
  });

  res.json({
    token,
    refreshToken,
    user: { id: user.id, tenantId: user.tenant_id, name: user.name, email: user.email, role: user.role },
    tenant,
  });
});

// Renouvellement de jeton via refresh token
authRouter.post('/refresh', (req, res) => {
  const refreshToken = String(req.body?.refreshToken || '');
  if (!refreshToken) {
    res.status(400).json({ error: 'Refresh token requis.' });
    return;
  }
  const sess = db
    .prepare('SELECT * FROM sessions WHERE refresh_token_hash = ? AND revoked_at IS NULL')
    .get(sha256(refreshToken)) as Record<string, unknown> | undefined;
  if (!sess || new Date(String(sess.expires_at)).getTime() < Date.now()) {
    res.status(401).json({ error: 'Session expirée ou révoquée.' });
    return;
  }
  const user = db
    .prepare('SELECT id, tenant_id, name, role, active, is_super_admin FROM users WHERE id = ?')
    .get(String(sess.user_id)) as Record<string, unknown> | undefined;
  if (!user || !user.active) {
    res.status(401).json({ error: 'Compte inactif.' });
    return;
  }

  const token = signAccessToken({
    userId: String(user.id),
    tenantId: String(user.tenant_id),
    role: user.role as Role,
    name: String(user.name),
    sessionId: String(sess.id),
    isSuperAdmin: user.is_super_admin === 1,
  });
  res.json({ token });
});

// Déconnexion & révocation de session
authRouter.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), req.auth!.sessionId);
  clearAuthCookies(res);
  logAudit({
    tenantId: req.auth!.tenantId,
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'LOGOUT',
    entityType: 'session',
    entityId: req.auth!.sessionId,
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

// Récupération de mot de passe (génération jeton temporaire haché, jamais retourné en prod)
authRouter.post('/forgot-password', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Email requis.' });
    return;
  }
  const user = db.prepare('SELECT id, tenant_id, name FROM users WHERE email = ? AND active = 1').get(email) as
    | { id: string; tenant_id: string; name: string }
    | undefined;
  if (user) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const exp = new Date(Date.now() + 30 * 60_000).toISOString();
    db.prepare('UPDATE users SET reset_token_hash = ?, reset_token_expires = ? WHERE id = ?').run(
      sha256(rawToken),
      exp,
      user.id
    );
    logAudit({
      tenantId: user.tenant_id,
      userId: user.id,
      userName: user.name,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip,
    });
  }
  res.json({
    ok: true,
    message: 'Si cet email correspond à un compte actif, les instructions de réinitialisation ont été enregistrées.',
  });
});

authRouter.post('/reset-password', authLimiter, (req, res) => {
  const { token, newPassword } = req.body ?? {};
  if (!token || !newPassword || String(newPassword).length < 6) {
    res.status(400).json({ error: 'Jeton et nouveau mot de passe (>= 6 caractères) requis.' });
    return;
  }
  const user = db
    .prepare('SELECT id, tenant_id, name, reset_token_expires FROM users WHERE reset_token_hash = ?')
    .get(sha256(String(token))) as { id: string; tenant_id: string; name: string; reset_token_expires: string } | undefined;

  if (!user || new Date(user.reset_token_expires).getTime() < Date.now()) {
    res.status(400).json({ error: 'Jeton invalide ou expiré.' });
    return;
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL, failed_login_attempts = 0, locked_until = NULL WHERE id = ?`
    ).run(hashPassword(String(newPassword)), user.id);
    // Révoquer toutes les sessions actives de l'utilisateur
    db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(
      new Date().toISOString(),
      user.id
    );
  });

  res.json({ ok: true });
});

// Profil courant + droits + plan SaaS
authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const userCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(tenantId) as {
      cnt: number;
    }
  ).cnt;
  const tableCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM tables WHERE tenant_id = ?').get(tenantId) as {
      cnt: number;
    }
  ).cnt;
  const lowStockCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM ingredients WHERE tenant_id = ? AND current_stock <= min_stock')
      .get(tenantId) as { cnt: number }
  ).cnt;
  const pendingDeliveriesCount = (
    db
      .prepare(`SELECT COUNT(*) as cnt FROM deliveries WHERE tenant_id = ? AND status IN ('pending','assigned')`)
      .get(tenantId) as { cnt: number }
  ).cnt;

  const plansMap = getPlansMap();
  const plan = plansMap[req.tenant!.plan_id];
  res.json({
    user: {
      id: req.auth!.userId,
      name: req.auth!.name,
      role: req.auth!.role,
      tenantId,
      isSuperAdmin: req.auth!.isSuperAdmin ?? false,
    },
    tenant: req.tenant,
    plan,
    permissions: ROLE_PERMISSIONS[req.auth!.role],
    usage: {
      activeUsers: userCount,
      maxUsers: plan.maxUsers,
      tables: tableCount,
      maxTables: plan.maxTables,
      lowStockAlerts: lowStockCount,
      pendingDeliveries: pendingDeliveriesCount,
    },
  });
});
