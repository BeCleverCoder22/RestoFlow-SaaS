import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import { PLANS, planHasFeature } from '../plans.js';

export const operationsRouter = Router();
operationsRouter.use(requireAuth);

// =========================================================
// MENUS, CATÉGORIES & PRODUITS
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
  if (!name) {
    res.status(400).json({ error: 'Nom de catégorie requis.' });
    return;
  }
  const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(id, tenantId, String(name).trim(), String(color), String(icon), Number(sort_order));
  const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.status(201).json(created);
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
    recipe = [],
  } = req.body ?? {};

  if (!category_id || !name || price === undefined) {
    res.status(400).json({ error: 'Catégorie, nom et prix du produit requis.' });
    return;
  }

  const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    tenantId,
    String(category_id),
    String(name).trim(),
    String(description),
    Number(price),
    Number(cost_price),
    Number(tax_rate),
    Number(prep_time_min),
    String(station),
    available ? 1 : 0,
    String(allergens),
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

  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

operationsRouter.put('/products/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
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
  } = req.body ?? {};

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
      allergens = COALESCE(?, allergens)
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
    String(req.params.id),
    tenantId
  );

  res.json(db.prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

operationsRouter.delete('/products/:id', requirePermission('menu'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  db.prepare('DELETE FROM products WHERE id = ? AND tenant_id = ?').run(String(req.params.id), tenantId);
  res.json({ ok: true });
});

// =========================================================
// TABLES & RÉSERVATIONS
// =========================================================
operationsRouter.get('/tables', (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const tables = db
    .prepare(
      `SELECT t.*, o.order_number, o.total_amount as order_total, o.status as order_status, o.created_at as order_created_at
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
  const plan = PLANS[req.tenant!.plan_id];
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
  res.json(db.prepare('SELECT * FROM reservations WHERE id = ?').get(String(req.params.id)));
});

// =========================================================
// COMMANDES (POS, SUR PLACE, À EMPORTER, LIVRAISON) & CUISINE (KDS)
// =========================================================
function getOrderWithItems(orderId: string, tenantId: string) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?').get(orderId, tenantId) as
    | Record<string, unknown>
    | undefined;
  if (!order) return null;
  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ? ORDER BY created_at ASC')
    .all(orderId, tenantId);
  const payment = db
    .prepare('SELECT * FROM payments WHERE order_id = ? AND tenant_id = ?')
    .get(orderId, tenantId);
  return { ...order, items, payment: payment ?? null };
}

function deductStockForItems(tenantId: string, items: Array<{ product_id: string; quantity: number }>, orderNumber: string, userName: string) {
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

operationsRouter.get('/orders', (req: AuthedRequest, res) => {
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
  }

  const paymentsByOrder: Record<string, unknown> = {};
  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(',');
    const allPays = db
      .prepare(`SELECT * FROM payments WHERE tenant_id = ? AND order_id IN (${placeholders})`)
      .all(tenantId, ...orderIds) as Array<Record<string, unknown>>;
    for (const p of allPays) {
      paymentsByOrder[String(p.order_id)] = p;
    }
  }

  res.json({
    orders: orders.map((o) => ({
      ...o,
      items: itemsByOrder[String(o.id)] ?? [],
      payment: paymentsByOrder[String(o.id)] ?? null,
    })),
  });
});

operationsRouter.post('/orders', requirePermission('pos'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const {
    type = 'dine_in',
    table_id = null,
    customer_name = '',
    customer_phone = '',
    delivery_address = '',
    delivery_fee = 0,
    discount_amount = 0,
    notes = '',
    items = [],
  } = req.body ?? {};

  if (!['dine_in', 'takeaway', 'delivery'].includes(String(type))) {
    res.status(400).json({ error: 'Type de commande invalide.' });
    return;
  }

  if ((type === 'takeaway' || type === 'delivery') && !planHasFeature(req.tenant!.plan_id, 'takeaway_delivery')) {
    res.status(402).json({
      error: `Les commandes à emporter et en livraison nécessitent le forfait Pro ou Enterprise (forfait actuel : ${PLANS[req.tenant!.plan_id].name}).`,
      requiredFeature: 'takeaway_delivery',
    });
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'La commande doit contenir au moins un produit.' });
    return;
  }

  let tableName = type === 'takeaway' ? 'À emporter' : type === 'delivery' ? 'Livraison' : 'Comptoir';
  if (type === 'dine_in' && table_id) {
    const table = db
      .prepare('SELECT id, name FROM tables WHERE id = ? AND tenant_id = ?')
      .get(String(table_id), tenantId) as { id: string; name: string } | undefined;
    if (!table) {
      res.status(404).json({ error: 'Table introuvable.' });
      return;
    }
    tableName = table.name;
  }

  const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM orders WHERE tenant_id = ?').get(tenantId) as { cnt: number };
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
  }> = [];

  for (const raw of items) {
    const prod = db
      .prepare('SELECT * FROM products WHERE id = ? AND tenant_id = ?')
      .get(String(raw.product_id), tenantId) as
      | {
          id: string;
          name: string;
          price: number;
          cost_price: number;
          tax_rate: number;
          station: string;
          available: number;
        }
      | undefined;
    if (!prod) continue;
    const qty = Math.max(1, Number(raw.quantity || 1));
    const lineTtc = prod.price * qty;
    const lineHt = lineTtc / (1 + prod.tax_rate / 100);
    subtotal += lineHt;
    taxAmount += lineTtc - lineHt;
    totalCost += prod.cost_price * qty;
    resolvedItems.push({
      product_id: prod.id,
      product_name: prod.name,
      station: prod.station,
      quantity: qty,
      unit_price: prod.price,
      unit_cost: prod.cost_price,
      tax_rate: prod.tax_rate,
      notes: String(raw.notes || ''),
    });
  }

  if (resolvedItems.length === 0) {
    res.status(400).json({ error: 'Aucun produit valide trouvé.' });
    return;
  }

  const fee = type === 'delivery' ? Number(delivery_fee || 0) : 0;
  const disc = Math.max(0, Number(discount_amount || 0));
  const totalAmount = Math.max(0, Number((subtotal + taxAmount + fee - disc).toFixed(2)));

  db.prepare(
    `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, customer_phone, delivery_address, delivery_fee, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, notes, waiter_id, waiter_name, created_at, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent_to_kitchen', 'unpaid', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orderId,
    tenantId,
    orderNumber,
    String(type),
    table_id ? String(table_id) : null,
    tableName,
    String(customer_name),
    String(customer_phone),
    String(delivery_address),
    fee,
    Number(subtotal.toFixed(2)),
    Number(taxAmount.toFixed(2)),
    disc,
    totalAmount,
    Number(totalCost.toFixed(2)),
    String(notes),
    req.auth!.userId,
    req.auth!.name,
    now,
    now
  );

  for (const it of resolvedItems) {
    db.prepare(
      `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(
      `oit-${crypto.randomUUID().slice(0, 8)}`,
      tenantId,
      orderId,
      it.product_id,
      it.product_name,
      it.station,
      it.quantity,
      it.unit_price,
      it.unit_cost,
      it.tax_rate,
      it.notes,
      now
    );
  }

  if (type === 'dine_in' && table_id) {
    db.prepare(`UPDATE tables SET status = 'occupied', current_order_id = ? WHERE id = ? AND tenant_id = ?`).run(
      orderId,
      String(table_id),
      tenantId
    );
  }

  deductStockForItems(tenantId, resolvedItems, orderNumber, req.auth!.name);

  res.status(201).json(getOrderWithItems(orderId, tenantId));
});

// Ajouter des articles à une commande ouverte (suite de service / desserts / boissons)
operationsRouter.post('/orders/:id/items', requirePermission('pos'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { items = [] } = req.body ?? {};
  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
    .get(String(req.params.id), tenantId) as Record<string, unknown> | undefined;

  if (!order) {
    res.status(404).json({ error: 'Commande introuvable.' });
    return;
  }
  if (order.status === 'paid' || order.status === 'cancelled') {
    res.status(400).json({ error: 'Impossible de modifier une commande déjà clôturée.' });
    return;
  }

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
      String(req.params.id),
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

  // Recalcul des totaux
  const allItems = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ?')
    .all(String(req.params.id), tenantId) as Array<{
    quantity: number;
    unit_price: number;
    unit_cost: number;
    tax_rate: number;
  }>;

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
    Number((subtotal + taxAmount + Number(order.delivery_fee || 0) - Number(order.discount_amount || 0)).toFixed(2))
  );

  db.prepare(
    `UPDATE orders SET subtotal = ?, tax_amount = ?, total_amount = ?, total_cost = ?, status = 'sent_to_kitchen' WHERE id = ? AND tenant_id = ?`
  ).run(
    Number(subtotal.toFixed(2)),
    Number(taxAmount.toFixed(2)),
    totalAmount,
    Number(totalCost.toFixed(2)),
    String(req.params.id),
    tenantId
  );

  deductStockForItems(tenantId, addedItems, String(order.order_number), req.auth!.name);

  res.json(getOrderWithItems(String(req.params.id), tenantId));
});

// Mise à jour statut commande (Cuisine / Salle)
operationsRouter.patch('/orders/:id/status', requirePermission('orders'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { status } = req.body ?? {};
  const allowed = ['sent_to_kitchen', 'preparing', 'ready', 'served', 'cancelled'];
  if (!allowed.includes(String(status))) {
    res.status(400).json({ error: 'Statut de commande invalide.' });
    return;
  }

  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
    .get(String(req.params.id), tenantId) as { id: string; table_id: string | null } | undefined;
  if (!order) {
    res.status(404).json({ error: 'Commande introuvable.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders SET status = ?, ready_at = CASE WHEN ? = 'ready' THEN ? ELSE ready_at END WHERE id = ? AND tenant_id = ?`
  ).run(String(status), String(status), now, String(req.params.id), tenantId);

  if (status === 'preparing' || status === 'ready' || status === 'served') {
    const itemStatus = status === 'preparing' ? 'preparing' : status === 'ready' ? 'ready' : 'served';
    db.prepare(`UPDATE order_items SET kitchen_status = ? WHERE order_id = ? AND tenant_id = ?`).run(
      itemStatus,
      String(req.params.id),
      tenantId
    );
  }

  if (status === 'cancelled' && order.table_id) {
    db.prepare(`UPDATE tables SET status = 'free', current_order_id = NULL WHERE id = ? AND tenant_id = ?`).run(
      order.table_id,
      tenantId
    );
  }

  res.json(getOrderWithItems(String(req.params.id), tenantId));
});

// Mise à jour d'une ligne individuelle sur l'écran cuisine (KDS)
operationsRouter.patch('/orders/:id/items/:itemId/status', requirePermission('kds'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { kitchen_status } = req.body ?? {};
  if (!['pending', 'preparing', 'ready', 'served'].includes(String(kitchen_status))) {
    res.status(400).json({ error: 'Statut cuisine invalide.' });
    return;
  }

  db.prepare(`UPDATE order_items SET kitchen_status = ? WHERE id = ? AND order_id = ? AND tenant_id = ?`).run(
    String(kitchen_status),
    String(req.params.itemId),
    String(req.params.id),
    tenantId
  );

  // Synchronisation automatique du statut global de la commande
  const items = db
    .prepare('SELECT kitchen_status FROM order_items WHERE order_id = ? AND tenant_id = ?')
    .all(String(req.params.id), tenantId) as Array<{ kitchen_status: string }>;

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
    ).run(nextOrderStatus, nextOrderStatus, new Date().toISOString(), String(req.params.id), tenantId);
  }

  res.json(getOrderWithItems(String(req.params.id), tenantId));
});

