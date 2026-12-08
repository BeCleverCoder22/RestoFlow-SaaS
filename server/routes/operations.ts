import crypto from 'node:crypto';
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import { planHasFeature } from '../plans.js';
import { getPlansMap } from '../services/planService.js';
import { roundForCurrency } from '../currencies.js';
import { logAudit } from '../services/auditService.js';
import { emitKdsUpdate } from '../realtime.js';
import {
  createOrderAtomic,
  deductStockForItems,
  getOrderWithItems,
  payOrderAtomic,
  refundOrderAtomic,
} from '../services/orderService.js';
import { createOrderSchema, payOrderSchema, refundOrderSchema, validateBody } from '../validators/schemas.js';

export const operationsRouter = Router();
operationsRouter.use(requireAuth);

// =========================================================
// MENUS, CATÉGORIES, PRODUITS & RECETTES
// =========================================================
operationsRouter.get('/menu', (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const categories = db
    .prepare('SELECT * FROM categories WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
    .all(tenantId);
  const products = db
    .prepare('SELECT * FROM products WHERE tenant_id = ? ORDER BY name ASC')
    .all(tenantId);
  const recipes = db
    .prepare(
      `SELECT pi.*, i.name as ingredient_name, i.unit
       FROM product_ingredients pi
       JOIN ingredients i ON i.id = pi.ingredient_id
       WHERE pi.tenant_id = ?`
    )
    .all(tenantId);
  res.json({ categories, products, recipes });
});

operationsRouter.post('/categories', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, color = '#ea580c', icon = 'utensils', sort_order = 0 } = req.body ?? {};
  if (!name || String(name).trim().length < 1) {
    res.status(400).json({ error: 'Nom de catégorie requis.' });
    return;
  }
  const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(id, tenantId, String(name).trim(), String(color), String(icon), Number(sort_order));
  res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
});

