import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import { hashPassword, hashPin } from '../auth.js';
import { getPlansMap } from './planService.js';
import { logAudit } from './auditService.js';
import { createNotification } from './notificationService.js';
import { emitDeliveryUpdate } from '../realtime.js';
import { haversineKm } from './orderService.js';

export const DELIVERY_STATUSES = [
  'pending',
  'assigned',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'in_transit',
  'arrived',
  'delivered',
  'failed',
  'cancelled',
] as const;

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const INCIDENT_REASONS = [
  'Client injoignable',
  'Client absent',
  'Adresse incorrecte',
  'Livreur indisponible',
  'Commande endommagée',
  'Livraison annulée',
  'Problème technique',
] as const;

const ALLOWED_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  pending: ['assigned', 'cancelled'],
  assigned: ['accepted', 'pending', 'cancelled'],
  accepted: ['preparing', 'ready_for_pickup', 'picked_up', 'cancelled', 'failed'],
  preparing: ['ready_for_pickup', 'picked_up', 'cancelled', 'failed'],
  ready_for_pickup: ['picked_up', 'cancelled', 'failed'],
  picked_up: ['in_transit', 'arrived', 'delivered', 'failed'],
  in_transit: ['arrived', 'delivered', 'failed'],
  arrived: ['delivered', 'failed'],
  delivered: [],
  failed: ['pending', 'assigned'],
  cancelled: [],
};

const ACTIVE_GPS_STATUSES = new Set<string>([
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'in_transit',
  'arrived',
]);

export function createDriverAtomic(params: {
  tenantId: string;
  planId: 'starter' | 'pro' | 'enterprise';
  actorId: string;
  actorName: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  pinCode?: string;
  vehicle_type: string;
  plate_number: string;
  photo_url: string;
}) {
  return withTransaction(() => {
    const plan = getPlansMap()[params.planId];
    const activeCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(params.tenantId) as {
        cnt: number;
      }
    ).cnt;
    if (activeCount >= plan.maxUsers) {
      throw Object.assign(
        new Error(`Limite de ${plan.maxUsers} utilisateurs atteinte pour le forfait ${plan.name}.`),
        { status: 402 }
      );
    }

    const normalizedEmail = params.email.trim().toLowerCase();
    const exists = db
      .prepare('SELECT id FROM users WHERE tenant_id = ? AND email = ?')
      .get(params.tenantId, normalizedEmail);
    if (exists) {
      throw Object.assign(new Error('Un utilisateur avec cet email existe déjà dans cet établissement.'), {
        status: 409,
      });
    }

    const now = new Date().toISOString();
    const userId = `u-${crypto.randomUUID().slice(0, 8)}`;
    const driverId = `drv-${crypto.randomUUID().slice(0, 8)}`;
    const pin = params.pinCode || String(Math.floor(1000 + Math.random() * 9000));

    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, 'DELIVERY_DRIVER', ?, 14.0, 1, ?)`
    ).run(
      userId,
      params.tenantId,
      params.name,
      normalizedEmail,
      hashPassword(params.password),
      hashPin(pin),
      params.phone,
      now
    );

    db.prepare(
      `INSERT INTO delivery_drivers (id, tenant_id, user_id, name, phone, email, photo_url, vehicle_type, plate_number, available, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
    ).run(
      driverId,
      params.tenantId,
      userId,
      params.name,
      params.phone,
      normalizedEmail,
      params.photo_url,
      params.vehicle_type,
      params.plate_number,
      now
    );

    logAudit({
      tenantId: params.tenantId,
      userId: params.actorId,
      userName: params.actorName,
      action: 'DRIVER_CREATED',
      entityType: 'delivery_driver',
      entityId: driverId,
      details: { name: params.name, vehicle_type: params.vehicle_type },
    });

    return db.prepare('SELECT * FROM delivery_drivers WHERE id = ?').get(driverId);
  });
}

