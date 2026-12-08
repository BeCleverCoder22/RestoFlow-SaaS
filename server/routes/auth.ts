import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { hashPassword, requireAuth, signToken, verifyPassword, type AuthedRequest } from '../auth.js';
import { PLANS, ROLE_PERMISSIONS, type PlanId, type Role } from '../plans.js';

export const authRouter = Router();

// Liste des établissements démo et de leurs profils (sans exposer les mots de passe)
authRouter.get('/demo-tenants', (_req, res) => {
  const tenants = db
    .prepare(
      `SELECT id, name, slug, type, address, plan_id, subscription_status FROM tenants ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    slug: string;
    type: string;
    address: string;
    plan_id: PlanId;
    subscription_status: string;
  }>;

  const result = tenants.map((t) => {
    const users = db
      .prepare(
        `SELECT id, name, email, pin_code, role FROM users WHERE tenant_id = ? AND active = 1 ORDER BY role`
      )
      .all(t.id);
    return { ...t, planName: PLANS[t.plan_id]?.name ?? t.plan_id, users };
  });

  res.json({ tenants: result, plans: Object.values(PLANS) });
});

// Inscription d'un nouvel établissement (Onboarding Multi-Tenant SaaS)
authRouter.post('/register-tenant', (req, res) => {
  const {
    restaurantName,
    type = 'restaurant',
    address = '',
    phone = '',
    ownerName,
    email,
    password,
    planId = 'pro',
    seedStarterMenu = true,
  } = req.body ?? {};

  if (!restaurantName || !ownerName || !email || !password) {
    res.status(400).json({ error: 'Veuillez renseigner le nom du restaurant, votre nom, email et mot de passe.' });
    return;
  }

  const validPlan: PlanId = planId in PLANS ? (planId as PlanId) : 'pro';
  const baseSlug = String(restaurantName)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const slug = `${baseSlug || 'resto'}-${crypto.randomBytes(2).toString('hex')}`;

  const tenantId = `tenant-${crypto.randomUUID().slice(0, 8)}`;
  const ownerId = `user-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date();
  const cycleEnd = new Date(now);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);

  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'EUR', 10.0, ?, 'active', ?, ?, ?)`
  ).run(
    tenantId,
    String(restaurantName).trim(),
    slug,
    String(type),
    String(address),
    String(phone),
    String(email).trim().toLowerCase(),
    validPlan,
    now.toISOString(),
    cycleEnd.toISOString(),
    now.toISOString()
  );

  db.prepare(
    `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, role, phone, hourly_rate, active, created_at)
     VALUES (?, ?, ?, ?, ?, '1111', 'OWNER', ?, 25, 1, ?)`
  ).run(
    ownerId,
    tenantId,
    String(ownerName).trim(),
    String(email).trim().toLowerCase(),
    hashPassword(String(password)),
    String(phone),
    now.toISOString()
  );

  const plan = PLANS[validPlan];
  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, status, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?)`
  ).run(
    `subinv-${crypto.randomUUID().slice(0, 8)}`,
    tenantId,
    validPlan,
    plan.priceMonthly,
    now.toISOString(),
    cycleEnd.toISOString(),
    `SAAS-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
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

    db.prepare(
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
       VALUES (?, ?, ?, 'Plat du Jour', 'Préparé chaque matin par le chef', 16.5, 4.5, 10, 12, 'cuisine', 1, '', ?)`
    ).run(`prod-${crypto.randomUUID().slice(0, 8)}`, tenantId, cat1, now.toISOString());

    db.prepare(
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
       VALUES (?, ?, ?, 'Boisson Fraîche 33cl', 'Au choix', 4.0, 0.8, 5.5, 1, 'bar', 1, '', ?)`
    ).run(`prod-${crypto.randomUUID().slice(0, 8)}`, tenantId, cat2, now.toISOString());

    for (let i = 1; i <= 4; i++) {
      db.prepare(
        `INSERT INTO tables (id, tenant_id, name, zone, capacity, status) VALUES (?, ?, ?, 'Salle principale', 4, 'free')`
      ).run(`tab-${crypto.randomUUID().slice(0, 8)}`, tenantId, `Table ${i}`);
    }
  }

  const token = signToken({
    userId: ownerId,
    tenantId,
    role: 'OWNER',
    name: String(ownerName).trim(),
  });

  res.status(201).json({
    token,
    user: {
      id: ownerId,
      tenantId,
      name: String(ownerName).trim(),
      email: String(email).trim().toLowerCase(),
      role: 'OWNER',
      pin_code: '1111',
    },
    tenant: {
      id: tenantId,
      name: String(restaurantName).trim(),
      slug,
      type,
      plan_id: validPlan,
      subscription_status: 'active',
      currency: 'EUR',
      tax_rate: 10.0,
    },
  });
});

// Connexion Email + Mot de passe
authRouter.post('/login', (req, res) => {
  const { email, password, tenantId } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: 'Email et mot de passe requis.' });
    return;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = tenantId
    ? (db
        .prepare('SELECT * FROM users WHERE email = ? AND tenant_id = ?')
        .get(normalizedEmail, String(tenantId)) as Record<string, unknown> | undefined)
    : (db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as
        | Record<string, unknown>
        | undefined);

  if (!user || !verifyPassword(String(password), String(user.password_hash))) {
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

  const token = signToken({
    userId: String(user.id),
    tenantId: String(user.tenant_id),
    role: user.role as Role,
    name: String(user.name),
  });

  res.json({
    token,
    user: {
      id: user.id,
      tenantId: user.tenant_id,
      name: user.name,
      email: user.email,
      role: user.role,
      pin_code: user.pin_code,
    },
    tenant,
  });
});

// Connexion rapide par code PIN (idéal en plein service)
authRouter.post('/pin-login', (req, res) => {
  const { tenantId, userId, pinCode } = req.body ?? {};
  if (!tenantId || !pinCode) {
    res.status(400).json({ error: 'Établissement et code PIN requis.' });
    return;
  }

  const user = userId
    ? (db
        .prepare('SELECT * FROM users WHERE id = ? AND tenant_id = ? AND pin_code = ? AND active = 1')
        .get(String(userId), String(tenantId), String(pinCode)) as Record<string, unknown> | undefined)
    : (db
        .prepare('SELECT * FROM users WHERE tenant_id = ? AND pin_code = ? AND active = 1')
        .get(String(tenantId), String(pinCode)) as Record<string, unknown> | undefined);

  if (!user) {
    res.status(401).json({ error: 'Code PIN invalide pour cet établissement.' });
    return;
  }

  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(String(tenantId)) as
    | Record<string, unknown>
    | undefined;

  const token = signToken({
    userId: String(user.id),
    tenantId: String(user.tenant_id),
    role: user.role as Role,
    name: String(user.name),
  });

  res.json({
    token,
    user: {
      id: user.id,
      tenantId: user.tenant_id,
      name: user.name,
      email: user.email,
      role: user.role,
      pin_code: user.pin_code,
    },
    tenant,
  });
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

  const plan = PLANS[req.tenant!.plan_id];
  res.json({
    user: {
      id: req.auth!.userId,
      name: req.auth!.name,
      role: req.auth!.role,
      tenantId,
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
    },
  });
});