operationsRouter.put('/categories/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, color, icon, sort_order, active } = req.body ?? {};
  db.prepare(
    `UPDATE categories SET name = COALESCE(?, name), color = COALESCE(?, color), icon = COALESCE(?, icon), sort_order = COALESCE(?, sort_order), active = COALESCE(?, active)
     WHERE id = ? AND tenant_id = ?`
  ).run(
    name ?? null,
    color ?? null,
    icon ?? null,
    sort_order !== undefined ? Number(sort_order) : null,
    active !== undefined ? (active ? 1 : 0) : null,
    String(req.params.id),
    tenantId
  );
  res.json(db.prepare('SELECT * FROM categories WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

operationsRouter.delete('/categories/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  db.prepare('DELETE FROM categories WHERE id = ? AND tenant_id = ?').run(String(req.params.id), tenantId);
  res.json({ ok: true });
});

operationsRouter.post('/products', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const {
    category_id,
    name,
    description = '',
    price,
    cost_price = 0,
    tax_rate = 10,
    prep_time_min = 10,
    station = 'cuisine',
    available = true,
    allergens = '',
    variants = [],
    addons = [],
    recipe = [],
  } = req.body ?? {};

  if (!category_id || !name || price === undefined || Number(price) < 0) {
    res.status(400).json({ error: 'Catégorie, nom et prix valide requis.' });
    return;
  }

  const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
  withTransaction(() => {
    db.prepare(
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, variants_json, addons_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      tenantId,
      String(category_id),
      String(name).trim(),
      String(description),
      Number(price),
      Math.max(0, Number(cost_price)),
      Number(tax_rate),
      Number(prep_time_min),
      String(station),
      available ? 1 : 0,
      String(allergens),
      JSON.stringify(Array.isArray(variants) ? variants : []),
      JSON.stringify(Array.isArray(addons) ? addons : []),
      new Date().toISOString()
    );

    if (Array.isArray(recipe)) {
      for (const r of recipe) {
        if (r.ingredient_id && Number(r.quantity_used) > 0) {
          db.prepare(
            `INSERT INTO product_ingredients (id, tenant_id, product_id, ingredient_id, quantity_used) VALUES (?, ?, ?, ?, ?)`
          ).run(`pi-${crypto.randomUUID().slice(0, 8)}`, tenantId, id, String(r.ingredient_id), Number(r.quantity_used));
        }
      }
    }

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: id,
      details: { name, price },
    });
  });

  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

operationsRouter.put('/products/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const prodId = String(req.params.id);
  const prev = db.prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?').get(prodId, tenantId) as
    | Record<string, unknown>
    | undefined;
  if (!prev) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }

  const {
    category_id,
    name,
    description,
    price,
    cost_price,
    tax_rate,
    prep_time_min,
    station,
    available,
    allergens,
    variants,
    addons,
    recipe,
  } = req.body ?? {};

  if (price !== undefined && Number(price) < 0) {
    res.status(400).json({ error: 'Le prix ne peut pas être négatif.' });
    return;
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE products SET
        category_id = COALESCE(?, category_id),
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        price = COALESCE(?, price),
        cost_price = COALESCE(?, cost_price),
        tax_rate = COALESCE(?, tax_rate),
        prep_time_min = COALESCE(?, prep_time_min),
        station = COALESCE(?, station),
        available = COALESCE(?, available),
        allergens = COALESCE(?, allergens),
        variants_json = COALESCE(?, variants_json),
        addons_json = COALESCE(?, addons_json)
       WHERE id = ? AND tenant_id = ?`
    ).run(
      category_id ?? null,
      name ?? null,
      description ?? null,
      price !== undefined ? Number(price) : null,
      cost_price !== undefined ? Number(cost_price) : null,
      tax_rate !== undefined ? Number(tax_rate) : null,
      prep_time_min !== undefined ? Number(prep_time_min) : null,
      station ?? null,
      available !== undefined ? (available ? 1 : 0) : null,
      allergens ?? null,
      variants !== undefined ? JSON.stringify(variants) : null,
      addons !== undefined ? JSON.stringify(addons) : null,
      prodId,
      tenantId
    );

    if (Array.isArray(recipe)) {
      db.prepare('DELETE FROM product_ingredients WHERE product_id = ? AND tenant_id = ?').run(prodId, tenantId);
      for (const r of recipe) {
        if (r.ingredient_id && Number(r.quantity_used) > 0) {
          db.prepare(
            `INSERT INTO product_ingredients (id, tenant_id, product_id, ingredient_id, quantity_used) VALUES (?, ?, ?, ?, ?)`
          ).run(`pi-${crypto.randomUUID().slice(0, 8)}`, tenantId, prodId, String(r.ingredient_id), Number(r.quantity_used));
        }
      }
    }

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: price !== undefined && Number(price) !== Number(prev.price) ? 'PRODUCT_PRICE_CHANGED' : 'PRODUCT_UPDATED',
      entityType: 'product',
      entityId: prodId,
      details: {
        name: name ?? prev.name,
        oldPrice: prev.price,
        newPrice: price ?? prev.price,
      },
    });
  });

  res.json(db.prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?').get(prodId, tenantId));
});

operationsRouter.delete('/products/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const prodId = String(req.params.id);
  db.prepare('DELETE FROM products WHERE id = ? AND tenant_id = ?').run(prodId, tenantId);
  logAudit({
    tenantId,
    userId: req.auth!.userId,
    userName: req.auth!.name,
    action: 'PRODUCT_DELETED',
    entityType: 'product',
    entityId: prodId,
  });
  res.json({ ok: true });
});

// =========================================================
// TABLES & RÉSERVATIONS
// =========================================================
operationsRouter.get('/tables', requirePermission('tables'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const tables = db
    .prepare(
      `SELECT t.*, o.order_number, o.total_amount as order_total, o.currency as order_currency, o.status as order_status, o.created_at as order_created_at
       FROM tables t
       LEFT JOIN orders o ON o.id = t.current_order_id AND o.tenant_id = t.tenant_id
       WHERE t.tenant_id = ?
       ORDER BY t.zone ASC, t.name ASC`
    )
    .all(tenantId);
  res.json({ tables });
});

operationsRouter.post('/tables', requirePermission('tables'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const plan = getPlansMap()[req.tenant!.plan_id];
  const currentCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM tables WHERE tenant_id = ?').get(tenantId) as { cnt: number }
  ).cnt;
  if (currentCount >= plan.maxTables) {
    res.status(402).json({
      error: `Limite de ${plan.maxTables} tables atteinte pour le forfait ${plan.name}. Passez au forfait supérieur.`,
    });
    return;
  }

  const { name, zone = 'Salle principale', capacity = 4 } = req.body ?? {};
  if (!name) {
    res.status(400).json({ error: 'Nom de table requis.' });
    return;
  }
  const id = `tab-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO tables (id, tenant_id, name, zone, capacity, status) VALUES (?, ?, ?, ?, ?, 'free')`
  ).run(id, tenantId, String(name).trim(), String(zone), Number(capacity));
  res.status(201).json(db.prepare('SELECT * FROM tables WHERE id = ?').get(id));
});

operationsRouter.put('/tables/:id', requirePermission('tables'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, zone, capacity } = req.body ?? {};
  db.prepare(
    `UPDATE tables SET name = COALESCE(?, name), zone = COALESCE(?, zone), capacity = COALESCE(?, capacity) WHERE id = ? AND tenant_id = ?`
  ).run(name ?? null, zone ?? null, capacity !== undefined ? Number(capacity) : null, String(req.params.id), tenantId);
  res.json(db.prepare('SELECT * FROM tables WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

operationsRouter.patch('/tables/:id/status', requirePermission('tables'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { status } = req.body ?? {};
  if (!['free', 'occupied', 'reserved', 'cleaning'].includes(String(status))) {
    res.status(400).json({ error: 'Statut de table invalide.' });
    return;
  }
  db.prepare(
    `UPDATE tables SET status = ?, current_order_id = CASE WHEN ? = 'free' THEN NULL ELSE current_order_id END WHERE id = ? AND tenant_id = ?`
  ).run(String(status), String(status), String(req.params.id), tenantId);
  res.json(db.prepare('SELECT * FROM tables WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

operationsRouter.delete('/tables/:id', requirePermission('tables'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  db.prepare('DELETE FROM tables WHERE id = ? AND tenant_id = ?').run(String(req.params.id), tenantId);
  res.json({ ok: true });
});

operationsRouter.get('/reservations', requirePermission('reservations'), requireFeature('reservations'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const reservations = db
    .prepare(
      `SELECT r.*, t.name as table_name, t.zone as table_zone
       FROM reservations r
       LEFT JOIN tables t ON t.id = r.table_id AND t.tenant_id = r.tenant_id
       WHERE r.tenant_id = ?
       ORDER BY r.reserved_at ASC`
    )
    .all(tenantId);
  res.json({ reservations });
});

operationsRouter.post('/reservations', requirePermission('reservations'), requireFeature('reservations'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { table_id = null, customer_name, customer_phone = '', party_size = 2, reserved_at, notes = '' } = req.body ?? {};
  if (!customer_name || !reserved_at) {
    res.status(400).json({ error: 'Nom du client et date/heure requis.' });
    return;
  }
  const id = `res-${crypto.randomUUID().slice(0, 8)}`;
  withTransaction(() => {
    db.prepare(
      `INSERT INTO reservations (id, tenant_id, table_id, customer_name, customer_phone, party_size, reserved_at, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
    ).run(
      id,
      tenantId,
      table_id || null,
      String(customer_name).trim(),
      String(customer_phone),
      Number(party_size),
      String(reserved_at),
      String(notes),
      new Date().toISOString()
    );

    if (table_id) {
      db.prepare(`UPDATE tables SET status = 'reserved' WHERE id = ? AND tenant_id = ? AND status = 'free'`).run(
        String(table_id),
        tenantId
      );
    }
  });
  res.status(201).json(db.prepare('SELECT * FROM reservations WHERE id = ?').get(id));
});

