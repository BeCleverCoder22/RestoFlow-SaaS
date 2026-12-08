import crypto from 'node:crypto';
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { requireAuth, requireFeature, requirePermission, type AuthedRequest } from '../auth.js';
import { logAudit } from '../services/auditService.js';

export const inventoryRouter = Router();
inventoryRouter.use(requireAuth);

// =========================================================
// STOCKS D'INGRÉDIENTS & ALERTES DE RUPTURE
// =========================================================
inventoryRouter.get('/ingredients', requirePermission('inventory'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const ingredients = db
    .prepare(
      `SELECT i.*, s.name as supplier_name
       FROM ingredients i
       LEFT JOIN suppliers s ON s.id = i.supplier_id AND s.tenant_id = i.tenant_id
       WHERE i.tenant_id = ?
       ORDER BY (i.current_stock <= i.min_stock) DESC, i.name ASC`
    )
    .all(tenantId);

  const alerts = (ingredients as Array<{ current_stock: number; min_stock: number }>).filter(
    (ing) => ing.current_stock <= ing.min_stock
  );

  const movements = db
    .prepare('SELECT * FROM stock_movements WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(tenantId);

  res.json({ ingredients, alerts, movements });
});

inventoryRouter.post('/ingredients', requirePermission('inventory'), requireFeature('inventory'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, category = 'Épicerie', unit = 'kg', current_stock = 0, min_stock = 5, unit_cost = 0, supplier_id = null } = req.body ?? {};
  if (!name) {
    res.status(400).json({ error: 'Nom d’ingrédient requis.' });
    return;
  }
  const id = `ing-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ingredients (id, tenant_id, name, category, unit, current_stock, min_stock, unit_cost, supplier_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, tenantId, String(name).trim(), String(category), String(unit), Number(current_stock), Number(min_stock), Number(unit_cost), supplier_id || null, now);

  res.status(201).json(db.prepare('SELECT * FROM ingredients WHERE id = ?').get(id));
});

inventoryRouter.put('/ingredients/:id', requirePermission('inventory'), requireFeature('inventory'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, category, unit, min_stock, unit_cost, supplier_id } = req.body ?? {};
  db.prepare(
    `UPDATE ingredients SET
      name = COALESCE(?, name),
      category = COALESCE(?, category),
      unit = COALESCE(?, unit),
      min_stock = COALESCE(?, min_stock),
      unit_cost = COALESCE(?, unit_cost),
      supplier_id = COALESCE(?, supplier_id),
      updated_at = ?
     WHERE id = ? AND tenant_id = ?`
  ).run(
    name ?? null,
    category ?? null,
    unit ?? null,
    min_stock !== undefined ? Number(min_stock) : null,
    unit_cost !== undefined ? Number(unit_cost) : null,
    supplier_id !== undefined ? supplier_id || null : null,
    new Date().toISOString(),
    String(req.params.id),
    tenantId
  );
  res.json(db.prepare('SELECT * FROM ingredients WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

inventoryRouter.post('/ingredients/:id/adjust', requirePermission('inventory'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { type = 'adjustment', quantity, reason = '' } = req.body ?? {};
  if (!['in', 'out', 'adjustment', 'waste'].includes(String(type)) || quantity === undefined || Number.isNaN(Number(quantity))) {
    res.status(400).json({ error: 'Type de mouvement et quantité valide requis.' });
    return;
  }

  const ingId = String(req.params.id);
  const ing = db
    .prepare('SELECT * FROM ingredients WHERE id = ? AND tenant_id = ?')
    .get(ingId, tenantId) as { id: string; name: string; current_stock: number } | undefined;

  if (!ing) {
    res.status(404).json({ error: 'Ingrédient introuvable.' });
    return;
  }

  const qty = Number(quantity);
  let nextStock = ing.current_stock;
  if (type === 'in') nextStock = ing.current_stock + Math.abs(qty);
  else if (type === 'out' || type === 'waste') nextStock = Math.max(0, ing.current_stock - Math.abs(qty));
  else nextStock = Math.max(0, qty);

  withTransaction(() => {
    const now = new Date().toISOString();
    db.prepare('UPDATE ingredients SET current_stock = ?, updated_at = ? WHERE id = ? AND tenant_id = ?').run(
      Number(nextStock.toFixed(3)),
      now,
      ing.id,
      tenantId
    );

    db.prepare(
      `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `sm-${crypto.randomUUID().slice(0, 8)}`,
      tenantId,
      ing.id,
      ing.name,
      String(type),
      qty,
      String(reason || 'Ajustement manuel'),
      req.auth!.name,
      now
    );

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'STOCK_ADJUSTED',
      entityType: 'ingredient',
      entityId: ing.id,
      details: { type, qty, prevStock: ing.current_stock, nextStock, reason },
    });
  });

  res.json(db.prepare('SELECT * FROM ingredients WHERE id = ?').get(ing.id));
});