export function assignDriverAtomic(params: {
  tenantId: string;
  deliveryId: string;
  driverId?: string | null; // null/undefined = attribution automatique
  actorId: string;
  actorName: string;
}) {
  const updated = withTransaction(() => {
    const del = db
      .prepare('SELECT * FROM deliveries WHERE id = ? AND tenant_id = ?')
      .get(params.deliveryId, params.tenantId) as Record<string, unknown> | undefined;
    if (!del) throw Object.assign(new Error('Livraison introuvable.'), { status: 404 });

    let chosenDriver: Record<string, unknown> | undefined;
    if (params.driverId) {
      chosenDriver = db
        .prepare('SELECT * FROM delivery_drivers WHERE id = ? AND tenant_id = ? AND active = 1')
        .get(params.driverId, params.tenantId) as Record<string, unknown> | undefined;
      if (!chosenDriver) throw Object.assign(new Error('Livreur introuvable ou inactif.'), { status: 404 });
    } else {
      const availDrivers = db
        .prepare('SELECT * FROM delivery_drivers WHERE tenant_id = ? AND active = 1 AND available = 1')
        .all(params.tenantId) as Array<Record<string, unknown>>;
      if (availDrivers.length === 0) {
        throw Object.assign(new Error('Aucun livreur disponible actuellement.'), { status: 400 });
      }
      if (del.pickup_lat != null && del.pickup_lng != null) {
        availDrivers.sort((a, b) => {
          const da =
            a.current_lat != null && a.current_lng != null
              ? haversineKm(Number(del.pickup_lat), Number(del.pickup_lng), Number(a.current_lat), Number(a.current_lng))
              : 9999;
          const dbDist =
            b.current_lat != null && b.current_lng != null
              ? haversineKm(Number(del.pickup_lat), Number(del.pickup_lng), Number(b.current_lat), Number(b.current_lng))
              : 9999;
          return da - dbDist;
        });
      }
      chosenDriver = availDrivers[0];
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE deliveries SET driver_id = ?, status = 'assigned', assigned_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`
    ).run(String(chosenDriver.id), now, now, params.deliveryId, params.tenantId);

    db.prepare(
      `INSERT INTO delivery_events (id, tenant_id, delivery_id, status, actor_id, actor_name, note, created_at)
       VALUES (?, ?, ?, 'assigned', ?, ?, ?, ?)`
    ).run(
      `delev-${crypto.randomUUID().slice(0, 8)}`,
      params.tenantId,
      params.deliveryId,
      params.actorId,
      params.actorName,
      `Attribuée à ${chosenDriver.name}`,
      now
    );

    logAudit({
      tenantId: params.tenantId,
      userId: params.actorId,
      userName: params.actorName,
      action: 'DELIVERY_ASSIGNED',
      entityType: 'delivery',
      entityId: params.deliveryId,
      details: { driverId: chosenDriver.id, driverName: chosenDriver.name },
    });

    return {
      delivery: getDeliveryDetails(params.deliveryId, params.tenantId),
      driverUserId: String(chosenDriver.user_id),
      driverName: String(chosenDriver.name),
      trackingToken: String(del.tracking_token),
    };
  });

  createNotification({
    tenantId: params.tenantId,
    userId: updated.driverUserId,
    eventType: 'delivery_assigned',
    title: 'Nouvelle mission de livraison',
    message: `Mission attribuée à ${updated.driverName}`,
    entityId: params.deliveryId,
  });
  emitDeliveryUpdate(params.tenantId, updated.trackingToken, 'delivery:updated', updated.delivery, updated.driverUserId);
  return updated.delivery;
}

export function transitionDeliveryAtomic(params: {
  tenantId: string;
  deliveryId: string;
  nextStatus: DeliveryStatus;
  actorId: string;
  actorName: string;
  actorRole: string;
  note?: string;
  incidentReason?: string;
  incidentNotes?: string;
}) {
  const result = withTransaction(() => {
    const del = db
      .prepare('SELECT * FROM deliveries WHERE id = ? AND tenant_id = ?')
      .get(params.deliveryId, params.tenantId) as Record<string, unknown> | undefined;
    if (!del) throw Object.assign(new Error('Livraison introuvable.'), { status: 404 });

    // Un livreur ne peut agir que sur ses propres missions
    let driverUserId: string | null = null;
    if (del.driver_id) {
      const drv = db
        .prepare('SELECT id, user_id FROM delivery_drivers WHERE id = ? AND tenant_id = ?')
        .get(String(del.driver_id), params.tenantId) as { id: string; user_id: string } | undefined;
      driverUserId = drv?.user_id ?? null;
    }

    if (params.actorRole === 'DELIVERY_DRIVER' && driverUserId !== params.actorId) {
      throw Object.assign(new Error('Accès refusé : cette livraison ne vous est pas attribuée.'), { status: 403 });
    }

    const currentStatus = String(del.status) as DeliveryStatus;
    const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(params.nextStatus)) {
      throw Object.assign(
        new Error(`Transition de statut interdite : ${currentStatus} → ${params.nextStatus}`),
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const unassignOnRefusal = params.nextStatus === 'pending' && currentStatus === 'assigned';

    db.prepare(
      `UPDATE deliveries SET
        status = ?,
        driver_id = CASE WHEN ? = 1 THEN NULL ELSE driver_id END,
        accepted_at = CASE WHEN ? = 'accepted' THEN COALESCE(accepted_at, ?) ELSE accepted_at END,
        picked_up_at = CASE WHEN ? = 'picked_up' THEN COALESCE(picked_up_at, ?) ELSE picked_up_at END,
        arrived_at = CASE WHEN ? = 'arrived' THEN COALESCE(arrived_at, ?) ELSE arrived_at END,
        delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, ?) ELSE delivered_at END,
        incident_reason = CASE WHEN ? IN ('failed', 'cancelled') THEN COALESCE(?, incident_reason) ELSE incident_reason END,
        incident_notes = CASE WHEN ? IN ('failed', 'cancelled') THEN COALESCE(?, incident_notes) ELSE incident_notes END,
        updated_at = ?
       WHERE id = ? AND tenant_id = ?`
    ).run(
      params.nextStatus,
      unassignOnRefusal ? 1 : 0,
      params.nextStatus,
      now,
      params.nextStatus,
      now,
      params.nextStatus,
      now,
      params.nextStatus,
      now,
      params.nextStatus,
      params.incidentReason ?? null,
      params.nextStatus,
      params.incidentNotes ?? null,
      now,
      params.deliveryId,
      params.tenantId
    );

    if (params.nextStatus === 'delivered') {
      db.prepare(`UPDATE orders SET status = 'served' WHERE id = ? AND tenant_id = ? AND status != 'paid'`).run(
        String(del.order_id),
        params.tenantId
      );
    }

    const eventNote =
      params.note ||
      (params.incidentReason ? `${params.incidentReason}${params.incidentNotes ? ` — ${params.incidentNotes}` : ''}` : '') ||
      `Statut mis à jour : ${params.nextStatus}`;

    db.prepare(
      `INSERT INTO delivery_events (id, tenant_id, delivery_id, status, actor_id, actor_name, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `delev-${crypto.randomUUID().slice(0, 8)}`,
      params.tenantId,
      params.deliveryId,
      params.nextStatus,
      params.actorId,
      params.actorName,
      eventNote,
      now
    );

    logAudit({
      tenantId: params.tenantId,
      userId: params.actorId,
      userName: params.actorName,
      action: 'DELIVERY_STATUS_CHANGED',
      entityType: 'delivery',
      entityId: params.deliveryId,
      details: { from: currentStatus, to: params.nextStatus, incidentReason: params.incidentReason },
    });

    return {
      delivery: getDeliveryDetails(params.deliveryId, params.tenantId),
      trackingToken: String(del.tracking_token),
      driverUserId,
    };
  });

  const labelMap: Record<string, string> = {
    accepted: 'Mission acceptée par le livreur',
    picked_up: 'Commande récupérée au restaurant',
    in_transit: 'Livreur en route vers le client',
    arrived: 'Livreur arrivé à destination',
    delivered: 'Livraison terminée',
    failed: 'Incident signalé sur la livraison',
    cancelled: 'Livraison annulée',
  };
  if (labelMap[params.nextStatus]) {
    createNotification({
      tenantId: params.tenantId,
      eventType: `delivery_${params.nextStatus}`,
      title: labelMap[params.nextStatus],
      message: params.incidentReason || params.note || `Livraison ${params.deliveryId}`,
      entityId: params.deliveryId,
    });
  }

  emitDeliveryUpdate(
    params.tenantId,
    result.trackingToken,
    'delivery:updated',
    result.delivery,
    result.driverUserId
  );
  return result.delivery;
}