operationsRouter.patch('/reservations/:id/status', requirePermission('reservations'), requireFeature('reservations'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { status } = req.body ?? {};
  if (!['confirmed', 'seated', 'completed', 'cancelled'].includes(String(status))) {
    res.status(400).json({ error: 'Statut de réservation invalide.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM reservations WHERE id = ? AND tenant_id = ?')
    .get(String(req.params.id), tenantId) as { table_id: string | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Réservation introuvable.' });
    return;
  }
  withTransaction(() => {
    db.prepare('UPDATE reservations SET status = ? WHERE id = ? AND tenant_id = ?').run(
      String(status),
      String(req.params.id),
      tenantId
    );
    if (existing.table_id) {
      if (status === 'seated') {
        db.prepare(`UPDATE tables SET status = 'occupied' WHERE id = ? AND tenant_id = ?`).run(existing.table_id, tenantId);
      } else if (status === 'cancelled' || status === 'completed') {
        db.prepare(`UPDATE tables SET status = 'free' WHERE id = ? AND tenant_id = ? AND status = 'reserved'`).run(
          existing.table_id,
          tenantId
        );
      }
    }
  });
  res.json(db.prepare('SELECT * FROM reservations WHERE id = ?').get(String(req.params.id)));
});

// =========================================================
// COMMANDES (POS, SUR PLACE, À EMPORTER, LIVRAISON) & KDS
// =========================================================
operationsRouter.get('/orders', requirePermission('orders'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { scope = 'active', type } = req.query;

  let where = 'WHERE o.tenant_id = ?';
  const params: (string | number)[] = [tenantId];

  if (scope === 'active') {
    where += ` AND o.status NOT IN ('paid', 'cancelled')`;
  } else if (scope === 'kitchen') {
    where += ` AND o.status IN ('sent_to_kitchen', 'preparing', 'ready')`;
  }

  if (type && ['dine_in', 'takeaway', 'delivery'].includes(String(type))) {
    where += ` AND o.type = ?`;
    params.push(String(type));
  }

  const orders = db
    .prepare(`SELECT o.* FROM orders o ${where} ORDER BY o.created_at DESC LIMIT 120`)
    .all(...params) as Array<Record<string, unknown>>;

  const orderIds = orders.map((o) => String(o.id));
  const itemsByOrder: Record<string, unknown[]> = {};
  const paymentsByOrder: Record<string, unknown[]> = {};
  const deliveriesByOrder: Record<string, unknown> = {};

  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(',');
    const allItems = db
      .prepare(`SELECT * FROM order_items WHERE tenant_id = ? AND order_id IN (${placeholders}) ORDER BY created_at ASC`)
      .all(tenantId, ...orderIds) as Array<Record<string, unknown>>;
    for (const it of allItems) {
      const oid = String(it.order_id);
      if (!itemsByOrder[oid]) itemsByOrder[oid] = [];
      itemsByOrder[oid].push(it);
    }

    const allPays = db
      .prepare(`SELECT * FROM payments WHERE tenant_id = ? AND order_id IN (${placeholders}) ORDER BY created_at ASC`)
      .all(tenantId, ...orderIds) as Array<Record<string, unknown>>;
    for (const p of allPays) {
      const oid = String(p.order_id);
      if (!paymentsByOrder[oid]) paymentsByOrder[oid] = [];
      paymentsByOrder[oid].push(p);
    }

    const allDels = db
      .prepare(
        `SELECT d.*, dr.name as driver_name, dr.phone as driver_phone, dr.vehicle_type as driver_vehicle
         FROM deliveries d
         LEFT JOIN delivery_drivers dr ON dr.id = d.driver_id
         WHERE d.tenant_id = ? AND d.order_id IN (${placeholders})`
      )
      .all(tenantId, ...orderIds) as Array<Record<string, unknown>>;
    for (const d of allDels) {
      deliveriesByOrder[String(d.order_id)] = d;
    }
  }

  res.json({
    orders: orders.map((o) => {
      const pays = paymentsByOrder[String(o.id)] ?? [];
      return {
        ...o,
        items: itemsByOrder[String(o.id)] ?? [],
        payment: pays[0] ?? null,
        payments: pays,
        delivery: deliveriesByOrder[String(o.id)] ?? null,
      };
    }),
  });
});

operationsRouter.post('/orders', requirePermission('pos'), validateBody(createOrderSchema), (req: AuthedRequest, res, next) => {
  try {
    const tenant = req.tenant!;
    const body = req.body;
    const plansMap = getPlansMap();

    if ((body.type === 'takeaway' || body.type === 'delivery') && !planHasFeature(tenant.plan_id, 'takeaway_delivery', plansMap)) {
      res.status(402).json({
        error: `Les commandes à emporter et en livraison nécessitent le forfait Pro ou Enterprise (forfait actuel : ${plansMap[tenant.plan_id].name}).`,
        requiredFeature: 'takeaway_delivery',
      });
      return;
    }

    const order = createOrderAtomic({
      tenantId: req.auth!.tenantId,
      currency: tenant.currency,
      tenantAddress: tenant.address,
      tenantLat: tenant.latitude,
      tenantLng: tenant.longitude,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      ...body,
    });
    res.status(201).json(order);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

// Ajouter des articles à une commande ouverte (atomique)
operationsRouter.post('/orders/:id/items', requirePermission('pos'), (req: AuthedRequest, res, next) => {
  try {
    const tenantId = req.auth!.tenantId;
    const orderId = String(req.params.id);
    const { items = [] } = req.body ?? {};
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Au moins un article requis.' });
      return;
    }

    const updated = withTransaction(() => {
      const order = db
        .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
        .get(orderId, tenantId) as Record<string, unknown> | undefined;
      if (!order) throw Object.assign(new Error('Commande introuvable.'), { status: 404 });
      if (order.status === 'paid' || order.status === 'cancelled') {
        throw Object.assign(new Error('Impossible de modifier une commande déjà clôturée.'), { status: 400 });
      }

      const currency = String(order.currency || req.tenant!.currency || 'EUR');
      const now = new Date().toISOString();
      const addedItems: Array<{ product_id: string; quantity: number }> = [];

      for (const raw of items) {
        const prod = db
          .prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?')
          .get(String(raw.product_id), tenantId) as
          | { id: string; name: string; price: number; cost_price: number; tax_rate: number; station: string }
          | undefined;
        if (!prod) continue;
        const qty = Math.max(1, Number(raw.quantity || 1));
        db.prepare(
          `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
        ).run(
          `oit-${crypto.randomUUID().slice(0, 8)}`,
          tenantId,
          orderId,
          prod.id,
          prod.name,
          prod.station,
          qty,
          prod.price,
          prod.cost_price,
          prod.tax_rate,
          String(raw.notes || ''),
          now
        );
        addedItems.push({ product_id: prod.id, quantity: qty });
      }

      const allItems = db
        .prepare('SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ?')
        .all(orderId, tenantId) as Array<{ quantity: number; unit_price: number; unit_cost: number; tax_rate: number }>;

      let subtotal = 0;
      let taxAmount = 0;
      let totalCost = 0;
      for (const it of allItems) {
        const ttc = it.unit_price * it.quantity;
        const ht = ttc / (1 + it.tax_rate / 100);
        subtotal += ht;
        taxAmount += ttc - ht;
        totalCost += it.unit_cost * it.quantity;
      }
      const totalAmount = Math.max(
        0,
        roundForCurrency(subtotal + taxAmount + Number(order.delivery_fee || 0) - Number(order.discount_amount || 0), currency)
      );

      db.prepare(
        `UPDATE orders SET subtotal = ?, tax_amount = ?, total_amount = ?, total_cost = ?, status = 'sent_to_kitchen' WHERE id = ? AND tenant_id = ?`
      ).run(
        roundForCurrency(subtotal, currency),
        roundForCurrency(taxAmount, currency),
        totalAmount,
        roundForCurrency(totalCost, currency),
        orderId,
        tenantId
      );

      deductStockForItems(tenantId, addedItems, String(order.order_number), req.auth!.name);
      logAudit({
        tenantId,
        userId: req.auth!.userId,
        userName: req.auth!.name,
        action: 'ORDER_ITEMS_ADDED',
        entityType: 'order',
        entityId: orderId,
        details: { addedCount: addedItems.length },
      });
      return getOrderWithItems(orderId, tenantId);
    });

    emitKdsUpdate(tenantId, 'kds:order_updated', updated);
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

// Mise à jour statut commande (Cuisine / Salle)
operationsRouter.patch('/orders/:id/status', requirePermission('orders'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const orderId = String(req.params.id);
  const { status } = req.body ?? {};
  const allowed = ['sent_to_kitchen', 'preparing', 'ready', 'served', 'cancelled'];
  if (!allowed.includes(String(status))) {
    res.status(400).json({ error: 'Statut de commande invalide.' });
    return;
  }

  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
    .get(orderId, tenantId) as { id: string; table_id: string | null } | undefined;
  if (!order) {
    res.status(404).json({ error: 'Commande introuvable.' });
    return;
  }

  const updated = withTransaction(() => {
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE orders SET status = ?, ready_at = CASE WHEN ? = 'ready' THEN ? ELSE ready_at END WHERE id = ? AND tenant_id = ?`
    ).run(String(status), String(status), now, orderId, tenantId);

    if (status === 'preparing' || status === 'ready' || status === 'served') {
      const itemStatus = status === 'preparing' ? 'preparing' : status === 'ready' ? 'ready' : 'served';
      db.prepare(`UPDATE order_items SET kitchen_status = ? WHERE order_id = ? AND tenant_id = ?`).run(
        itemStatus,
        orderId,
        tenantId
      );
    }

    if (status === 'cancelled' && order.table_id) {
      db.prepare(`UPDATE tables SET status = 'free', current_order_id = NULL WHERE id = ? AND tenant_id = ?`).run(
        order.table_id,
        tenantId
      );
    }

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: status === 'cancelled' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_CHANGED',
      entityType: 'order',
      entityId: orderId,
      details: { status },
    });

    return getOrderWithItems(orderId, tenantId);
  });

  emitKdsUpdate(tenantId, 'kds:order_updated', updated);
  res.json(updated);
});

// Mise à jour d'une ligne individuelle sur l'écran cuisine (KDS)
operationsRouter.patch('/orders/:id/items/:itemId/status', requirePermission('kds'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const orderId = String(req.params.id);
  const itemId = String(req.params.itemId);
  const { kitchen_status } = req.body ?? {};
  if (!['pending', 'preparing', 'ready', 'served'].includes(String(kitchen_status))) {
    res.status(400).json({ error: 'Statut cuisine invalide.' });
    return;
  }

  const updated = withTransaction(() => {
    db.prepare(`UPDATE order_items SET kitchen_status = ? WHERE id = ? AND order_id = ? AND tenant_id = ?`).run(
      String(kitchen_status),
      itemId,
      orderId,
      tenantId
    );

    const items = db
      .prepare('SELECT kitchen_status FROM order_items WHERE order_id = ? AND tenant_id = ?')
      .all(orderId, tenantId) as Array<{ kitchen_status: string }>;

    if (items.length > 0) {
      const allServed = items.every((i) => i.kitchen_status === 'served');
      const allReadyOrServed = items.every((i) => i.kitchen_status === 'ready' || i.kitchen_status === 'served');
      const anyPrep = items.some((i) => i.kitchen_status === 'preparing' || i.kitchen_status === 'ready');

      let nextOrderStatus = 'sent_to_kitchen';
      if (allServed) nextOrderStatus = 'served';
      else if (allReadyOrServed) nextOrderStatus = 'ready';
      else if (anyPrep) nextOrderStatus = 'preparing';

      db.prepare(
        `UPDATE orders SET status = ?, ready_at = CASE WHEN ? = 'ready' THEN COALESCE(ready_at, ?) ELSE ready_at END WHERE id = ? AND tenant_id = ? AND status != 'paid'`
      ).run(nextOrderStatus, nextOrderStatus, new Date().toISOString(), orderId, tenantId);
    }

    return getOrderWithItems(orderId, tenantId);
  });

  emitKdsUpdate(tenantId, 'kds:order_updated', updated);
  res.json(updated);
});

// =========================================================
// PAIEMENTS, REMBOURSEMENTS, FACTURES & CLÔTURE DE CAISSE Z
// =========================================================
operationsRouter.post('/orders/:id/pay', requirePermission('payments'), validateBody(payOrderSchema), (req: AuthedRequest, res, next) => {
  try {
    const order = payOrderAtomic({
      tenantId: req.auth!.tenantId,
      orderId: String(req.params.id),
      userId: req.auth!.userId,
      userName: req.auth!.name,
      ...req.body,
    });
    res.json(order);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

operationsRouter.post('/orders/:id/refund', requirePermission('payments'), validateBody(refundOrderSchema), (req: AuthedRequest, res, next) => {
  try {
    const order = refundOrderAtomic({
      tenantId: req.auth!.tenantId,
      orderId: String(req.params.id),
      userId: req.auth!.userId,
      userName: req.auth!.name,
      amount: req.body.amount,
      reason: req.body.reason,
    });
    res.json(order);
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(err);
  }
});

operationsRouter.get('/payments', requirePermission('payments'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const payments = db
    .prepare(
      `SELECT p.*, o.order_number, o.type as order_type, o.table_name, o.customer_name, o.subtotal, o.tax_amount, o.discount_amount
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.tenant_id = ?
       ORDER BY p.created_at DESC
       LIMIT 100`
    )
    .all(tenantId);
  res.json({ payments });
});

operationsRouter.get('/cash-closures', requirePermission('payments'), (req: AuthedRequest, res) => {
  const closures = db
    .prepare('SELECT * FROM cash_closures WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.auth!.tenantId);
  res.json({ closures });
});

operationsRouter.post('/cash-closures', requirePermission('payments'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const countedCash = Number(req.body?.counted_cash ?? 0);
  const notes = String(req.body?.notes ?? '');
  const currency = req.tenant!.currency;

  const closure = withTransaction(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startIso = today.toISOString();

    const rows = db
      .prepare(`SELECT method, amount, tip_amount, status FROM payments WHERE tenant_id = ? AND created_at >= ?`)
      .all(tenantId, startIso) as Array<{ method: string; amount: number; tip_amount: number; status: string }>;

    let totalSales = 0;
    let totalCash = 0;
    let totalCard = 0;
    let totalOther = 0;
    let totalTips = 0;
    let totalRefunds = 0;

    for (const r of rows) {
      if (r.status === 'refunded' || r.amount < 0) {
        totalRefunds += Math.abs(r.amount);
        continue;
      }
      totalSales += r.amount;
      totalTips += r.tip_amount;
      if (r.method === 'cash') totalCash += r.amount;
      else if (r.method === 'card') totalCard += r.amount;
      else totalOther += r.amount;
    }

    const ordersCount = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE tenant_id = ? AND payment_status = 'paid' AND paid_at >= ?`)
        .get(tenantId, startIso) as { cnt: number }
    ).cnt;

    const variance = roundForCurrency(countedCash - totalCash, currency);
    const id = `clos-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO cash_closures (id, tenant_id, closed_by_id, closed_by_name, currency, orders_count, total_sales, total_cash, total_card, total_other, total_tips, total_refunds, counted_cash, variance, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      tenantId,
      req.auth!.userId,
      req.auth!.name,
      currency,
      ordersCount,
      roundForCurrency(totalSales, currency),
      roundForCurrency(totalCash, currency),
      roundForCurrency(totalCard, currency),
      roundForCurrency(totalOther, currency),
      roundForCurrency(totalTips, currency),
      roundForCurrency(totalRefunds, currency),
      roundForCurrency(countedCash, currency),
      variance,
      notes,
      now
    );

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'CASH_CLOSURE_Z',
      entityType: 'cash_closure',
      entityId: id,
      details: { totalSales, totalCash, countedCash, variance, currency },
    });

    return db.prepare('SELECT * FROM cash_closures WHERE id = ?').get(id);
  });

  res.status(201).json(closure);
});
