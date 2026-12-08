import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import { roundForCurrency } from '../currencies.js';
import { logAudit } from './auditService.js';
import { emitKdsUpdate } from '../realtime.js';
import { createNotification } from './notificationService.js';

export function getOrderWithItems(orderId: string, tenantId: string) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?').get(orderId, tenantId) as
    | Record<string, unknown>
    | undefined;
  if (!order) return null;
  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ? ORDER BY created_at ASC')
    .all(orderId, tenantId);
  const payments = db
    .prepare('SELECT * FROM payments WHERE order_id = ? AND tenant_id = ? ORDER BY created_at ASC')
    .all(orderId, tenantId);
  const delivery = db
    .prepare(
      `SELECT d.*, dr.name as driver_name, dr.phone as driver_phone, dr.vehicle_type as driver_vehicle
       FROM deliveries d
       LEFT JOIN delivery_drivers dr ON dr.id = d.driver_id
       WHERE d.order_id = ? AND d.tenant_id = ?`
    )
    .get(orderId, tenantId);

  return {
    ...order,
    items,
    payment: payments[0] ?? null,
    payments,
    delivery: delivery ?? null,
  };
}

export function deductStockForItems(
  tenantId: string,
  items: Array<{ product_id: string; quantity: number }>,
  orderNumber: string,
  userName: string
): void {
  const now = new Date().toISOString();
  for (const item of items) {
    const links = db
      .prepare(
        `SELECT pi.ingredient_id, pi.quantity_used, i.name
         FROM product_ingredients pi
         JOIN ingredients i ON i.id = pi.ingredient_id
         WHERE pi.tenant_id = ? AND pi.product_id = ?`
      )
      .all(tenantId, item.product_id) as Array<{ ingredient_id: string; quantity_used: number; name: string }>;

    for (const link of links) {
      const qtyOut = Number((link.quantity_used * item.quantity).toFixed(3));
      db.prepare(
        `UPDATE ingredients SET current_stock = MAX(0, ROUND(current_stock - ?, 3)), updated_at = ? WHERE id = ? AND tenant_id = ?`
      ).run(qtyOut, now, link.ingredient_id, tenantId);

      db.prepare(
        `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
         VALUES (?, ?, ?, ?, 'out', ?, ?, ?, ?)`
      ).run(
        `sm-${crypto.randomUUID().slice(0, 8)}`,
        tenantId,
        link.ingredient_id,
        link.name,
        qtyOut,
        `Commande ${orderNumber}`,
        userName,
        now
      );
    }
  }
}

