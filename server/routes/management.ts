import crypto from 'node:crypto';
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { hashPassword, hashPin, requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import { planHasFeature, type PlanId, type Role } from '../plans.js';
import { getPlansMap } from '../services/planService.js';
import { isValidCurrency, roundForCurrency, SUPPORTED_CURRENCIES } from '../currencies.js';
import { logAudit } from '../services/auditService.js';
import {
  buildSaaSInvoicePdfBuffer,
  changePlanAtomic,
  processPaymentWebhookAtomic,
  verifyWebhookSignature,
} from '../services/billingService.js';

export const billingWebhookRouter = Router();

// Webhooks de paiement SaaS (Stripe & Mobile Money) avec vérification de signature et idempotence
billingWebhookRouter.post('/billing/webhook/:provider', (req, res, next) => {
  try {
    const provider = String(req.params.provider) as 'stripe' | 'mobile_money';
    if (!['stripe', 'mobile_money'].includes(provider)) {
      res.status(400).json({ error: 'Prestataire non supporté.' });
      return;
    }

    const sigHeader =
      (req.headers['stripe-signature'] as string | undefined) ||
      (req.headers['x-webhook-signature'] as string | undefined);
    const rawBody = JSON.stringify(req.body ?? {});
    if (!verifyWebhookSignature(provider, rawBody, sigHeader)) {
      res.status(401).json({ error: 'Signature webhook invalide.' });
      return;
    }

    const { externalEventId, tenantId, planId, amount, currency = 'EUR', status = 'succeeded' } = req.body ?? {};
    if (!externalEventId || !tenantId || !planId || amount === undefined) {
      res.status(400).json({ error: 'Payload webhook incomplet.' });
      return;
    }

    const result = processPaymentWebhookAtomic({
      provider,
      externalEventId: String(externalEventId),
      tenantId: String(tenantId),
      planId: String(planId) as PlanId,
      amount: Number(amount),
      currency: String(currency),
      status: status === 'failed' ? 'failed' : 'succeeded',
      rawPayload: req.body,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export const managementRouter = Router();
managementRouter.use(requireAuth);

// =========================================================
// EMPLOYÉS & RÔLES (SANS JAMAIS EXPOSER PIN)
// =========================================================
managementRouter.get('/employees', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const employees = db
    .prepare(
      `SELECT id, tenant_id, name, email, role, phone, hourly_rate, active, created_at
       FROM users WHERE tenant_id = ? ORDER BY active DESC, role ASC, name ASC`
    )
    .all(tenantId);
  const plan = getPlansMap()[req.tenant!.plan_id];
  const activeCount = (employees as Array<{ active: number }>).filter((e) => e.active === 1).length;
  res.json({ employees, activeCount, maxUsers: plan.maxUsers });
});

managementRouter.post('/employees', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const plan = getPlansMap()[req.tenant!.plan_id];
  const activeCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(tenantId) as { cnt: number }
  ).cnt;

  if (activeCount >= plan.maxUsers) {
    res.status(402).json({
      error: `Limite de ${plan.maxUsers} utilisateurs atteinte pour le forfait ${plan.name}. Passez à un forfait supérieur pour ajouter plus d’employés.`,
      requiredFeature: 'more_users',
    });
    return;
  }

  const { name, email, password = 'demo1234', pin_code, role = 'WAITER', phone = '', hourly_rate = 14 } = req.body ?? {};
  if (!name || !email) {
    res.status(400).json({ error: 'Nom et email de l’employé requis.' });
    return;
  }

  const allowedRoles: Role[] = ['OWNER', 'ADMIN', 'CASHIER', 'WAITER', 'KITCHEN', 'DELIVERY_DRIVER'];
  if (!allowedRoles.includes(String(role) as Role)) {
    res.status(400).json({ error: 'Rôle invalide.' });
    return;
  }
  if (role === 'OWNER' && req.auth!.role !== 'OWNER') {
    res.status(403).json({ error: 'Seul un Propriétaire peut créer un compte Propriétaire.' });
    return;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE tenant_id = ? AND email = ?').get(tenantId, normalizedEmail);
  if (exists) {
    res.status(409).json({ error: 'Un employé avec cet email existe déjà dans cet établissement.' });
    return;
  }

  const rawPin = pin_code && /^\d{4}$/.test(String(pin_code))
    ? String(pin_code)
    : String(Math.floor(1000 + Math.random() * 9000));

  const id = `u-${crypto.randomUUID().slice(0, 8)}`;
  withTransaction(() => {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, ?, ?, ?, 1, ?)`
    ).run(
      id,
      tenantId,
      String(name).trim(),
      normalizedEmail,
      hashPassword(String(password)),
      hashPin(rawPin),
      String(role) as Role,
      String(phone),
      Number(hourly_rate),
      new Date().toISOString()
    );

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'EMPLOYEE_CREATED',
      entityType: 'user',
      entityId: id,
      details: { name, email: normalizedEmail, role },
    });
  });

  res.status(201).json(
    db
      .prepare('SELECT id, tenant_id, name, email, role, phone, hourly_rate, active, created_at FROM users WHERE id = ?')
      .get(id)
  );
});

managementRouter.put('/employees/:id', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const targetId = String(req.params.id);
  const { name, role, pin_code, phone, hourly_rate, active } = req.body ?? {};

  const target = db
    .prepare('SELECT id, role, active, name FROM users WHERE id = ? AND tenant_id = ?')
    .get(targetId, tenantId) as { id: string; role: Role; active: number; name: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'Employé introuvable.' });
    return;
  }

  // Protection contre l'escalade de privilèges
  if (target.role === 'OWNER' && req.auth!.role !== 'OWNER') {
    res.status(403).json({ error: 'Seul un Propriétaire peut modifier un autre Propriétaire.' });
    return;
  }
  if (role !== undefined) {
    const allowedRoles: Role[] = ['OWNER', 'ADMIN', 'CASHIER', 'WAITER', 'KITCHEN', 'DELIVERY_DRIVER'];
    if (!allowedRoles.includes(String(role) as Role)) {
      res.status(400).json({ error: 'Rôle invalide.' });
      return;
    }
    if (role === 'OWNER' && req.auth!.role !== 'OWNER') {
      res.status(403).json({ error: 'Escalade de privilèges refusée : seul le Propriétaire peut attribuer ce rôle.' });
      return;
    }
  }

  if (active === true && target.active === 0) {
    const plan = getPlansMap()[req.tenant!.plan_id];
    const activeCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(tenantId) as { cnt: number }
    ).cnt;
    if (activeCount >= plan.maxUsers) {
      res.status(402).json({
        error: `Limite de ${plan.maxUsers} utilisateurs atteinte pour le forfait ${plan.name}.`,
      });
      return;
    }
  }

  let nextPinHash: string | null = null;
  if (pin_code !== undefined && String(pin_code).trim() !== '') {
    if (!/^\d{4}$/.test(String(pin_code))) {
      res.status(400).json({ error: 'Le code PIN doit contenir exactement 4 chiffres.' });
      return;
    }
    nextPinHash = hashPin(String(pin_code));
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE users SET
        name = COALESCE(?, name),
        role = COALESCE(?, role),
        pin_code = '****',
        pin_hash = COALESCE(?, pin_hash),
        phone = COALESCE(?, phone),
        hourly_rate = COALESCE(?, hourly_rate),
        active = COALESCE(?, active)
       WHERE id = ? AND tenant_id = ?`
    ).run(
      name ?? null,
      role ?? null,
      nextPinHash,
      phone ?? null,
      hourly_rate !== undefined ? Number(hourly_rate) : null,
      active !== undefined ? (active ? 1 : 0) : null,
      targetId,
      tenantId
    );

    if (active === false) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
        new Date().toISOString(),
        targetId
      );
    }

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'user',
      entityId: targetId,
      details: { roleChangedTo: role, activeChangedTo: active, pinReset: Boolean(nextPinHash) },
    });
  });

  res.json(
    db
      .prepare('SELECT id, tenant_id, name, email, role, phone, hourly_rate, active, created_at FROM users WHERE id = ? AND tenant_id = ?')
      .get(targetId, tenantId)
  );
});

