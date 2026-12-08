import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { hashPassword, requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import { PLANS, planHasFeature, type PlanId, type Role } from '../plans.js';

export const managementRouter = Router();
managementRouter.use(requireAuth);

// =========================================================
// EMPLOYÉS & RÔLES
// =========================================================
managementRouter.get('/employees', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const employees = db
    .prepare(
      `SELECT id, tenant_id, name, email, pin_code, role, phone, hourly_rate, active, created_at
       FROM users WHERE tenant_id = ? ORDER BY active DESC, role ASC, name ASC`
    )
    .all(tenantId);
  const plan = PLANS[req.tenant!.plan_id];
  const activeCount = (employees as Array<{ active: number }>).filter((e) => e.active === 1).length;
  res.json({ employees, activeCount, maxUsers: plan.maxUsers });
});

managementRouter.post('/employees', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const plan = PLANS[req.tenant!.plan_id];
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

  const { name, email, password = 'demo1234', pin_code = '0000', role = 'WAITER', phone = '', hourly_rate = 14 } = req.body ?? {};
  if (!name || !email) {
    res.status(400).json({ error: 'Nom et email de l’employé requis.' });
    return;
  }
  if (!['OWNER', 'ADMIN', 'CASHIER', 'WAITER', 'KITCHEN'].includes(String(role))) {
    res.status(400).json({ error: 'Rôle invalide.' });
    return;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE tenant_id = ? AND email = ?').get(tenantId, normalizedEmail);
  if (exists) {
    res.status(409).json({ error: 'Un employé avec cet email existe déjà dans cet établissement.' });
    return;
  }

  const id = `u-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, role, phone, hourly_rate, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    tenantId,
    String(name).trim(),
    normalizedEmail,
    hashPassword(String(password)),
    String(pin_code).slice(0, 4).padStart(4, '0'),
    String(role) as Role,
    String(phone),
    Number(hourly_rate),
    new Date().toISOString()
  );

  res.status(201).json(
    db
      .prepare('SELECT id, tenant_id, name, email, pin_code, role, phone, hourly_rate, active, created_at FROM users WHERE id = ?')
      .get(id)
  );
});

managementRouter.put('/employees/:id', requirePermission('employees'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, role, pin_code, phone, hourly_rate, active } = req.body ?? {};

  if (active === true) {
    const current = db.prepare('SELECT active FROM users WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId) as
      | { active: number }
      | undefined;
    if (current && current.active === 0) {
      const plan = PLANS[req.tenant!.plan_id];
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
  }

  db.prepare(
    `UPDATE users SET
      name = COALESCE(?, name),
      role = COALESCE(?, role),
      pin_code = COALESCE(?, pin_code),
      phone = COALESCE(?, phone),
      hourly_rate = COALESCE(?, hourly_rate),
      active = COALESCE(?, active)
     WHERE id = ? AND tenant_id = ?`
  ).run(
    name ?? null,
    role ?? null,
    pin_code ? String(pin_code).slice(0, 4) : null,
    phone ?? null,
    hourly_rate !== undefined ? Number(hourly_rate) : null,
    active !== undefined ? (active ? 1 : 0) : null,
    String(req.params.id),
    tenantId
  );

  res.json(
    db
      .prepare('SELECT id, tenant_id, name, email, pin_code, role, phone, hourly_rate, active, created_at FROM users WHERE id = ? AND tenant_id = ?')
      .get(String(req.params.id), tenantId)
  );
});

// =========================================================
// STATISTIQUES QUOTIDIENNES, HEBDOMADAIRES & MENSUELLES + BÉNÉFICES
// =========================================================
managementRouter.get('/stats', requirePermission('stats'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const requestedPeriod = String(req.query.period || 'daily');
  const period = ['daily', 'weekly', 'monthly'].includes(requestedPeriod) ? requestedPeriod : 'daily';

  if ((period === 'weekly' || period === 'monthly') && !planHasFeature(req.tenant!.plan_id, 'stats_weekly_monthly')) {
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

  const summary = db
    .prepare(
      `SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(total_amount), 0) as revenue_ttc,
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

  // Dépenses d'approvisionnement reçues sur la période
  const supplySpend = (
    db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as spend FROM purchase_orders WHERE tenant_id = ? AND status = 'received' AND received_at >= ?`
      )
      .get(tenantId, startIso) as { spend: number }
  ).spend;

  const grossProfit = Number((summary.revenue_ht - summary.cogs).toFixed(2));
  const marginPercent = summary.revenue_ht > 0 ? Number(((grossProfit / summary.revenue_ht) * 100).toFixed(1)) : 0;
  const avgBasket = summary.order_count > 0 ? Number((summary.revenue_ttc / summary.order_count).toFixed(2)) : 0;

  // Par canal (Sur place / À emporter / Livraison)
  const byType = db
    .prepare(
      `SELECT type, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as revenue
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?
       GROUP BY type`
    )
    .all(tenantId, startIso);

  // Par moyen de paiement
  const byPaymentMethod = db
    .prepare(
      `SELECT method, COUNT(*) as count, COALESCE(SUM(amount), 0) as total
       FROM payments
       WHERE tenant_id = ? AND created_at >= ?
       GROUP BY method`
    )
    .all(tenantId, startIso);

  // Top produits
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

  // Série temporelle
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
      cur.revenue = Number((cur.revenue + o.total_amount).toFixed(2));
      cur.profit = Number((cur.profit + (o.subtotal - o.total_cost)).toFixed(2));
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
        cur.revenue = Number((cur.revenue + o.total_amount).toFixed(2));
        cur.profit = Number((cur.profit + (o.subtotal - o.total_cost)).toFixed(2));
        cur.orders += 1;
      }
    }
  }

  // Indicateurs live du service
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
    kpis: {
      revenueTtc: Number(summary.revenue_ttc.toFixed(2)),
      revenueHt: Number(summary.revenue_ht.toFixed(2)),
      taxTotal: Number(summary.tax_total.toFixed(2)),
      cogs: Number(summary.cogs.toFixed(2)),
      grossProfit,
      marginPercent,
      orderCount: summary.order_count,
      avgBasket,
      tips: Number(summary.tips.toFixed(2)),
      supplySpend: Number(supplySpend.toFixed(2)),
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
        COUNT(*) as orders,
        ROUND(SUM(total_amount), 2) as revenue_ttc,
        ROUND(SUM(tax_amount), 2) as tva,
        ROUND(SUM(subtotal - total_cost), 2) as gross_profit
       FROM orders
       WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?
       GROUP BY substr(paid_at, 1, 10)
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
// ABONNEMENT MENSUEL SAAS & PARAMÈTRES TENANT
// =========================================================
managementRouter.get('/subscription', requirePermission('subscription'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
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
    currentPlan: PLANS[req.tenant!.plan_id],
    plans: Object.values(PLANS),
    usage: { activeUsers, tablesCount },
    invoices,
  });
});

managementRouter.post('/subscription/change-plan', requirePermission('subscription'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { planId } = req.body ?? {};
  if (!planId || !(String(planId) in PLANS)) {
    res.status(400).json({ error: 'Forfait SaaS invalide.' });
    return;
  }

  const nextPlan = PLANS[String(planId) as PlanId];
  const activeUsers = (
    db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(tenantId) as { cnt: number }
  ).cnt;
  if (activeUsers > nextPlan.maxUsers) {
    res.status(400).json({
      error: `Impossible de passer au forfait ${nextPlan.name} : vous avez ${activeUsers} utilisateurs actifs (max ${nextPlan.maxUsers}). Désactivez d’abord certains comptes.`,
    });
    return;
  }

  const now = new Date();
  const cycleEnd = new Date(now);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);

  db.prepare(
    `UPDATE tenants SET plan_id = ?, subscription_status = 'active', billing_cycle_start = ?, billing_cycle_end = ? WHERE id = ?`
  ).run(nextPlan.id, now.toISOString(), cycleEnd.toISOString(), tenantId);

  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, status, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?)`
  ).run(
    `subinv-${crypto.randomUUID().slice(0, 8)}`,
    tenantId,
    nextPlan.id,
    nextPlan.priceMonthly,
    now.toISOString(),
    cycleEnd.toISOString(),
    `SAAS-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    now.toISOString()
  );

  res.json({ ok: true, plan: nextPlan });
});

managementRouter.put('/tenant', requirePermission('settings'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, type, address, phone, email, tax_rate } = req.body ?? {};
  db.prepare(
    `UPDATE tenants SET
      name = COALESCE(?, name),
      type = COALESCE(?, type),
      address = COALESCE(?, address),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      tax_rate = COALESCE(?, tax_rate)
     WHERE id = ?`
  ).run(
    name ?? null,
    type ?? null,
    address ?? null,
    phone ?? null,
    email ?? null,
    tax_rate !== undefined ? Number(tax_rate) : null,
    tenantId
  );

  res.json(db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId));
});