// =========================================================
// PAIEMENTS & FACTURES
// =========================================================
operationsRouter.post('/orders/:id/pay', requirePermission('payments'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { method = 'card', tip_amount = 0, discount_amount = 0, cash_received = 0 } = req.body ?? {};

  if (!['card', 'cash', 'meal_voucher', 'transfer', 'mixed'].includes(String(method))) {
    res.status(400).json({ error: 'Mode de paiement invalide.' });
    return;
  }

  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND tenant_id = ?')
    .get(String(req.params.id), tenantId) as Record<string, unknown> | undefined;
  if (!order) {
    res.status(404).json({ error: 'Commande introuvable.' });
    return;
  }
  if (order.payment_status === 'paid') {
    res.status(400).json({ error: 'Cette commande est déjà encaissée.' });
    return;
  }

  const tip = Math.max(0, Number(tip_amount || 0));
  const extraDiscount = Math.max(0, Number(discount_amount || 0));
  const finalAmount = Math.max(0, Number((Number(order.total_amount) - extraDiscount).toFixed(2)));
  const cashRec = method === 'cash' ? Math.max(finalAmount + tip, Number(cash_received || finalAmount + tip)) : 0;
  const changeGiven = method === 'cash' ? Math.max(0, Number((cashRec - (finalAmount + tip)).toFixed(2))) : 0;

  const payCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM payments WHERE tenant_id = ?').get(tenantId) as { cnt: number }
  ).cnt;
  const year = new Date().getFullYear();
  const invoiceNumber = `FAC-${year}-${String(payCount + 1).padStart(4, '0')}`;
  const now = new Date().toISOString();
  const payId = `pay-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, tip_amount, cash_received, change_given, cashier_id, cashier_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    payId,
    tenantId,
    String(req.params.id),
    invoiceNumber,
    String(method),
    finalAmount,
    tip,
    cashRec,
    changeGiven,
    req.auth!.userId,
    req.auth!.name,
    now
  );

  db.prepare(
    `UPDATE orders SET status = 'paid', payment_status = 'paid', discount_amount = discount_amount + ?, tip_amount = ?, total_amount = ?, paid_at = ? WHERE id = ? AND tenant_id = ?`
  ).run(extraDiscount, tip, finalAmount, now, String(req.params.id), tenantId);

  if (order.table_id) {
    db.prepare(`UPDATE tables SET status = 'cleaning', current_order_id = NULL WHERE id = ? AND tenant_id = ?`).run(
      String(order.table_id),
      tenantId
    );
  }

  res.json(getOrderWithItems(String(req.params.id), tenantId));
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