// =========================================================
// STATISTIQUES QUOTIDIENNES, HEBDOMADAIRES & MENSUELLES
// =========================================================
managementRouter.get('/stats', requirePermission('stats'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const requestedPeriod = String(req.query.period || 'daily');
  const period = ['daily', 'weekly', 'monthly'].includes(requestedPeriod) ? requestedPeriod : 'daily';
  const plansMap = getPlansMap();

  if ((period === 'weekly' || period === 'monthly') && !planHasFeature(req.tenant!.plan_id, 'stats_weekly_monthly', plansMap)) {
    res.status(402).json({
      error: `Les statistiques hebdomadaires et mensuelles nécessitent le forfait Pro ou Enterprise.`,
      requiredFeature: 'stats_weekly_monthly',
    });
    return;
  }

  const now = new Date();
  const start = new Date(now);
  if (period === 'daily') {
    start.setHours(0, 0, 0, 0);
  } else if (period === 'weekly') {
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else {
    start.setDate(now.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  }
  const startIso = start.toISOString();
  const currency = req.tenant!.currency;

  const summary = db
    .prepare(
      `SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(total_amount - refunded_amount), 0) as revenue_ttc,
        COALESCE(SUM(subtotal), 0) as revenue_ht,
        COALESCE(SUM(tax_amount), 0) as tax_total,
        COALESCE(SUM(total_cost), 0) as cogs,
        COALESCE(SUM(tip_amount), 0) as tips,
        COALESCE(SUM(discount_amount), 0) as discounts
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?`
    )
    .get(tenantId, startIso) as {
    order_count: number;
    revenue_ttc: number;
    revenue_ht: number;
    tax_total: number;
    cogs: number;
    tips: number;
    discounts: number;
  };

  const supplySpend = (
    db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as spend FROM purchase_orders WHERE tenant_id = ? AND status = 'received' AND received_at >= ?`
      )
      .get(tenantId, startIso) as { spend: number }
  ).spend;

  const grossProfit = roundForCurrency(summary.revenue_ht - summary.cogs, currency);
  const marginPercent = summary.revenue_ht > 0 ? Number(((grossProfit / summary.revenue_ht) * 100).toFixed(1)) : 0;
  const avgBasket = summary.order_count > 0 ? roundForCurrency(summary.revenue_ttc / summary.order_count, currency) : 0;

  const byType = db
    .prepare(
      `SELECT type, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as revenue
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?
       GROUP BY type`
    )
    .all(tenantId, startIso);

  const byPaymentMethod = db
    .prepare(
      `SELECT method, COUNT(*) as count, COALESCE(SUM(amount), 0) as total
       FROM payments
       WHERE tenant_id = ? AND created_at >= ? AND status = 'completed'
       GROUP BY method`
    )
    .all(tenantId, startIso);

  const topProducts = db
    .prepare(
      `SELECT
        oi.product_name,
        SUM(oi.quantity) as qty,
        ROUND(SUM(oi.quantity * oi.unit_price), 2) as revenue,
        ROUND(SUM(oi.quantity * (oi.unit_price / (1 + oi.tax_rate/100) - oi.unit_cost)), 2) as profit
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.tenant_id = ? AND o.payment_status = 'paid' AND o.paid_at >= ?
       GROUP BY oi.product_name
       ORDER BY revenue DESC
       LIMIT 8`
    )
    .all(tenantId, startIso);

  const paidOrders = db
    .prepare(
      `SELECT total_amount, subtotal, total_cost, paid_at FROM orders WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ? ORDER BY paid_at ASC`
    )
    .all(tenantId, startIso) as Array<{ total_amount: number; subtotal: number; total_cost: number; paid_at: string }>;

  const seriesMap = new Map<string, { label: string; revenue: number; profit: number; orders: number }>();
  if (period === 'daily') {
    for (let h = 10; h <= 23; h++) {
      const k = `${String(h).padStart(2, '0')}h`;
      seriesMap.set(k, { label: k, revenue: 0, profit: 0, orders: 0 });
    }
    for (const o of paidOrders) {
      const d = new Date(o.paid_at);
      const k = `${String(d.getHours()).padStart(2, '0')}h`;
      const cur = seriesMap.get(k) || { label: k, revenue: 0, profit: 0, orders: 0 };
      cur.revenue = roundForCurrency(cur.revenue + o.total_amount, currency);
      cur.profit = roundForCurrency(cur.profit + (o.subtotal - o.total_cost), currency);
      cur.orders += 1;
      seriesMap.set(k, cur);
    }
  } else {
    const days = period === 'weekly' ? 7 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      seriesMap.set(key, { label, revenue: 0, profit: 0, orders: 0 });
    }
    for (const o of paidOrders) {
      const key = o.paid_at.slice(0, 10);
      const cur = seriesMap.get(key);
      if (cur) {
        cur.revenue = roundForCurrency(cur.revenue + o.total_amount, currency);
        cur.profit = roundForCurrency(cur.profit + (o.subtotal - o.total_cost), currency);
        cur.orders += 1;
      }
    }
  }

  const activeOrdersCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM orders WHERE tenant_id = ? AND status NOT IN ('paid', 'cancelled')`).get(tenantId) as { cnt: number }
  ).cnt;
  const occupiedTablesCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM tables WHERE tenant_id = ? AND status = 'occupied'`).get(tenantId) as { cnt: number }
  ).cnt;
  const totalTablesCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM tables WHERE tenant_id = ?`).get(tenantId) as { cnt: number }
  ).cnt;
  const lowStockCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM ingredients WHERE tenant_id = ? AND current_stock <= min_stock`).get(tenantId) as { cnt: number }
  ).cnt;

  res.json({
    period,
    currency,
    kpis: {
      revenueTtc: roundForCurrency(summary.revenue_ttc, currency),
      revenueHt: roundForCurrency(summary.revenue_ht, currency),
      taxTotal: roundForCurrency(summary.tax_total, currency),
      cogs: roundForCurrency(summary.cogs, currency),
      grossProfit,
      marginPercent,
      orderCount: summary.order_count,
      avgBasket,
      tips: roundForCurrency(summary.tips, currency),
      supplySpend: roundForCurrency(supplySpend, currency),
    },
    live: {
      activeOrdersCount,
      occupiedTablesCount,
      totalTablesCount,
      lowStockCount,
    },
    byType,
    byPaymentMethod,
    topProducts,
    series: Array.from(seriesMap.values()),
  });
});

// =========================================================
// RAPPORTS DE PERFORMANCE & EXPORT CSV
// =========================================================
managementRouter.get('/reports', requirePermission('reports'), requireFeature('reports'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const days = Math.min(90, Math.max(1, Number(req.query.days || 30)));
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  const startIso = start.toISOString();

  const productPerf = db
    .prepare(
      `SELECT
        oi.product_name as product,
        SUM(oi.quantity) as quantity_sold,
        ROUND(SUM(oi.quantity * oi.unit_price), 2) as revenue_ttc,
        ROUND(SUM(oi.quantity * oi.unit_cost), 2) as food_cost,
        ROUND(SUM(oi.quantity * (oi.unit_price / (1 + oi.tax_rate/100) - oi.unit_cost)), 2) as gross_profit
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.tenant_id = ? AND o.payment_status = 'paid' AND o.paid_at >= ?
       GROUP BY oi.product_name
       ORDER BY gross_profit DESC`
    )
    .all(tenantId, startIso);

  const teamPerf = db
    .prepare(
      `SELECT
        COALESCE(NULLIF(waiter_name, ''), 'Non assigné') as employee,
        COUNT(*) as orders_handled,
        ROUND(SUM(total_amount), 2) as total_sales,
        ROUND(AVG(total_amount), 2) as avg_ticket,
        ROUND(SUM(tip_amount), 2) as total_tips
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?
       GROUP BY waiter_name
       ORDER BY total_sales DESC`
    )
    .all(tenantId, startIso);

  const inventoryVal = db
    .prepare(
      `SELECT
        name, category, unit, current_stock, min_stock, unit_cost,
        ROUND(current_stock * unit_cost, 2) as stock_value
       FROM ingredients
       WHERE tenant_id = ?
       ORDER BY stock_value DESC`
    )
    .all(tenantId);

  const dailySales = db
    .prepare(
      `SELECT
        substr(paid_at, 1, 10) as date,
        currency,
        COUNT(*) as orders,
        ROUND(SUM(total_amount), 2) as revenue_ttc,
        ROUND(SUM(tax_amount), 2) as tva,
        ROUND(SUM(subtotal - total_cost), 2) as gross_profit
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?
       GROUP BY substr(paid_at, 1, 10), currency
       ORDER BY date DESC`
    )
    .all(tenantId, startIso);

  if (req.query.format === 'csv') {
    const section = String(req.query.section || 'dailySales');
    const rows: Record<string, unknown>[] =
      section === 'products'
        ? (productPerf as Record<string, unknown>[])
        : section === 'team'
        ? (teamPerf as Record<string, unknown>[])
        : section === 'inventory'
        ? (inventoryVal as Record<string, unknown>[])
        : (dailySales as Record<string, unknown>[]);

    if (rows.length === 0) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.send('Aucune donnée sur la période\n');
      return;
    }
    const headers = Object.keys(rows[0]);
    const csvLines = [
      headers.join(';'),
      ...rows.map((r) => headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(';')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rapport-${section}-${days}j.csv"`);
    res.send('\uFEFF' + csvLines.join('\n'));
    return;
  }

  res.json({ days, productPerf, teamPerf, inventoryVal, dailySales });
});