export function createOrderAtomic(params: {
  tenantId: string;
  currency: string;
  tenantAddress?: string;
  tenantLat?: number | null;
  tenantLng?: number | null;
  userId: string;
  userName: string;
  type: 'dine_in' | 'takeaway' | 'delivery';
  table_id?: string | null;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  delivery_zone_id?: string | null;
  delivery_fee: number;
  discount_amount: number;
  notes: string;
  items: Array<{
    product_id: string;
    quantity: number;
    notes: string;
    variant_name?: string;
    addons?: Array<{ name: string; price_delta: number }>;
  }>;
}) {
  const result = withTransaction(() => {
    let tableName = params.type === 'takeaway' ? 'À emporter' : params.type === 'delivery' ? 'Livraison' : 'Comptoir';
    if (params.type === 'dine_in' && params.table_id) {
      const table = db
        .prepare('SELECT id, name FROM tables WHERE id = ? AND tenant_id = ?')
        .get(String(params.table_id), params.tenantId) as { id: string; name: string } | undefined;
      if (!table) {
        throw Object.assign(new Error('Table introuvable.'), { status: 404 });
      }
      tableName = table.name;
    }

    const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
    const countRow = db
      .prepare('SELECT COUNT(*) as cnt FROM orders WHERE tenant_id = ?')
      .get(params.tenantId) as { cnt: number };
    const orderNumber = `CMD-${String(countRow.cnt + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();

    let subtotal = 0;
    let taxAmount = 0;
    let totalCost = 0;

    const resolvedItems: Array<{
      product_id: string;
      product_name: string;
      station: string;
      quantity: number;
      unit_price: number;
      unit_cost: number;
      tax_rate: number;
      notes: string;
      variant_name: string;
      addons_json: string;
    }> = [];

    for (const raw of params.items) {
      const prod = db
        .prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?')
        .get(String(raw.product_id), params.tenantId) as
        | {
            id: string;
            name: string;
            price: number;
            cost_price: number;
            tax_rate: number;
            station: string;
            available: number;
            variants_json: string;
          }
        | undefined;
      if (!prod) continue;

      let unitPrice = prod.price;
      if (raw.variant_name && prod.variants_json) {
        try {
          const variants = JSON.parse(prod.variants_json) as Array<{ name: string; price_delta: number }>;
          const matched = variants.find((v) => v.name === raw.variant_name);
          if (matched) unitPrice += Number(matched.price_delta || 0);
        } catch {
          // ignore invalid json
        }
      }
      const addonsList = raw.addons ?? [];
      for (const ad of addonsList) {
        unitPrice += Number(ad.price_delta || 0);
      }

      const qty = Math.max(1, Number(raw.quantity || 1));
      const lineTtc = unitPrice * qty;
      const lineHt = lineTtc / (1 + prod.tax_rate / 100);
      subtotal += lineHt;
      taxAmount += lineTtc - lineHt;
      totalCost += prod.cost_price * qty;

      resolvedItems.push({
        product_id: prod.id,
        product_name: raw.variant_name ? `${prod.name} (${raw.variant_name})` : prod.name,
        station: prod.station,
        quantity: qty,
        unit_price: roundForCurrency(unitPrice, params.currency),
        unit_cost: prod.cost_price,
        tax_rate: prod.tax_rate,
        notes: String(raw.notes || ''),
        variant_name: String(raw.variant_name || ''),
        addons_json: JSON.stringify(addonsList),
      });
    }

    if (resolvedItems.length === 0) {
      throw Object.assign(new Error('Aucun produit valide trouvé.'), { status: 400 });
    }

    // Calcul des frais de livraison (zone ou frais manuel)
    let fee = params.type === 'delivery' ? Number(params.delivery_fee || 0) : 0;
    let distanceKm: number | null = null;
    if (params.type === 'delivery') {
      if (
        params.tenantLat != null &&
        params.tenantLng != null &&
        params.delivery_lat != null &&
        params.delivery_lng != null
      ) {
        distanceKm = haversineKm(params.tenantLat, params.tenantLng, params.delivery_lat, params.delivery_lng);
      }
      if (params.delivery_zone_id) {
        const zone = db
          .prepare('SELECT * FROM delivery_zones WHERE id = ? AND tenant_id = ? AND active = 1')
          .get(params.delivery_zone_id, params.tenantId) as
          | { base_fee: number; per_km_fee: number; max_distance_km: number; min_order_amount: number }
          | undefined;
        if (zone) {
          const dist = distanceKm ?? 1;
          fee = roundForCurrency(zone.base_fee + dist * zone.per_km_fee, params.currency);
        }
      }
    }

    const disc = Math.max(0, Number(params.discount_amount || 0));
    const totalAmount = Math.max(0, roundForCurrency(subtotal + taxAmount + fee - disc, params.currency));
    const trackingToken =
      params.type === 'delivery' ? `trk-${crypto.randomBytes(8).toString('hex')}` : null;

    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, customer_phone, delivery_address, delivery_lat, delivery_lng, delivery_zone_id, delivery_distance_km, delivery_fee, currency, tracking_token, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, notes, waiter_id, waiter_name, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent_to_kitchen', 'unpaid', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      params.tenantId,
      orderNumber,
      params.type,
      params.table_id ? String(params.table_id) : null,
      tableName,
      params.customer_name,
      params.customer_phone,
      params.delivery_address,
      params.delivery_lat ?? null,
      params.delivery_lng ?? null,
      params.delivery_zone_id ?? null,
      distanceKm,
      fee,
      params.currency,
      trackingToken,
      roundForCurrency(subtotal, params.currency),
      roundForCurrency(taxAmount, params.currency),
      disc,
      totalAmount,
      roundForCurrency(totalCost, params.currency),
      params.notes,
      params.userId,
      params.userName,
      now,
      now
    );

    for (const it of resolvedItems) {
      db.prepare(
        `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, variant_name, addons_json, kitchen_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        `oit-${crypto.randomUUID().slice(0, 8)}`,
        params.tenantId,
        orderId,
        it.product_id,
        it.product_name,
        it.station,
        it.quantity,
        it.unit_price,
        it.unit_cost,
        it.tax_rate,
        it.notes,
        it.variant_name,
        it.addons_json,
        now
      );
    }

    if (params.type === 'dine_in' && params.table_id) {
      db.prepare(`UPDATE tables SET status = 'occupied', current_order_id = ? WHERE id = ? AND tenant_id = ?`).run(
        orderId,
        String(params.table_id),
        params.tenantId
      );
    }

    deductStockForItems(params.tenantId, resolvedItems, orderNumber, params.userName);

    // Création automatique de la fiche de livraison si commande en livraison
    if (params.type === 'delivery' && trackingToken) {
      const delId = `del-${crypto.randomUUID().slice(0, 8)}`;
      const estMins = distanceKm != null ? Math.max(8, Math.round((distanceKm / 22) * 60 + 10)) : null;
      db.prepare(
        `INSERT INTO deliveries (id, tenant_id, order_id, driver_id, tracking_token, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, delivery_fee, currency, estimated_minutes, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        delId,
        params.tenantId,
        orderId,
        trackingToken,
        params.tenantAddress ?? '',
        params.tenantLat ?? null,
        params.tenantLng ?? null,
        params.delivery_address || 'Adresse non précisée',
        params.delivery_lat ?? null,
        params.delivery_lng ?? null,
        distanceKm,
        fee,
        params.currency,
        estMins,
        now,
        now
      );
      db.prepare(
        `INSERT INTO delivery_events (id, tenant_id, delivery_id, status, actor_id, actor_name, note, created_at)
         VALUES (?, ?, ?, 'pending', ?, ?, 'Commande de livraison créée et envoyée en cuisine', ?)`
      ).run(`delev-${crypto.randomUUID().slice(0, 8)}`, params.tenantId, delId, params.userId, params.userName, now);
    }

    logAudit({
      tenantId: params.tenantId,
      userId: params.userId,
      userName: params.userName,
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: orderId,
      details: { orderNumber, type: params.type, totalAmount, currency: params.currency },
    });

    return getOrderWithItems(orderId, params.tenantId)!;
  });

  emitKdsUpdate(params.tenantId, 'kds:order_updated', result);
  if (params.type === 'delivery') {
    const orderSummary = result as Record<string, unknown>;
    createNotification({
      tenantId: params.tenantId,
      eventType: 'delivery_pending',
      title: `Nouvelle livraison ${String(orderSummary.order_number ?? '')}`,
      message: `En attente d'attribution d'un livreur (${params.delivery_address || 'adresse à confirmer'})`,
      entityId: String(orderSummary.id ?? ''),
    });
  }
  return result;
}

export function payOrderAtomic(params: {
  tenantId: string;
  orderId: string;
  userId: string;
  userName: string;
  method: 'card' | 'cash' | 'meal_voucher' | 'transfer' | 'mixed';
  tip_amount: number;
  discount_amount: number;
  cash_received: number;
  splits?: Array<{ method: 'card' | 'cash' | 'meal_voucher' | 'transfer'; amount: number; cash_received?: number }>;
}) {
  const result = withTransaction(() => {
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
      .get(params.orderId, params.tenantId) as Record<string, unknown> | undefined;
    if (!order) {
      throw Object.assign(new Error('Commande introuvable.'), { status: 404 });
    }
    if (order.payment_status === 'paid') {
      throw Object.assign(new Error('Cette commande est déjà encaissée.'), { status: 400 });
    }

    const currency = String(order.currency || 'EUR');
    const tip = Math.max(0, roundForCurrency(params.tip_amount, currency));
    const currentTotal = Number(order.total_amount);
    const extraDiscount = Math.min(currentTotal, Math.max(0, roundForCurrency(params.discount_amount, currency)));
    const finalAmount = Math.max(0, roundForCurrency(currentTotal - extraDiscount, currency));

    const payCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM payments WHERE tenant_id = ?').get(params.tenantId) as { cnt: number }
    ).cnt;
    const year = new Date().getFullYear();
    const invoiceNumber = `FAC-${year}-${String(payCount + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();

    if (params.method === 'mixed' && params.splits && params.splits.length > 0) {
      const splitSum = roundForCurrency(
        params.splits.reduce((acc, s) => acc + s.amount, 0),
        currency
      );
      if (Math.abs(splitSum - finalAmount) > (currency === 'XOF' || currency === 'XAF' ? 1 : 0.05)) {
        throw Object.assign(
          new Error(`La somme des règlements mixtes (${splitSum}) doit égaler le total (${finalAmount}).`),
          { status: 400 }
        );
      }
      params.splits.forEach((sp, idx) => {
        const cashRec =
          sp.method === 'cash' ? Math.max(sp.amount, Number(sp.cash_received || sp.amount)) : 0;
        const changeGiven = sp.method === 'cash' ? Math.max(0, roundForCurrency(cashRec - sp.amount, currency)) : 0;
        db.prepare(
          `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, currency, tip_amount, cash_received, change_given, cashier_id, cashier_name, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
        ).run(
          `pay-${crypto.randomUUID().slice(0, 8)}`,
          params.tenantId,
          params.orderId,
          `${invoiceNumber}-${idx + 1}`,
          sp.method,
          roundForCurrency(sp.amount, currency),
          currency,
          idx === 0 ? tip : 0,
          cashRec,
          changeGiven,
          params.userId,
          params.userName,
          now
        );
      });
    } else {
      const cashRec =
        params.method === 'cash' ? Math.max(finalAmount + tip, Number(params.cash_received || finalAmount + tip)) : 0;
      const changeGiven =
        params.method === 'cash' ? Math.max(0, roundForCurrency(cashRec - (finalAmount + tip), currency)) : 0;

      db.prepare(
        `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, currency, tip_amount, cash_received, change_given, cashier_id, cashier_name, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
      ).run(
        `pay-${crypto.randomUUID().slice(0, 8)}`,
        params.tenantId,
        params.orderId,
        invoiceNumber,
        params.method,
        finalAmount,
        currency,
        tip,
        cashRec,
        changeGiven,
        params.userId,
        params.userName,
        now
      );
    }

    db.prepare(
      `UPDATE orders SET status = 'paid', payment_status = 'paid', discount_amount = discount_amount + ?, tip_amount = ?, total_amount = ?, paid_at = ? WHERE id = ? AND tenant_id = ?`
    ).run(extraDiscount, tip, finalAmount, now, params.orderId, params.tenantId);

    if (order.table_id) {
      db.prepare(`UPDATE tables SET status = 'cleaning', current_order_id = NULL WHERE id = ? AND tenant_id = ?`).run(
        String(order.table_id),
        params.tenantId
      );
    }

    logAudit({
      tenantId: params.tenantId,
      userId: params.userId,
      userName: params.userName,
      action: 'ORDER_PAID',
      entityType: 'order',
      entityId: params.orderId,
      details: { invoiceNumber, method: params.method, finalAmount, tip, currency },
    });

    return getOrderWithItems(params.orderId, params.tenantId)!;
  });

  emitKdsUpdate(params.tenantId, 'kds:order_updated', result);
  return result;
}

export function refundOrderAtomic(params: {
  tenantId: string;
  orderId: string;
  userId: string;
  userName: string;
  amount: number;
  reason: string;
}) {
  return withTransaction(() => {
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
      .get(params.orderId, params.tenantId) as Record<string, unknown> | undefined;
    if (!order) throw Object.assign(new Error('Commande introuvable.'), { status: 404 });
    if (order.payment_status !== 'paid') {
      throw Object.assign(new Error('Seule une commande encaissée peut être remboursée.'), { status: 400 });
    }

    const currency = String(order.currency || 'EUR');
    const maxRefundable = Number(order.total_amount) - Number(order.refunded_amount || 0);
    const refundAmt = roundForCurrency(params.amount, currency);
    if (refundAmt <= 0 || refundAmt > maxRefundable) {
      throw Object.assign(new Error(`Montant remboursable maximum : ${maxRefundable}`), { status: 400 });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE orders SET refunded_amount = refunded_amount + ?, refund_reason = ? WHERE id = ? AND tenant_id = ?`
    ).run(refundAmt, params.reason, params.orderId, params.tenantId);

    db.prepare(
      `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, currency, tip_amount, cash_received, change_given, cashier_id, cashier_name, status, created_at)
       VALUES (?, ?, ?, ?, 'refund', ?, ?, 0, 0, 0, ?, ?, 'refunded', ?)`
    ).run(
      `ref-${crypto.randomUUID().slice(0, 8)}`,
      params.tenantId,
      params.orderId,
      `AVOIR-${Date.now().toString().slice(-6)}`,
      -refundAmt,
      currency,
      params.userId,
      params.userName,
      now
    );

    logAudit({
      tenantId: params.tenantId,
      userId: params.userId,
      userName: params.userName,
      action: 'ORDER_REFUNDED',
      entityType: 'order',
      entityId: params.orderId,
      details: { amount: refundAmt, reason: params.reason, currency },
    });

    return getOrderWithItems(params.orderId, params.tenantId)!;
  });
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}