export function recordDriverGpsAtomic(params: {
  tenantId: string;
  userId: string;
  lat: number;
  lng: number;
  accuracy?: number;
  deliveryId?: string;
}) {
  const driver = db
    .prepare('SELECT * FROM delivery_drivers WHERE tenant_id = ? AND user_id = ? AND active = 1')
    .get(params.tenantId, params.userId) as Record<string, unknown> | undefined;
  if (!driver) throw Object.assign(new Error('Profil livreur introuvable ou désactivé.'), { status: 404 });

  // Respect de la confidentialité : suivi GPS autorisé uniquement pendant une livraison active
  const activeDelivery = params.deliveryId
    ? (db
        .prepare('SELECT * FROM deliveries WHERE id = ? AND tenant_id = ? AND driver_id = ?')
        .get(params.deliveryId, params.tenantId, String(driver.id)) as Record<string, unknown> | undefined)
    : (db
        .prepare(
          `SELECT * FROM deliveries WHERE tenant_id = ? AND driver_id = ? AND status IN ('accepted','preparing','ready_for_pickup','picked_up','in_transit','arrived') ORDER BY updated_at DESC LIMIT 1`
        )
        .get(params.tenantId, String(driver.id)) as Record<string, unknown> | undefined);

  if (!activeDelivery || !ACTIVE_GPS_STATUSES.has(String(activeDelivery.status))) {
    throw Object.assign(
      new Error('Suivi GPS refusé : aucune livraison active en cours pour ce livreur.'),
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  let etaMins: number | null = activeDelivery.estimated_minutes as number | null;
  if (activeDelivery.dropoff_lat != null && activeDelivery.dropoff_lng != null) {
    const remainingKm = haversineKm(
      params.lat,
      params.lng,
      Number(activeDelivery.dropoff_lat),
      Number(activeDelivery.dropoff_lng)
    );
    etaMins = Math.max(1, Math.round((remainingKm / 25) * 60));
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE delivery_drivers SET current_lat = ?, current_lng = ?, last_location_at = ? WHERE id = ? AND tenant_id = ?`
    ).run(params.lat, params.lng, now, String(driver.id), params.tenantId);

    db.prepare(
      `INSERT INTO delivery_locations (id, tenant_id, delivery_id, driver_id, lat, lng, accuracy, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `dloc-${crypto.randomUUID().slice(0, 8)}`,
      params.tenantId,
      String(activeDelivery.id),
      String(driver.id),
      params.lat,
      params.lng,
      params.accuracy ?? null,
      now
    );

    if (etaMins !== null) {
      db.prepare(`UPDATE deliveries SET estimated_minutes = ?, updated_at = ? WHERE id = ?`).run(
        etaMins,
        now,
        String(activeDelivery.id)
      );
    }
  });

  const locationPayload = {
    deliveryId: String(activeDelivery.id),
    driverId: String(driver.id),
    lat: params.lat,
    lng: params.lng,
    accuracy: params.accuracy ?? null,
    estimatedMinutes: etaMins,
    recordedAt: now,
  };

  emitDeliveryUpdate(
    params.tenantId,
    String(activeDelivery.tracking_token),
    'delivery:location',
    locationPayload,
    params.userId
  );

  return locationPayload;
}

export function getDeliveryDetails(deliveryId: string, tenantId: string) {
  const del = db
    .prepare(
      `SELECT d.*, o.order_number, o.customer_name, o.customer_phone, o.total_amount, o.currency, o.status as order_status,
              dr.name as driver_name, dr.phone as driver_phone, dr.vehicle_type as driver_vehicle, dr.photo_url as driver_photo,
              dr.current_lat as driver_lat, dr.current_lng as driver_lng, dr.last_location_at as driver_location_at
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       LEFT JOIN delivery_drivers dr ON dr.id = d.driver_id
       WHERE d.id = ? AND d.tenant_id = ?`
    )
    .get(deliveryId, tenantId) as Record<string, unknown> | undefined;

  if (!del) return null;
  const events = db
    .prepare('SELECT * FROM delivery_events WHERE delivery_id = ? ORDER BY created_at ASC')
    .all(deliveryId);
  const trail = db
    .prepare('SELECT lat, lng, accuracy, recorded_at FROM delivery_locations WHERE delivery_id = ? ORDER BY recorded_at ASC LIMIT 200')
    .all(deliveryId);
  return { ...del, events, trail };
}

export function getPublicTrackingByToken(trackingToken: string) {
  const row = db
    .prepare(
      `SELECT d.id, d.tracking_token, d.status, d.pickup_address, d.pickup_lat, d.pickup_lng,
              d.dropoff_address, d.dropoff_lat, d.dropoff_lng, d.distance_km, d.estimated_minutes,
              d.updated_at, d.created_at,
              o.order_number, o.status as order_status,
              t.name as restaurant_name, t.phone as restaurant_phone,
              dr.name as driver_name, dr.photo_url as driver_photo, dr.vehicle_type as driver_vehicle,
              dr.phone as driver_phone, dr.current_lat as driver_lat, dr.current_lng as driver_lng, dr.last_location_at as driver_location_at
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       JOIN tenants t ON t.id = d.tenant_id
       LEFT JOIN delivery_drivers dr ON dr.id = d.driver_id
       WHERE d.tracking_token = ?`
    )
    .get(trackingToken) as Record<string, unknown> | undefined;

  if (!row) return null;

  const events = db
    .prepare('SELECT status, note, created_at FROM delivery_events WHERE delivery_id = ? ORDER BY created_at ASC')
    .all(String(row.id));

  // Masquage partiel du téléphone livreur pour contact sécurisé (pas de fuite client/CA)
  const rawPhone = String(row.driver_phone || '');
  const driverContactMasked = rawPhone.length > 4 ? `${rawPhone.slice(0, 4)}•••${rawPhone.slice(-2)}` : rawPhone;

  return {
    trackingToken: row.tracking_token,
    orderNumber: row.order_number,
    orderStatus: row.order_status,
    deliveryStatus: row.status,
    restaurant: {
      name: row.restaurant_name,
      address: row.pickup_address,
      phone: row.restaurant_phone,
      lat: row.pickup_lat,
      lng: row.pickup_lng,
    },
    destination: {
      address: row.dropoff_address,
      lat: row.dropoff_lat,
      lng: row.dropoff_lng,
    },
    driver: row.driver_name
      ? {
          firstName: String(row.driver_name).split(' ')[0],
          fullName: row.driver_name,
          photoUrl: row.driver_photo,
          vehicleType: row.driver_vehicle,
          contactMasked: driverContactMasked,
          lat: ACTIVE_GPS_STATUSES.has(String(row.status)) ? row.driver_lat : null,
          lng: ACTIVE_GPS_STATUSES.has(String(row.status)) ? row.driver_lng : null,
          lastLocationAt: ACTIVE_GPS_STATUSES.has(String(row.status)) ? row.driver_location_at : null,
        }
      : null,
    distanceKm: row.distance_km,
    estimatedMinutes: row.estimated_minutes,
    updatedAt: row.updated_at,
    events,
  };
}