// =========================================================
// JOURNAL D'AUDIT & NOTIFICATIONS IN-APP
// =========================================================
managementRouter.get('/audit-logs', requirePermission('audit'), (req: AuthedRequest, res) => {
  const logs = db
    .prepare('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 120')
    .all(req.auth!.tenantId);
  res.json({ logs });
});

managementRouter.get('/notifications', (req: AuthedRequest, res) => {
  const notifications = db
    .prepare(
      `SELECT * FROM notifications WHERE tenant_id = ? AND (user_id IS NULL OR user_id = ?) ORDER BY created_at DESC LIMIT 40`
    )
    .all(req.auth!.tenantId, req.auth!.userId);
  res.json({ notifications });
});

managementRouter.patch('/notifications/:id/read', (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND tenant_id = ?').run(
    new Date().toISOString(),
    String(req.params.id),
    req.auth!.tenantId
  );
  res.json({ ok: true });
});

// =========================================================
// ABONNEMENT MENSUEL SAAS, FACTURES PDF & PARAMÈTRES TENANT
// =========================================================
managementRouter.get('/subscription', requirePermission('subscription'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const plansMap = getPlansMap();
  const invoices = db
    .prepare('SELECT * FROM subscription_invoices WHERE tenant_id = ? ORDER BY created_at DESC')
    .all(tenantId);
  const activeUsers = (
    db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(tenantId) as { cnt: number }
  ).cnt;
  const tablesCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM tables WHERE tenant_id = ?').get(tenantId) as { cnt: number }
  ).cnt;

  res.json({
    tenant: req.tenant,
    currentPlan: plansMap[req.tenant!.plan_id],
    plans: Object.values(plansMap),
    currencies: SUPPORTED_CURRENCIES,
    usage: { activeUsers, tablesCount },
    invoices,
  });
});

