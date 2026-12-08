import crypto from 'node:crypto';
import { db } from './db.js';
import { hashPassword } from './auth.js';

function isoDaysAgo(daysAgo: number, hour = 12, min = 30): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, min, 0, 0);
  return d.toISOString();
}

function isoMinutesAgo(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

export function seedIfEmpty(): void {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM tenants').get() as { cnt: number };
  if (existing.cnt > 0) return;

  const now = new Date().toISOString();
  const cycleStart = new Date();
  cycleStart.setDate(1);
  const cycleEnd = new Date(cycleStart);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);

  const defaultPassHash = hashPassword('demo1234');

  // =========================================================
  // TENANT 1 : Le Bistrot Lumière (Enterprise - Paris)
  // =========================================================
  const t1 = 'tenant-bistrot';
  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    t1,
    'Le Bistrot Lumière',
    'bistrot-lumiere',
    'restaurant',
    '24 Rue des Martyrs, 75009 Paris',
    '01 42 85 19 40',
    'contact@bistrot-lumiere.fr',
    'EUR',
    10.0,
    'enterprise',
    'active',
    cycleStart.toISOString(),
    cycleEnd.toISOString(),
    isoDaysAgo(90)
  );

  // Factures d'abonnement SaaS
  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, status, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'subinv-1',
    t1,
    'enterprise',
    179,
    'paid',
    isoDaysAgo(30),
    now,
    'SAAS-2026-1041',
    isoDaysAgo(30)
  );

  // Employés (5 profils distincts)
  const t1Users = [
    { id: 'u1-owner', name: 'Claire Moreau', email: 'claire@bistrot-lumiere.fr', pin: '1111', role: 'OWNER', phone: '06 12 34 56 01', rate: 28 },
    { id: 'u1-admin', name: 'Thomas Laurent', email: 'thomas@bistrot-lumiere.fr', pin: '2222', role: 'ADMIN', phone: '06 12 34 56 02', rate: 22 },
    { id: 'u1-cashier', name: 'Sarah Benali', email: 'sarah@bistrot-lumiere.fr', pin: '3333', role: 'CASHIER', phone: '06 12 34 56 03', rate: 15.5 },
    { id: 'u1-waiter', name: 'Lucas Petit', email: 'lucas@bistrot-lumiere.fr', pin: '4444', role: 'WAITER', phone: '06 12 34 56 04', rate: 14.5 },
    { id: 'u1-kitchen', name: 'Chef Marc Dubois', email: 'marc@bistrot-lumiere.fr', pin: '5555', role: 'KITCHEN', phone: '06 12 34 56 05', rate: 20 },
  ];
  for (const u of t1Users) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(u.id, t1, u.name, u.email, defaultPassHash, u.pin, u.role, u.phone, u.rate, isoDaysAgo(60));
  }

  // Catégories
  const t1Cats = [
    { id: 'cat1-entrees', name: 'Entrées', color: '#10b981', icon: 'salad', sort: 1 },
    { id: 'cat1-plats', name: 'Plats Chauds', color: '#ea580c', icon: 'flame', sort: 2 },
    { id: 'cat1-desserts', name: 'Desserts', color: '#ec4899', icon: 'cake', sort: 3 },
    { id: 'cat1-boissons', name: 'Boissons & Bar', color: '#2563eb', icon: 'wine', sort: 4 },
    { id: 'cat1-menus', name: 'Formules Midi', color: '#7c3aed', icon: 'sparkles', sort: 5 },
  ];
  for (const c of t1Cats) {
    db.prepare(
      `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)`
    ).run(c.id, t1, c.name, c.color, c.icon, c.sort);
  }

  // Fournisseurs
  const t1Suppliers = [
    { id: 'sup1-rungis', name: 'Primeurs & Terroir Rungis', contact: 'Henri Martin', email: 'commandes@primeurs-rungis.fr', phone: '01 45 60 12 00', addr: 'MIN de Rungis, Bâtiment D4', cat: 'Fruits, Légumes & Crèmerie', days: 1 },
    { id: 'sup1-boucherie', name: 'Maison Charolais Viandes', contact: 'Sophie Girard', email: 'pro@charolais-viandes.fr', phone: '01 48 90 33 11', addr: '18 Av. Jean Jaurès, Pantin', cat: 'Viandes & Volailles', days: 2 },
    { id: 'sup1-boissons', name: 'Cave & Brasserie Parisienne', contact: 'Julien Roux', email: 'livraison@cave-paris.fr', phone: '01 53 20 88 90', addr: '42 Rue de Bercy, Paris', cat: 'Vins, Bières & Softs', days: 2 },
  ];
  for (const s of t1Suppliers) {
    db.prepare(
      `INSERT INTO suppliers (id, tenant_id, name, contact_name, email, phone, address, category, lead_time_days, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(s.id, t1, s.name, s.contact, s.email, s.phone, s.addr, s.cat, s.days, 'Livraison matinale avant 9h');
  }

  // Ingrédients (avec certains sous le seuil d'alerte pour démonstration immédiate)
  const t1Ingredients = [
    { id: 'ing1-entrecote', name: 'Entrecôte Charolaise', cat: 'Viandes', unit: 'kg', stock: 14.5, min: 6, cost: 18.5, sup: 'sup1-boucherie' },
    { id: 'ing1-saumon', name: 'Pavé de Saumon Frais', cat: 'Poissons', unit: 'kg', stock: 2.2, min: 5, cost: 16.0, sup: 'sup1-rungis' }, // Alerte stock bas !
    { id: 'ing1-burrata', name: 'Burrata des Pouilles 125g', cat: 'Produits laitiers', unit: 'unité', stock: 4, min: 10, cost: 2.4, sup: 'sup1-rungis' }, // Alerte stock bas !
    { id: 'ing1-tomate', name: 'Tomates Cœur de Bœuf', cat: 'Légumes', unit: 'kg', stock: 12, min: 4, cost: 3.2, sup: 'sup1-rungis' },
    { id: 'ing1-pdt', name: 'Pommes de terre Grenaille', cat: 'Légumes', unit: 'kg', stock: 28, min: 10, cost: 1.4, sup: 'sup1-rungis' },
    { id: 'ing1-creme', name: 'Crème liquide 35%', cat: 'Produits laitiers', unit: 'L', stock: 0, min: 4, cost: 3.8, sup: 'sup1-rungis' }, // Rupture !
    { id: 'ing1-chocolat', name: 'Chocolat Noir Valrhona 70%', cat: 'Épicerie', unit: 'kg', stock: 6.5, min: 2, cost: 14.0, sup: 'sup1-rungis' },
    { id: 'ing1-vin', name: 'Côtes du Rhône AOC (75cl)', cat: 'Boissons', unit: 'unité', stock: 34, min: 12, cost: 5.5, sup: 'sup1-boissons' },
    { id: 'ing1-biere', name: 'Bière Blonde Artisanale (Fût 30L)', cat: 'Boissons', unit: 'L', stock: 55, min: 20, cost: 3.1, sup: 'sup1-boissons' },
    { id: 'ing1-emballage', name: 'Boîtes Kraft Livraison', cat: 'Emballages', unit: 'unité', stock: 140, min: 50, cost: 0.35, sup: 'sup1-rungis' },
  ];
  for (const ing of t1Ingredients) {
    db.prepare(
      `INSERT INTO ingredients (id, tenant_id, name, category, unit, current_stock, min_stock, unit_cost, supplier_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(ing.id, t1, ing.name, ing.cat, ing.unit, ing.stock, ing.min, ing.cost, ing.sup, now);
  }

  // Produits du menu
  const t1Products = [
    { id: 'p1-burrata', cat: 'cat1-entrees', name: 'Burrata & Tomates Anciennes', desc: 'Basilic frais, huile d’olive vierge, pignons torréfiés', price: 13.5, cost: 3.6, tax: 10, prep: 6, station: 'froid', allergens: 'Lait, Fruits à coque' },
    { id: 'p1-veloute', cat: 'cat1-entrees', name: 'Velouté de Saison & Croûtons', desc: 'Crème légère aux herbes et huile de truffe', price: 10.5, cost: 2.2, tax: 10, prep: 5, station: 'cuisine', allergens: 'Gluten, Lait' },
    { id: 'p1-tartare-ent', cat: 'cat1-entrees', name: 'Gravlax de Saumon Maison', desc: 'Aneth, baies roses, blinis tièdes', price: 14.5, cost: 4.5, tax: 10, prep: 7, station: 'froid', allergens: 'Poisson, Gluten' },
    { id: 'p1-entrecote', cat: 'cat1-plats', name: 'Entrecôte Grillée 300g', desc: 'Sauce poivre vert, frites maison ou grenailles', price: 27.0, cost: 8.2, tax: 10, prep: 16, station: 'cuisine', allergens: 'Lait' },
    { id: 'p1-saumon', cat: 'cat1-plats', name: 'Pavé de Saumon Rôti', desc: 'Purée maison, beurre blanc citronné, légumes croquants', price: 23.5, cost: 6.4, tax: 10, prep: 14, station: 'cuisine', allergens: 'Poisson, Lait' },
    { id: 'p1-burger', cat: 'cat1-plats', name: 'Bistrot Smash Burger', desc: 'Bœuf charolais, comté affiné, oignons confits, frites', price: 18.5, cost: 4.9, tax: 10, prep: 12, station: 'cuisine', allergens: 'Gluten, Lait, Œuf' },
    { id: 'p1-risotto', cat: 'cat1-plats', name: 'Risotto aux Champignons', desc: 'Parmesan 24 mois, champignons des bois, persillade', price: 19.5, cost: 4.1, tax: 10, prep: 15, station: 'cuisine', allergens: 'Lait' },
    { id: 'p1-fondant', cat: 'cat1-desserts', name: 'Fondant au Chocolat Valrhona', desc: 'Cœur coulant et boule glace vanille Bourbon', price: 9.5, cost: 2.1, tax: 10, prep: 8, station: 'cuisine', allergens: 'Gluten, Lait, Œuf' },
    { id: 'p1-tiramisu', cat: 'cat1-desserts', name: 'Tiramisu Classique', desc: 'Mascarpone onctueux, café arabica, cacao amer', price: 8.5, cost: 1.8, tax: 10, prep: 4, station: 'froid', allergens: 'Gluten, Lait, Œuf' },
    { id: 'p1-cafe-gourm', cat: 'cat1-desserts', name: 'Café Gourmand', desc: 'Expresso accompagné de 3 mignardises du chef', price: 10.0, cost: 2.0, tax: 10, prep: 5, station: 'bar', allergens: 'Gluten, Lait' },
    { id: 'p1-vin-verre', cat: 'cat1-boissons', name: 'Verre Côtes du Rhône AOC', desc: '15cl — Rouge fruité et équilibré', price: 7.5, cost: 1.6, tax: 20, prep: 2, station: 'bar', allergens: 'Sulfites' },
    { id: 'p1-vin-bout', cat: 'cat1-boissons', name: 'Bouteille Côtes du Rhône AOC', desc: '75cl — Domaine des Vignes', price: 32.0, cost: 5.5, tax: 20, prep: 2, station: 'bar', allergens: 'Sulfites' },
    { id: 'p1-pinte', cat: 'cat1-boissons', name: 'Pinte Bière Artisanale (50cl)', desc: 'Pression blonde fraîche', price: 8.0, cost: 1.6, tax: 20, prep: 2, station: 'bar', allergens: 'Gluten' },
    { id: 'p1-spritz', cat: 'cat1-boissons', name: 'Spritz Veneziano', desc: 'Prosecco, Aperol, eau pétillante, orange', price: 11.0, cost: 2.3, tax: 20, prep: 3, station: 'bar', allergens: 'Sulfites' },
    { id: 'p1-eau', cat: 'cat1-boissons', name: 'Eau Minérale Plate/Pétillante 1L', desc: 'Bouteille en verre consignée', price: 5.5, cost: 0.7, tax: 5.5, prep: 1, station: 'bar', allergens: '' },
    { id: 'p1-formule', cat: 'cat1-menus', name: 'Formule Déjeuner (Entrée + Plat)', desc: 'Valable du lundi au vendredi midi', price: 24.0, cost: 6.5, tax: 10, prep: 15, station: 'cuisine', allergens: 'Variable' },
  ];
  for (const p of t1Products) {
    db.prepare(
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(p.id, t1, p.cat, p.name, p.desc, p.price, p.cost, p.tax, p.prep, p.station, p.allergens, isoDaysAgo(40));
  }

  // Liens recette -> ingrédients pour déduction auto des stocks
  const recipeLinks = [
    ['pi-1', t1, 'p1-entrecote', 'ing1-entrecote', 0.3],
    ['pi-2', t1, 'p1-entrecote', 'ing1-pdt', 0.25],
    ['pi-3', t1, 'p1-saumon', 'ing1-saumon', 0.2],
    ['pi-4', t1, 'p1-burrata', 'ing1-burrata', 1],
    ['pi-5', t1, 'p1-burrata', 'ing1-tomate', 0.25],
    ['pi-6', t1, 'p1-fondant', 'ing1-chocolat', 0.08],
    ['pi-7', t1, 'p1-vin-bout', 'ing1-vin', 1],
    ['pi-8', t1, 'p1-pinte', 'ing1-biere', 0.5],
  ];
  for (const [id, tid, pid, iid, qty] of recipeLinks) {
    db.prepare(
      `INSERT INTO product_ingredients (id, tenant_id, product_id, ingredient_id, quantity_used) VALUES (?, ?, ?, ?, ?)`
    ).run(id, tid, pid, iid, qty);
  }

  // Tables
  const t1Tables = [
    { id: 'tab1-1', name: 'Table 1', zone: 'Salle principale', cap: 2, status: 'occupied', orderId: 'ord1-live-1' },
    { id: 'tab1-2', name: 'Table 2', zone: 'Salle principale', cap: 4, status: 'occupied', orderId: 'ord1-live-2' },
    { id: 'tab1-3', name: 'Table 3', zone: 'Salle principale', cap: 4, status: 'free', orderId: null },
    { id: 'tab1-4', name: 'Table 4', zone: 'Salle principale', cap: 6, status: 'reserved', orderId: null },
    { id: 'tab1-5', name: 'Table 5', zone: 'Salle principale', cap: 4, status: 'cleaning', orderId: null },
    { id: 'tab1-6', name: 'Terrasse 1', zone: 'Terrasse', cap: 2, status: 'occupied', orderId: 'ord1-live-3' },
    { id: 'tab1-7', name: 'Terrasse 2', zone: 'Terrasse', cap: 4, status: 'free', orderId: null },
    { id: 'tab1-8', name: 'Terrasse 3', zone: 'Terrasse', cap: 6, status: 'reserved', orderId: null },
    { id: 'tab1-9', name: 'Bar 1', zone: 'Bar', cap: 2, status: 'free', orderId: null },
    { id: 'tab1-10', name: 'Salon VIP', zone: 'VIP', cap: 8, status: 'free', orderId: null },
  ];
  for (const tb of t1Tables) {
    db.prepare(
      `INSERT INTO tables (id, tenant_id, name, zone, capacity, status, current_order_id) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(tb.id, t1, tb.name, tb.zone, tb.cap, tb.status, tb.orderId);
  }

  // Réservations
  const todayStr = new Date().toISOString().slice(0, 10);
  const t1Res = [
    { id: 'res1-1', tableId: 'tab1-4', name: 'Mme Lefèvre', phone: '06 45 78 12 30', size: 5, at: `${todayStr}T19:30:00`, status: 'confirmed', notes: 'Anniversaire - prévoir bougie' },
    { id: 'res1-2', tableId: 'tab1-8', name: 'M. Garnier', phone: '06 88 22 41 09', size: 6, at: `${todayStr}T20:15:00`, status: 'confirmed', notes: 'Demande table en terrasse' },
    { id: 'res1-3', tableId: 'tab1-1', name: 'Entreprise NovaTech', phone: '01 40 20 30 40', size: 2, at: `${todayStr}T12:30:00`, status: 'seated', notes: 'Déjeuner d’affaires' },
    { id: 'res1-4', tableId: 'tab1-10', name: 'Famille Bernard', phone: '06 11 99 88 77', size: 8, at: isoDaysAgo(-1, 20, 0), status: 'confirmed', notes: 'Menu groupe validé' },
  ];
  for (const r of t1Res) {
    db.prepare(
      `INSERT INTO reservations (id, tenant_id, table_id, customer_name, customer_phone, party_size, reserved_at, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(r.id, t1, r.tableId, r.name, r.phone, r.size, r.at, r.status, r.notes, now);
  }

  // Bons d'approvisionnement (Fournisseurs)
  db.prepare(
    `INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, supplier_name, status, total_amount, expected_date, received_at, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('po1-1', t1, 'APPRO-2026-014', 'sup1-rungis', 'Primeurs & Terroir Rungis', 'ordered', 178.4, todayStr, null, 'Réassort urgent saumon, burrata et crème', isoDaysAgo(1));
  db.prepare(
    `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('poi1-1', t1, 'po1-1', 'ing1-saumon', 'Pavé de Saumon Frais', 8, 'kg', 16.0, 128.0);
  db.prepare(
    `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('poi1-2', t1, 'po1-1', 'ing1-burrata', 'Burrata des Pouilles 125g', 12, 'unité', 2.4, 28.8);
  db.prepare(
    `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('poi1-3', t1, 'po1-1', 'ing1-creme', 'Crème liquide 35%', 6, 'L', 3.6, 21.6);

  db.prepare(
    `INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, supplier_name, status, total_amount, expected_date, received_at, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('po1-2', t1, 'APPRO-2026-013', 'sup1-boucherie', 'Maison Charolais Viandes', 'received', 370.0, isoDaysAgo(3).slice(0, 10), isoDaysAgo(3), 'Livraison conforme', isoDaysAgo(4));
  db.prepare(
    `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('poi1-4', t1, 'po1-2', 'ing1-entrecote', 'Entrecôte Charolaise', 20, 'kg', 18.5, 370.0);

  // Commandes actives en cours de service (pour POS, Tables & KDS Cuisine !)
  const liveOrders = [
    {
      id: 'ord1-live-1',
      num: 'CMD-0142',
      type: 'dine_in',
      tableId: 'tab1-1',
      tableName: 'Table 1',
      custName: 'NovaTech',
      custPhone: '',
      addr: '',
      fee: 0,
      status: 'preparing',
      createdAt: isoMinutesAgo(11),
      items: [
        { prodId: 'p1-entrecote', name: 'Entrecôte Grillée 300g', station: 'cuisine', qty: 1, price: 27.0, cost: 8.2, tax: 10, notes: 'Cuisson saignante', kstatus: 'preparing' },
        { prodId: 'p1-saumon', name: 'Pavé de Saumon Rôti', station: 'cuisine', qty: 1, price: 23.5, cost: 6.4, tax: 10, notes: 'Sauce à part', kstatus: 'preparing' },
        { prodId: 'p1-vin-verre', name: 'Verre Côtes du Rhône AOC', station: 'bar', qty: 2, price: 7.5, cost: 1.6, tax: 20, notes: '', kstatus: 'served' },
      ],
    },
    {
      id: 'ord1-live-2',
      num: 'CMD-0143',
      type: 'dine_in',
      tableId: 'tab1-2',
      tableName: 'Table 2',
      custName: '',
      custPhone: '',
      addr: '',
      fee: 0,
      status: 'sent_to_kitchen',
      createdAt: isoMinutesAgo(4),
      items: [
        { prodId: 'p1-burrata', name: 'Burrata & Tomates Anciennes', station: 'froid', qty: 2, price: 13.5, cost: 3.6, tax: 10, notes: 'Sans pignons', kstatus: 'pending' },
        { prodId: 'p1-burger', name: 'Bistrot Smash Burger', station: 'cuisine', qty: 2, price: 18.5, cost: 4.9, tax: 10, notes: 'Bien cuit x1', kstatus: 'pending' },
        { prodId: 'p1-pinte', name: 'Pinte Bière Artisanale (50cl)', station: 'bar', qty: 2, price: 8.0, cost: 1.6, tax: 20, notes: '', kstatus: 'ready' },
      ],
    },
    {
      id: 'ord1-live-3',
      num: 'CMD-0144',
      type: 'dine_in',
      tableId: 'tab1-6',
      tableName: 'Terrasse 1',
      custName: '',
      custPhone: '',
      addr: '',
      fee: 0,
      status: 'ready',
      createdAt: isoMinutesAgo(16),
      items: [
        { prodId: 'p1-fondant', name: 'Fondant au Chocolat Valrhona', station: 'cuisine', qty: 2, price: 9.5, cost: 2.1, tax: 10, notes: '', kstatus: 'ready' },
        { prodId: 'p1-cafe-gourm', name: 'Café Gourmand', station: 'bar', qty: 1, price: 10.0, cost: 2.0, tax: 10, notes: 'Décaféiné', kstatus: 'ready' },
      ],
    },
    {
      id: 'ord1-live-4',
      num: 'CMD-0145',
      type: 'delivery',
      tableId: null,
      tableName: 'Livraison',
      custName: 'Camille Laurent',
      custPhone: '06 72 40 19 88',
      addr: '15 Rue Notre-Dame-de-Lorette, Paris 9e (Code 45A2)',
      fee: 3.5,
      status: 'sent_to_kitchen',
      createdAt: isoMinutesAgo(6),
      items: [
        { prodId: 'p1-burger', name: 'Bistrot Smash Burger', station: 'cuisine', qty: 2, price: 18.5, cost: 4.9, tax: 10, notes: 'Sachet sauces à part', kstatus: 'pending' },
        { prodId: 'p1-tiramisu', name: 'Tiramisu Classique', station: 'froid', qty: 2, price: 8.5, cost: 1.8, tax: 10, notes: '', kstatus: 'pending' },
      ],
    },
    {
      id: 'ord1-live-5',
      num: 'CMD-0146',
      type: 'takeaway',
      tableId: null,
      tableName: 'À emporter',
      custName: 'Nicolas Martin',
      custPhone: '06 33 12 87 65',
      addr: '',
      fee: 0,
      status: 'ready',
      createdAt: isoMinutesAgo(14),
      items: [
        { prodId: 'p1-formule', name: 'Formule Déjeuner (Entrée + Plat)', station: 'cuisine', qty: 1, price: 24.0, cost: 6.5, tax: 10, notes: 'Retrait 13h15', kstatus: 'ready' },
        { prodId: 'p1-eau', name: 'Eau Minérale Plate/Pétillante 1L', station: 'bar', qty: 1, price: 5.5, cost: 0.7, tax: 5.5, notes: 'Pétillante', kstatus: 'ready' },
      ],
    },
  ];

  for (const o of liveOrders) {
    let subtotal = 0;
    let taxAmt = 0;
    let totalCost = 0;
    for (const it of o.items) {
      const lineTtc = it.price * it.qty;
      const lineHt = lineTtc / (1 + it.tax / 100);
      subtotal += lineHt;
      taxAmt += lineTtc - lineHt;
      totalCost += it.cost * it.qty;
    }
    const total = Number((subtotal + taxAmt + o.fee).toFixed(2));
    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, customer_phone, delivery_address, delivery_fee, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, notes, waiter_id, waiter_name, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?, 0, 0, ?, ?, '', 'u1-waiter', 'Lucas Petit', ?, ?)`
    ).run(
      o.id,
      t1,
      o.num,
      o.type,
      o.tableId,
      o.tableName,
      o.custName,
      o.custPhone,
      o.addr,
      o.fee,
      o.status,
      Number(subtotal.toFixed(2)),
      Number(taxAmt.toFixed(2)),
      total,
      Number(totalCost.toFixed(2)),
      o.createdAt,
      o.createdAt
    );

    for (let idx = 0; idx < o.items.length; idx++) {
      const it = o.items[idx];
      db.prepare(
        `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `${o.id}-it-${idx}`,
        t1,
        o.id,
        it.prodId,
        it.name,
        it.station,
        it.qty,
        it.price,
        it.cost,
        it.tax,
        it.notes,
        it.kstatus,
        o.createdAt
      );
    }
  }

  // Commandes historiques payées sur 30 jours (pour stats quotidiennes, hebdomadaires, mensuelles & bénéfices)
  const methods = ['card', 'card', 'cash', 'meal_voucher', 'card'];
  const types = ['dine_in', 'dine_in', 'dine_in', 'takeaway', 'delivery'];
  let invCounter = 1;
  for (let day = 0; day <= 29; day++) {
    const ordersPerDay = day === 0 ? 5 : day < 7 ? 4 : 3;
    for (let j = 0; j < ordersPerDay; j++) {
      const ordId = `ord1-hist-${day}-${j}`;
      const num = `CMD-${String(100 + day * 5 + j).padStart(4, '0')}`;
      const oType = types[(day + j) % types.length];
      const hour = 12 + ((j * 2) % 10);
      const createdAt = isoDaysAgo(day, hour, (j * 13) % 55);
      const pA = t1Products[(day + j) % t1Products.length];
      const pB = t1Products[(day + j + 3) % t1Products.length];
      const pC = t1Products[(day + j + 10) % t1Products.length];
      const items = [
        { prod: pA, qty: 1 + ((day + j) % 2) },
        { prod: pB, qty: 1 },
        { prod: pC, qty: 1 + (j % 2) },
      ];
      let sub = 0;
      let tax = 0;
      let cost = 0;
      for (const it of items) {
        const ttc = it.prod.price * it.qty;
        const ht = ttc / (1 + it.prod.tax / 100);
        sub += ht;
        tax += ttc - ht;
        cost += it.prod.cost * it.qty;
      }
      const fee = oType === 'delivery' ? 3.5 : 0;
      const tip = j % 3 === 0 ? 3.0 : 0;
      const total = Number((sub + tax + fee).toFixed(2));
      db.prepare(
        `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at, ready_at, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', 'paid', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        ordId,
        t1,
        num,
        oType,
        oType === 'dine_in' ? `tab1-${((j % 6) + 1)}` : null,
        oType === 'dine_in' ? `Table ${(j % 6) + 1}` : oType === 'takeaway' ? 'À emporter' : 'Livraison',
        oType === 'dine_in' ? 'Client salle' : `Client #${day}${j}`,
        Number(sub.toFixed(2)),
        Number(tax.toFixed(2)),
        tip,
        total,
        Number(cost.toFixed(2)),
        'u1-waiter',
        'Lucas Petit',
        createdAt,
        createdAt,
        createdAt,
        createdAt
      );

      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        db.prepare(
          `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'served', ?)`
        ).run(
          `${ordId}-it-${k}`,
          t1,
          ordId,
          it.prod.id,
          it.prod.name,
          it.prod.station,
          it.qty,
          it.prod.price,
          it.prod.cost,
          it.prod.tax,
          createdAt
        );
      }

      const method = methods[(day + j) % methods.length];
      db.prepare(
        `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, tip_amount, cash_received, change_given, cashier_id, cashier_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'u1-cashier', 'Sarah Benali', ?)`
      ).run(
        `pay1-${day}-${j}`,
        t1,
        ordId,
        `FAC-2026-${String(invCounter++).padStart(4, '0')}`,
        method,
        total,
        tip,
        method === 'cash' ? total : 0,
        createdAt
      );
    }
  }

  // Mouvements de stock initiaux
  db.prepare(
    `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
     VALUES (?, ?, ?, ?, 'in', 20, 'Réception APPRO-2026-013', 'Thomas Laurent', ?)`
  ).run('sm1-1', t1, 'ing1-entrecote', 'Entrecôte Charolaise', isoDaysAgo(3));
  db.prepare(
    `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
     VALUES (?, ?, ?, ?, 'waste', 1.5, 'Perte fin de service', 'Chef Marc Dubois', ?)`
  ).run('sm1-2', t1, 'ing1-saumon', 'Pavé de Saumon Frais', isoDaysAgo(1));

  // =========================================================
  // TENANT 2 : Burger Flash (Fast-Food - Lyon, Forfait Starter)
  // =========================================================
  const t2 = 'tenant-burger';
  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    t2,
    'Burger Flash Lyon',
    'burger-flash',
    'fast_food',
    '112 Cours Lafayette, 69003 Lyon',
    '04 78 62 11 22',
    'hello@burgerflash.fr',
    'EUR',
    10.0,
    'starter',
    'active',
    cycleStart.toISOString(),
    cycleEnd.toISOString(),
    isoDaysAgo(45)
  );

  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, status, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('subinv-2', t2, 'starter', 39, 'paid', isoDaysAgo(15), now, 'SAAS-2026-1098', isoDaysAgo(15));

  const t2Users = [
    { id: 'u2-owner', name: 'Karim Zidi', email: 'karim@burgerflash.fr', pin: '1111', role: 'OWNER', phone: '06 55 44 33 01', rate: 25 },
    { id: 'u2-cashier', name: 'Inès Mercier', email: 'ines@burgerflash.fr', pin: '3333', role: 'CASHIER', phone: '06 55 44 33 02', rate: 14 },
    { id: 'u2-kitchen', name: 'Hugo Vidal', email: 'hugo@burgerflash.fr', pin: '5555', role: 'KITCHEN', phone: '06 55 44 33 03', rate: 15 },
  ];
  for (const u of t2Users) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(u.id, t2, u.name, u.email, defaultPassHash, u.pin, u.role, u.phone, u.rate, isoDaysAgo(40));
  }

  const t2Cats = [
    { id: 'cat2-burgers', name: 'Burgers', color: '#dc2626', icon: 'flame', sort: 1 },
    { id: 'cat2-sides', name: 'Frites & Sides', color: '#d97706', icon: 'utensils', sort: 2 },
    { id: 'cat2-drinks', name: 'Boissons', color: '#0284c7', icon: 'cup', sort: 3 },
  ];
  for (const c of t2Cats) {
    db.prepare(
      `INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)`
    ).run(c.id, t2, c.name, c.color, c.icon, c.sort);
  }

  const t2Prods = [
    { id: 'p2-double', cat: 'cat2-burgers', name: 'Double Smash Cheese', desc: 'Double steak smashé, cheddar affiné, sauce secrète', price: 11.9, cost: 3.1, tax: 10, prep: 6, station: 'cuisine' },
    { id: 'p2-crispy', cat: 'cat2-burgers', name: 'Crispy Chicken Burger', desc: 'Poulet pané croustillant, coleslaw, pickles', price: 10.9, cost: 2.8, tax: 10, prep: 7, station: 'cuisine' },
    { id: 'p2-frites', cat: 'cat2-sides', name: 'Frites Cheddar & Bacon', desc: 'Portion généreuse', price: 5.5, cost: 1.1, tax: 10, prep: 4, station: 'cuisine' },
    { id: 'p2-cola', cat: 'cat2-drinks', name: 'Soda Cola 33cl', desc: 'Canette bien fraîche', price: 3.2, cost: 0.6, tax: 5.5, prep: 1, station: 'comptoir' },
  ];
  for (const p of t2Prods) {
    db.prepare(
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Gluten, Lait', ?)`
    ).run(p.id, t2, p.cat, p.name, p.desc, p.price, p.cost, p.tax, p.prep, p.station, isoDaysAgo(40));
  }

  const t2Tables = [
    { id: 'tab2-1', name: 'Borne C1', zone: 'Comptoir', cap: 2, status: 'occupied', orderId: 'ord2-live-1' },
    { id: 'tab2-2', name: 'Table B1', zone: 'Salle', cap: 4, status: 'free', orderId: null },
    { id: 'tab2-3', name: 'Table B2', zone: 'Salle', cap: 4, status: 'free', orderId: null },
  ];
  for (const tb of t2Tables) {
    db.prepare(
      `INSERT INTO tables (id, tenant_id, name, zone, capacity, status, current_order_id) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(tb.id, t2, tb.name, tb.zone, tb.cap, tb.status, tb.orderId);
  }

  db.prepare(
    `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at)
     VALUES ('ord2-live-1', ?, 'BF-0021', 'dine_in', 'tab2-1', 'Borne C1', 'Client Comptoir', 'sent_to_kitchen', 'unpaid', 15.82, 1.58, 0, 0, 17.4, 4.2, 'u2-cashier', 'Inès Mercier', ?, ?)`
  ).run(t2, isoMinutesAgo(3), isoMinutesAgo(3));
  db.prepare(
    `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
     VALUES ('ord2-it-1', ?, 'ord2-live-1', 'p2-double', 'Double Smash Cheese', 'cuisine', 1, 11.9, 3.1, 10, 'Sans cornichons', 'pending', ?)`
  ).run(t2, isoMinutesAgo(3));
  db.prepare(
    `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
     VALUES ('ord2-it-2', ?, 'ord2-live-1', 'p2-frites', 'Frites Cheddar & Bacon', 'cuisine', 1, 5.5, 1.1, 10, '', 'pending', ?)`
  ).run(t2, isoMinutesAgo(3));

  // Un paiement historique pour Burger Flash
  db.prepare(
    `INSERT INTO orders (id, tenant_id, order_number, type, table_name, customer_name, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at, ready_at, paid_at)
     VALUES ('ord2-hist-1', ?, 'BF-0020', 'takeaway', 'À emporter', 'Léa', 'paid', 'paid', 12.82, 1.28, 0, 0, 14.1, 3.4, 'u2-cashier', 'Inès Mercier', ?, ?, ?, ?)`
  ).run(t2, isoDaysAgo(0, 11, 45), isoDaysAgo(0, 11, 45), isoDaysAgo(0, 11, 50), isoDaysAgo(0, 11, 52));
  db.prepare(
    `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, tip_amount, cash_received, change_given, cashier_id, cashier_name, created_at)
     VALUES ('pay2-1', ?, 'ord2-hist-1', 'FAC-BF-0001', 'card', 14.1, 0, 0, 0, 'u2-cashier', 'Inès Mercier', ?)`
  ).run(t2, isoDaysAgo(0, 11, 52));

  console.log(`[Seed] Base initialisée avec 2 tenants (${crypto.randomUUID().slice(0, 6)})`);
}
