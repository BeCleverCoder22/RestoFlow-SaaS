import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { requireAuth, requireSuperAdmin, type AuthedRequest } from '../auth.js';
import { getPlansMap } from '../services/planService.js';
import { logAudit } from '../services/auditService.js';
import type { PlanId } from '../plans.js';

export const superAdminRouter = Router();
superAdminRouter.use(requireAuth, requireSuperAdmin);

superAdminRouter.get('/overview', (_req: AuthedRequest, res) => {
  const tenants = db
    .prepare(
      `SELECT t.*,
        (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.active = 1) as users_count,
        (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = t.id) as orders_count
       FROM tenants t
       WHERE t.type != 'platform'
       ORDER BY t.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const plansMap = getPlansMap();
  let mrrEur = 0;
  let activeCount = 0;
  let trialingCount = 0;
  let pastDueCount = 0;
  let suspendedCount = 0;

  for (const t of tenants) {
    const st = String(t.subscription_status);
    if (st === 'active') {
      activeCount++;
      mrrEur += plansMap[String(t.plan_id) as PlanId]?.priceMonthly ?? 0;
    } else if (st === 'trialing') trialingCount++;
    else if (st === 'past_due') pastDueCount++;
    else if (st === 'suspended') suspendedCount++;
  }

  const invoices = db
    .prepare(
      `SELECT si.*, t.name as tenant_name
       FROM subscription_invoices si
       JOIN tenants t ON t.id = si.tenant_id
       ORDER BY si.created_at DESC
       LIMIT 60`
    )
    .all();

  const auditLogs = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 80')
    .all();

  res.json({
    kpis: {
      totalTenants: tenants.length,
      activeCount,
      trialingCount,
      pastDueCount,
      suspendedCount,
      mrrEur,
    },
    tenants,
    plans: Object.values(plansMap),
    invoices,
    auditLogs,
  });
});

superAdminRouter.patch('/tenants/:id/status', (req: AuthedRequest, res) => {
  const tenantId = String(req.params.id);
  const { status } = req.body ?? {};
  if (!['active', 'trialing', 'past_due', 'suspended', 'cancelled'].includes(String(status))) {
    res.status(400).json({ error: 'Statut d’abonnement invalide.' });
    return;
  }

  withTransaction(() => {
    db.prepare('UPDATE tenants SET subscription_status = ? WHERE id = ? AND type != ?').run(
      String(status),
      tenantId,
      'platform'
    );
    if (status === 'suspended') {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE tenant_id = ? AND revoked_at IS NULL').run(
        new Date().toISOString(),
        tenantId
      );
    }
    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'SUPERADMIN_TENANT_STATUS',
      entityType: 'tenant',
      entityId: tenantId,
      details: { status },
    });
  });

  res.json(db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId));
});

superAdminRouter.patch('/tenants/:id/plan', (req: AuthedRequest, res) => {
  const tenantId = String(req.params.id);
  const { planId } = req.body ?? {};
  const plansMap = getPlansMap();
  if (!planId || !(String(planId) in plansMap)) {
    res.status(400).json({ error: 'Forfait invalide.' });
    return;
  }
  db.prepare('UPDATE tenants SET plan_id = ? WHERE id = ? AND type != ?').run(String(planId), tenantId, 'platform');
  logAudit({
    tenantId,
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'SUPERADMIN_TENANT_PLAN',
    entityType: 'tenant',
    entityId: tenantId,
    details: { planId },
  });
  res.json(db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId));
});

superAdminRouter.put('/plans/:id', (req: AuthedRequest, res) => {
  const planId = String(req.params.id);
  const { name, tagline, priceMonthly, maxUsers, maxTables } = req.body ?? {};
  db.prepare(
    `UPDATE plan_configs SET
      name = COALESCE(?, name),
      tagline = COALESCE(?, tagline),
      price_monthly = COALESCE(?, price_monthly),
      max_users = COALESCE(?, max_users),
      max_tables = COALESCE(?, max_tables),
      updated_at = ?
     WHERE id = ?`
  ).run(
    name ?? null,
    tagline ?? null,
    priceMonthly !== undefined ? Number(priceMonthly) : null,
    maxUsers !== undefined ? Number(maxUsers) : null,
    maxTables !== undefined ? Number(maxTables) : null,
    new Date().toISOString(),
    planId
  );

  logAudit({
    tenantId: 'platform',
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'SUPERADMIN_PLAN_UPDATED',
    entityType: 'plan_config',
    entityId: planId,
    details: { priceMonthly, maxUsers, maxTables },
  });
  res.json({ ok: true, plans: Object.values(getPlansMap()) });
});