// =========================================================
// FOURNISSEURS & APPROVISIONNEMENTS
// =========================================================
inventoryRouter.get('/suppliers', requirePermission('suppliers'), requireFeature('suppliers'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const suppliers = db.prepare('SELECT * FROM suppliers WHERE tenant_id = ? ORDER BY name ASC').all(tenantId);
  const purchaseOrders = db
    .prepare('SELECT * FROM purchase_orders WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(tenantId) as Array<Record<string, unknown>>;

  const poIds = purchaseOrders.map((p) => String(p.id));
  const itemsByPo: Record<string, unknown[]> = {};
  if (poIds.length > 0) {
    const placeholders = poIds.map(() => '?').join(',');
    const poItems = db
      .prepare(`SELECT * FROM purchase_order_items WHERE tenant_id = ? AND purchase_order_id IN (${placeholders})`)
      .all(tenantId, ...poIds) as Array<Record<string, unknown>>;
    for (const it of poItems) {
      const pid = String(it.purchase_order_id);
      if (!itemsByPo[pid]) itemsByPo[pid] = [];
      itemsByPo[pid].push(it);
    }
  }

  res.json({
    suppliers,
    purchaseOrders: purchaseOrders.map((p) => ({ ...p, items: itemsByPo[String(p.id)] ?? [] })),
  });
});

inventoryRouter.post('/suppliers', requirePermission('suppliers'), requireFeature('suppliers'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, contact_name = '', email = '', phone = '', address = '', category = 'Général', lead_time_days = 2, notes = '' } = req.body ?? {};
  if (!name) {
    res.status(400).json({ error: 'Nom du fournisseur requis.' });
    return;
  }
  const id = `sup-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO suppliers (id, tenant_id, name, contact_name, email, phone, address, category, lead_time_days, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, tenantId, String(name).trim(), String(contact_name), String(email), String(phone), String(address), String(category), Number(lead_time_days), String(notes));
  res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

inventoryRouter.put('/suppliers/:id', requirePermission('suppliers'), requireFeature('suppliers'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name, contact_name, email, phone, address, category, lead_time_days, notes } = req.body ?? {};
  db.prepare(
    `UPDATE suppliers SET
      name = COALESCE(?, name),
      contact_name = COALESCE(?, contact_name),
      email = COALESCE(?, email),
      phone = COALESCE(?, phone),
      address = COALESCE(?, address),
      category = COALESCE(?, category),
      lead_time_days = COALESCE(?, lead_time_days),
      notes = COALESCE(?, notes)
     WHERE id = ? AND tenant_id = ?`
  ).run(
    name ?? null,
    contact_name ?? null,
    email ?? null,
    phone ?? null,
    address ?? null,
    category ?? null,
    lead_time_days !== undefined ? Number(lead_time_days) : null,
    notes ?? null,
    String(req.params.id),
    tenantId
  );
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ? AND tenant_id = ?').get(String(req.params.id), tenantId));
});

inventoryRouter.post('/purchase-orders', requirePermission('suppliers'), requireFeature('suppliers'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { supplier_id, expected_date = '', notes = '', status = 'ordered', items = [] } = req.body ?? {};
  if (!supplier_id || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Fournisseur et au moins une ligne d’approvisionnement requis.' });
    return;
  }
  const sup = db
    .prepare('SELECT id, name FROM suppliers WHERE id = ? AND tenant_id = ?')
    .get(String(supplier_id), tenantId) as { id: string; name: string } | undefined;
  if (!sup) {
    res.status(404).json({ error: 'Fournisseur introuvable.' });
    return;
  }

  const poId = withTransaction(() => {
    const id = `po-${crypto.randomUUID().slice(0, 8)}`;
    const countRow = db.prepare('SELECT COUNT(*) as cnt FROM purchase_orders WHERE tenant_id = ?').get(tenantId) as { cnt: number };
    const poNumber = `APPRO-${new Date().getFullYear()}-${String(countRow.cnt + 1).padStart(3, '0')}`;
    const now = new Date().toISOString();
    const currency = req.tenant!.currency;

    let totalAmount = 0;
    const resolved: Array<{ ingredient_id: string; name: string; unit: string; quantity: number; unit_cost: number; line_total: number }> = [];
    for (const raw of items) {
      const ing = db
        .prepare('SELECT id, name, unit, unit_cost FROM ingredients WHERE id = ? AND tenant_id = ?')
        .get(String(raw.ingredient_id), tenantId) as { id: string; name: string; unit: string; unit_cost: number } | undefined;
      if (!ing) continue;
      const qty = Math.max(0.1, Number(raw.quantity || 1));
      const unitCost = raw.unit_cost !== undefined ? Number(raw.unit_cost) : ing.unit_cost;
      const lineTotal = Number((qty * unitCost).toFixed(2));
      totalAmount += lineTotal;
      resolved.push({ ingredient_id: ing.id, name: ing.name, unit: ing.unit, quantity: qty, unit_cost: unitCost, line_total: lineTotal });
    }

    db.prepare(
      `INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, supplier_name, status, total_amount, currency, expected_date, received_at, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(id, tenantId, poNumber, sup.id, sup.name, String(status), Number(totalAmount.toFixed(2)), currency, String(expected_date), String(notes), now);

    for (const r of resolved) {
      db.prepare(
        `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(`poi-${crypto.randomUUID().slice(0, 8)}`, tenantId, id, r.ingredient_id, r.name, r.quantity, r.unit, r.unit_cost, r.line_total);
    }
    return id;
  });

  res.status(201).json(db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId));
});

// Réception atomique d'un bon d'approvisionnement -> incrémentation des stocks
inventoryRouter.patch('/purchase-orders/:id/receive', requirePermission('suppliers'), requireFeature('suppliers'), (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const poId = String(req.params.id);

  const po = db
    .prepare('SELECT * FROM purchase_orders WHERE id = ? AND tenant_id = ?')
    .get(poId, tenantId) as { id: string; po_number: string; status: string } | undefined;
  if (!po) {
    res.status(404).json({ error: 'Bon de commande introuvable.' });
    return;
  }
  if (po.status === 'received') {
    res.status(400).json({ error: 'Cet approvisionnement a déjà été réceptionné.' });
    return;
  }

  withTransaction(() => {
    const items = db
      .prepare('SELECT * FROM purchase_order_items WHERE purchase_order_id = ? AND tenant_id = ?')
      .all(po.id, tenantId) as Array<{ ingredient_id: string; ingredient_name: string; quantity: number; unit_cost: number }>;

    const now = new Date().toISOString();
    for (const it of items) {
      db.prepare(
        `UPDATE ingredients SET current_stock = ROUND(current_stock + ?, 3), unit_cost = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`
      ).run(it.quantity, it.unit_cost, now, it.ingredient_id, tenantId);

      db.prepare(
        `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
         VALUES (?, ?, ?, ?, 'in', ?, ?, ?, ?)`
      ).run(
        `sm-${crypto.randomUUID().slice(0, 8)}`,
        tenantId,
        it.ingredient_id,
        it.ingredient_name,
        it.quantity,
        `Réception ${po.po_number}`,
        req.auth!.name,
        now
      );
    }

    db.prepare(`UPDATE purchase_orders SET status = 'received', received_at = ? WHERE id = ? AND tenant_id = ?`).run(
      now,
      po.id,
      tenantId
    );

    logAudit({
      tenantId,
      userId: req.auth!.userId,
      userName: req.auth!.name,
      action: 'PO_RECEIVED',
      entityType: 'purchase_order',
      entityId: po.id,
      details: { poNumber: po.po_number, itemsCount: items.length },
    });
  });

  res.json({ ok: true, po_number: po.po_number });
});
