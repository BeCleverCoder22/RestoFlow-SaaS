import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import {
  assignDriverAtomic,
  createDriverAtomic,
  DELIVERY_STATUSES,
  getDeliveryDetails,
  INCIDENT_REASONS,
  recordDriverGpsAtomic,
  transitionDeliveryAtomic,
  type DeliveryStatus,
} from '../services/deliveryService.js';
import { createDriverSchema, gpsUpdateSchema, validateBody } from '../validators/schemas.js';
import { logAudit } from '../services/auditService.js';

export const deliveriesRouter = Router();
deliveriesRouter.use(requireAuth);

// =========================================================
// GESTION RESTAURANT : LIVRAISONS, LIVREURS & ZONES
// =========================================================
deliveriesRouter.get('/deliveries', requirePermission('deliveries'), requireFeature('takeaway_delivery'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { status, driverId, q } = req.query;

  let where = 'WHERE d.tenant_id = ?';
  const params: (string | number)[] = [tenantId];

  if (status && String(status) !== 'all') {
    where += ' AND d.status = ?';
    params.push(String(status));
  }
  if (driverId && String(driverId) !== 'all') {
    where += ' AND d.driver_id = ?';
    params.push(String(driverId));
  }
  if (q && String(q).trim()) {
    where += ' AND (o.order_number LIKE ? OR o.customer_name LIKE ? OR d.dropoff_address LIKE ?)';
    const pattern = `%${String(q).trim()}%`;
    params.push(pattern, pattern, pattern);
  }

  const deliveries = db
    .prepare(
      `SELECT d.*, o.order_number, o.customer_name, o.customer_phone, o.total_amount, o.currency, o.status as order_status,
              dr.name as driver_name, dr.phone as driver_phone, dr.vehicle_type as driver_vehicle, dr.photo_url as driver_photo,
              dr.current_lat as driver_lat, dr.current_lng as driver_lng, dr.last_location_at as driver_location_at
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       LEFT JOIN delivery_drivers dr ON dr.id = d.driver_id
       ${where}
       ORDER BY d.created_at DESC
       LIMIT 100`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const drivers = db
    .prepare('SELECT * FROM delivery_drivers WHERE tenant_id = ? ORDER BY active DESC, available DESC, name ASC')
    .all(tenantId);

  // Statistiques globales livraisons
  const allDels = db
    .prepare('SELECT status, delivery_fee, assigned_at, delivered_at FROM deliveries WHERE tenant_id = ?')
    .all(tenantId) as Array<{ status: string; delivery_fee: number; assigned_at: string | null; delivered_at: string | null }>;

  let completed = 0;
  let failed = 0;
  let active = 0;
  let revenueFees = 0;
  let totalMins = 0;
  let timedCount = 0;

  for (const d of allDels) {
    if (d.status === 'delivered') {
      completed++;
      revenueFees += Number(d.delivery_fee || 0);
      if (d.assigned_at && d.delivered_at) {
        const mins = (new Date(d.delivered_at).getTime() - new Date(d.assigned_at).getTime()) / 60000;
        if (mins >= 0 && mins < 300) {
          totalMins += mins;
          timedCount++;
        }
      }
    } else if (d.status === 'failed' || d.status === 'cancelled') {
      failed++;
    } else {
      active++;
    }
  }

  const finishedTotal = completed + failed;
  const successRate = finishedTotal > 0 ? Math.round((completed / finishedTotal) * 100) : 100;
  const avgDurationMin = timedCount > 0 ? Math.round(totalMins / timedCount) : null;

  res.json({
    deliveries,
    drivers,
    incidentReasons: INCIDENT_REASONS,
    stats: {
      total: allDels.length,
      active,
      completed,
      failed,
      successRate,
      avgDurationMin,
      deliveryRevenue: Number(revenueFees.toFixed(2)),
    },
  });
});

deliveriesRouter.get('/deliveries/zones', requirePermission('orders'), (req: AuthedRequest, res) => {
  const zones = db
    .prepare('SELECT * FROM delivery_zones WHERE tenant_id = ? ORDER BY max_distance_km ASC')
    .all(req.auth!.tenantId);
  res.json({ zones });
});

deliveriesRouter.post('/deliveries/zones', requirePermission('deliveries'), requireFeature('takeaway_delivery'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, base_fee = 2.5, per_km_fee = 0.8, max_distance_km = 10, min_order_amount = 0 } = req.body ?? {};
  if (!name) {
    res.status(400).json({ error: 'Nom de zone requis.' });
    return;
  }
  const id = `dz-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO delivery_zones (id, tenant_id, name, base_fee, per_km_fee, max_distance_km, min_order_amount, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(id, tenantId, String(name).trim(), Number(base_fee), Number(per_km_fee), Number(max_distance_km), Number(min_order_amount));
  res.status(201).json(db.prepare('SELECT * FROM delivery_zones WHERE id = ?').get(id));
});

deliveriesRouter.get('/deliveries/drivers', requirePermission('deliveries'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const drivers = db
    .prepare(
      `SELECT d.*,
        (SELECT COUNT(*) FROM deliveries del WHERE del.driver_id = d.id AND del.status = 'delivered') as delivered_count,
        (SELECT COUNT(*) FROM deliveries del WHERE del.driver_id = d.id AND del.status IN ('assigned','accepted','picked_up','in_transit','arrived')) as active_count
       FROM delivery_drivers d
       WHERE d.tenant_id = ?
       ORDER BY d.active DESC, d.name ASC`
    )
    .all(tenantId);
  res.json({ drivers });
});

deliveriesRouter.post(
  '/deliveries/drivers',
  requirePermission('deliveries'),
  requireFeature('takeaway_delivery'),
  validateBody(createDriverSchema),
  (req: AuthedRequest, res, next) => {
    try {
      const drv = createDriverAtomic({
        tenantId: req.auth!.tenantId,
        planId: req.tenant!.plan_id,
        actorId: req.auth!.userId,
        actorName: req.auth!.name,
        ...req.body,
      });
      res.status(201).json(drv);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      next(err);
    }
  }
);

deliveriesRouter.put('/deliveries/drivers/:id', requirePermission('deliveries'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const driverId = String(req.params.id);
  const { name, phone, vehicle_type, plate_number, available, active } = req.body ?? {};

  const existing = db
    .prepare('SELECT * FROM delivery_drivers WHERE id = ? AND tenant_id = ?')
    .get(driverId, tenantId) as { user_id: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Livreur introuvable.' });
    return;
  }

  db.prepare(
    `UPDATE delivery_drivers SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      vehicle_type = COALESCE(?, vehicle_type),
      plate_number = COALESCE(?, plate_number),
      available = COALESCE(?, available),
      active = COALESCE(?, active)
     WHERE id = ? AND tenant_id = ?`
  ).run(
    name ?? null,
    phone ?? null,
    vehicle_type ?? null,
    plate_number ?? null,
    available !== undefined ? (available ? 1 : 0) : null,
    active !== undefined ? (active ? 1 : 0) : null,
    driverId,
    tenantId
  );

  if (active !== undefined) {
    db.prepare('UPDATE users SET active = ? WHERE id = ? AND tenant_id = ?').run(
      active ? 1 : 0,
      existing.user_id,
      tenantId
    );
  }

  res.json(db.prepare('SELECT * FROM delivery_drivers WHERE id = ?').get(driverId));
});

deliveriesRouter.get('/deliveries/:id', requirePermission('deliveries'), (req: AuthedRequest, res) => {
  const details = getDeliveryDetails(String(req.params.id), req.auth!.tenantId);
  if (!details) {
    res.status(404).json({ error: 'Livraison introuvable.' });
    return;
  }
  res.json(details);
});

deliveriesRouter.post('/deliveries/:id/assign', requirePermission('deliveries'), requireFeature('takeaway_delivery'), (req: AuthedRequest, res, next) => {
  try {
    const updated = assignDriverAtomic({
      tenantId: req.auth!.tenantId,
      deliveryId: String(req.params.id),
      driverId: req.body?.driverId ?? null,
      actorId: req.auth!.userId,
      actorName: req.auth!.name,
    });
    res.json(updated);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

deliveriesRouter.patch('/deliveries/:id/status', requirePermission('deliveries'), (req: AuthedRequest, res, next) => {
  try {
    const status = String(req.body?.status || '') as DeliveryStatus;
    if (!DELIVERY_STATUSES.includes(status)) {
      res.status(400).json({ error: 'Statut de livraison invalide.' });
      return;
    }
    const updated = transitionDeliveryAtomic({
      tenantId: req.auth!.tenantId,
      deliveryId: String(req.params.id),
      nextStatus: status,
      actorId: req.auth!.userId,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      note: req.body?.note,
      incidentReason: req.body?.incidentReason,
      incidentNotes: req.body?.incidentNotes,
    });
    res.json(updated);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

// =========================================================
// PORTAIL MOBILE LIVREUR (permissions strictement limitées)
// =========================================================
deliveriesRouter.get('/driver/me', requirePermission('driver_portal'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const driver = db
    .prepare('SELECT * FROM delivery_drivers WHERE tenant_id = ? AND user_id = ?')
    .get(tenantId, req.auth!.userId) as Record<string, unknown> | undefined;
  if (!driver) {
    res.status(404).json({ error: 'Profil livreur non associé à ce compte.' });
    return;
  }

  const missions = db
    .prepare(
      `SELECT d.*, o.order_number, o.customer_name, o.customer_phone, o.total_amount, o.currency, o.notes as order_notes
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       WHERE d.tenant_id = ? AND d.driver_id = ? AND d.status NOT IN ('delivered', 'cancelled')
       ORDER BY d.updated_at DESC`
    )
    .all(tenantId, String(driver.id));

  const history = db
    .prepare(
      `SELECT d.*, o.order_number, o.customer_name, o.total_amount, o.currency
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       WHERE d.tenant_id = ? AND d.driver_id = ? AND d.status IN ('delivered', 'failed', 'cancelled')
       ORDER BY d.updated_at DESC
       LIMIT 30`
    )
    .all(tenantId, String(driver.id));

  res.json({
    driver,
    restaurant: {
      name: req.tenant!.name,
      address: req.tenant!.address,
      phone: req.tenant!.phone,
      lat: req.tenant!.latitude,
      lng: req.tenant!.longitude,
    },
    missions,
    history,
    incidentReasons: INCIDENT_REASONS,
  });
});

deliveriesRouter.patch('/driver/availability', requirePermission('driver_portal'), (req: AuthedRequest, res) => {
  const available = Boolean(req.body?.available);
  db.prepare('UPDATE delivery_drivers SET available = ? WHERE tenant_id = ? AND user_id = ?').run(
    available ? 1 : 0,
    req.auth!.tenantId,
    req.auth!.userId
  );
  logAudit({
    tenantId: req.auth!.tenantId,
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'DRIVER_AVAILABILITY_CHANGED',
    entityType: 'delivery_driver',
    details: { available },
  });
  res.json({ ok: true, available });
});

deliveriesRouter.post(
  '/driver/gps',
  requirePermission('driver_portal'),
  validateBody(gpsUpdateSchema),
  (req: AuthedRequest, res, next) => {
    try {
      const loc = recordDriverGpsAtomic({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        ...req.body,
      });
      res.json(loc);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      next(err);
    }
  }
);

deliveriesRouter.post('/driver/deliveries/:id/accept', requirePermission('driver_portal'), (req: AuthedRequest, res, next) => {
  try {
    const updated = transitionDeliveryAtomic({
      tenantId: req.auth!.tenantId,
      deliveryId: String(req.params.id),
      nextStatus: 'accepted',
      actorId: req.auth!.userId,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      note: 'Mission acceptée par le livreur',
    });
    res.json(updated);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

deliveriesRouter.post('/driver/deliveries/:id/refuse', requirePermission('driver_portal'), (req: AuthedRequest, res, next) => {
  try {
    const updated = transitionDeliveryAtomic({
      tenantId: req.auth!.tenantId,
      deliveryId: String(req.params.id),
      nextStatus: 'pending',
      actorId: req.auth!.userId,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      note: req.body?.reason ? `Mission refusée : ${req.body.reason}` : 'Mission refusée par le livreur',
    });
    res.json(updated);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

deliveriesRouter.patch('/driver/deliveries/:id/status', requirePermission('driver_portal'), (req: AuthedRequest, res, next) => {
  try {
    const status = String(req.body?.status || '') as DeliveryStatus;
    if (!['picked_up', 'in_transit', 'arrived', 'delivered', 'failed'].includes(status)) {
      res.status(400).json({ error: 'Transition non autorisée pour un livreur.' });
      return;
    }
    const updated = transitionDeliveryAtomic({
      tenantId: req.auth!.tenantId,
      deliveryId: String(req.params.id),
      nextStatus: status,
      actorId: req.auth!.userId,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      note: req.body?.note,
      incidentReason: req.body?.incidentReason,
      incidentNotes: req.body?.incidentNotes,
    });
    res.json(updated);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});