managementRouter.post('/subscription/change-plan', requirePermission('subscription'), (req: AuthedRequest, res, next) => {
  try {
    const { planId, provider = 'manual' } = req.body ?? {};
    const plansMap = getPlansMap();
    if (!planId || !(String(planId) in plansMap)) {
      res.status(400).json({ error: 'Forfait SaaS invalide.' });
      return;
    }

    const result = changePlanAtomic({
      tenantId: req.auth!.tenantId,
      planId: String(planId) as PlanId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      provider,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

managementRouter.post('/subscription/cancel', requirePermission('subscription'), (req: AuthedRequest, res) => {
  db.prepare(`UPDATE tenants SET subscription_status = 'cancelled' WHERE id = ?`).run(req.auth!.tenantId);
  logAudit({
    tenantId: req.auth!.tenantId,
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'SUBSCRIPTION_CANCELLED',
    entityType: 'subscription',
  });
  res.json({ ok: true, subscription_status: 'cancelled' });
});

managementRouter.get('/subscription/invoices/:id/pdf', requirePermission('subscription'), async (req: AuthedRequest, res, next) => {
  try {
    const pdfBuffer = await buildSaaSInvoicePdfBuffer(String(req.params.id), req.auth!.tenantId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="facture-saas-${String(req.params.id)}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

managementRouter.put('/tenant', requirePermission('settings'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, type, country, currency, address, phone, email, tax_rate, latitude, longitude } = req.body ?? {};

  if (currency !== undefined && !isValidCurrency(String(currency))) {
    res.status(400).json({ error: `Devise ISO 4217 non supportée : ${currency}` });
    return;
  }

  const prev = db.prepare('SELECT currency, name FROM tenants WHERE id = ?').get(tenantId) as {
    currency: string;
    name: string;
  };
  const nextCurrency = currency ? String(currency).toUpperCase() : null;

  withTransaction(() => {
    db.prepare(
      `UPDATE tenants SET
        name = COALESCE(?, name),
        type = COALESCE(?, type),
        country = COALESCE(?, country),
        currency = COALESCE(?, currency),
        address = COALESCE(?, address),
        phone = COALESCE(?, phone),
        email = COALESCE(?, email),
        tax_rate = COALESCE(?, tax_rate),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude)
       WHERE id = ?`
    ).run(
      name ?? null,
      type ?? null,
      country ? String(country).toUpperCase() : null,
      nextCurrency,
      address ?? null,
      phone ?? null,
      email ?? null,
      tax_rate !== undefined ? Number(tax_rate) : null,
      latitude !== undefined ? (latitude === null ? null : Number(latitude)) : null,
      longitude !== undefined ? (longitude === null ? null : Number(longitude)) : null,
      tenantId
    );

    if (nextCurrency && nextCurrency !== prev.currency) {
      logAudit({
        tenantId,
        userId: req.auth!.userId,
        userName: req.auth!.name,
        action: 'CURRENCY_CHANGED',
        entityType: 'tenant',
        entityId: tenantId,
        details: { from: prev.currency, to: nextCurrency, note: 'Historique financier conservé intact' },
      });
    }
  });

  res.json(db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId));
});
