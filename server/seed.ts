import crypto from 'node:crypto';
import { db } from './db.js';
import { hashPassword, hashPin } from './auth.js';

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
  const existing = db.prepare(`SELECT COUNT(*) as cnt FROM tenants WHERE type != 'platform'`).get() as { cnt: number };
  if (existing.cnt > 0) {
    // Assurer la présence du Super Admin plateforme même sur une DB existante
    ensurePlatformAdmin();
    return;
  }

  const now = new Date().toISOString();
  const cycleStart = new Date();
  cycleStart.setDate(1);
  const cycleEnd = new Date(cycleStart);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);

  const defaultPassHash = hashPassword('demo1234');
  ensurePlatformAdmin();

  // =========================================================
  // TENANT 1 : Le Bistrot Lumière (Enterprise - Paris)
  // =========================================================
  const t1 = 'tenant-bistrot';
  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, country, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, latitude, longitude, created_at)
     VALUES (?, ?, ?, ?, 'FR', ?, ?, ?, 'EUR', 10.0, 'enterprise', 'active', ?, ?, 48.8789, 2.3396, ?)`
  ).run(
    t1,
    'Le Bistrot Lumière',
    'bistrot-lumiere',
    'restaurant',
    '24 Rue des Martyrs, 75009 Paris',
    '01 42 85 19 40',
    'contact@bistrot-lumiere.fr',
    cycleStart.toISOString(),
    cycleEnd.toISOString(),
    isoDaysAgo(90)
  );

  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, 'EUR', ?, 'manual', ?, ?, ?, ?)`
  ).run('subinv-1', t1, 'enterprise', 179, 'paid', isoDaysAgo(30), now, 'SAAS-2026-1041', isoDaysAgo(30));

  // Employés (5 rôles initiaux + 2 livreurs DELIVERY_DRIVER)
  const t1Users = [
    { id: 'u1-owner', name: 'Claire Moreau', email: 'claire@bistrot-lumiere.fr', pin: '1111', role: 'OWNER', phone: '06 12 34 56 01', rate: 28 },
    { id: 'u1-admin', name: 'Thomas Laurent', email: 'thomas@bistrot-lumiere.fr', pin: '2222', role: 'ADMIN', phone: '06 12 34 56 02', rate: 22 },
    { id: 'u1-cashier', name: 'Sarah Benali', email: 'sarah@bistrot-lumiere.fr', pin: '3333', role: 'CASHIER', phone: '06 12 34 56 03', rate: 15.5 },
    { id: 'u1-waiter', name: 'Lucas Petit', email: 'lucas@bistrot-lumiere.fr', pin: '4444', role: 'WAITER', phone: '06 12 34 56 04', rate: 14.5 },
    { id: 'u1-kitchen', name: 'Chef Marc Dubois', email: 'marc@bistrot-lumiere.fr', pin: '5555', role: 'KITCHEN', phone: '06 12 34 56 05', rate: 20 },
    { id: 'u1-driver1', name: 'Moussa Diallo', email: 'moussa@bistrot-lumiere.fr', pin: '6666', role: 'DELIVERY_DRIVER', phone: '06 44 55 66 01', rate: 14 },
    { id: 'u1-driver2', name: 'Amélie Garnier', email: 'amelie@bistrot-lumiere.fr', pin: '7777', role: 'DELIVERY_DRIVER', phone: '06 44 55 66 02', rate: 14 },
  ];
  for (const u of t1Users) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, ?, ?, ?, 1, ?)`
    ).run(u.id, t1, u.name, u.email, defaultPassHash, hashPin(u.pin), u.role, u.phone, u.rate, isoDaysAgo(60));
  }

  // Livreurs & zones de livraison
  db.prepare(
    `INSERT INTO delivery_drivers (id, tenant_id, user_id, name, phone, email, vehicle_type, plate_number, available, active, current_lat, current_lng, last_location_at, created_at)
     VALUES ('drv1-1', ?, 'u1-driver1', 'Moussa Diallo', '06 44 55 66 01', 'moussa@bistrot-lumiere.fr', 'moto', 'AB-452-CD', 1, 1, 48.8778, 2.3371, ?, ?)`
  ).run(t1, now, isoDaysAgo(30));
  db.prepare(
    `INSERT INTO delivery_drivers (id, tenant_id, user_id, name, phone, email, vehicle_type, plate_number, available, active, current_lat, current_lng, last_location_at, created_at)
     VALUES ('drv1-2', ?, 'u1-driver2', 'Amélie Garnier', '06 44 55 66 02', 'amelie@bistrot-lumiere.fr', 'velo', '', 1, 1, 48.8802, 2.3415, ?, ?)`
  ).run(t1, now, isoDaysAgo(20));

  db.prepare(
    `INSERT INTO delivery_zones (id, tenant_id, name, base_fee, per_km_fee, max_distance_km, min_order_amount, active)
     VALUES ('dz1-1', ?, 'Paris Centre (0–3 km)', 2.5, 0.8, 3, 15, 1)`
  ).run(t1);
  db.prepare(
    `INSERT INTO delivery_zones (id, tenant_id, name, base_fee, per_km_fee, max_distance_km, min_order_amount, active)
     VALUES ('dz1-2', ?, 'Paris Élargi (3–8 km)', 4.0, 1.0, 8, 25, 1)`
  ).run(t1);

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

  // Ingrédients
  const t1Ingredients = [
    { id: 'ing1-entrecote', name: 'Entrecôte Charolaise', cat: 'Viandes', unit: 'kg', stock: 14.5, min: 6, cost: 18.5, sup: 'sup1-boucherie' },
    { id: 'ing1-saumon', name: 'Pavé de Saumon Frais', cat: 'Poissons', unit: 'kg', stock: 2.2, min: 5, cost: 16.0, sup: 'sup1-rungis' },
    { id: 'ing1-burrata', name: 'Burrata des Pouilles 125g', cat: 'Produits laitiers', unit: 'unité', stock: 4, min: 10, cost: 2.4, sup: 'sup1-rungis' },
    { id: 'ing1-tomate', name: 'Tomates Cœur de Bœuf', cat: 'Légumes', unit: 'kg', stock: 12, min: 4, cost: 3.2, sup: 'sup1-rungis' },
    { id: 'ing1-pdt', name: 'Pommes de terre Grenaille', cat: 'Légumes', unit: 'kg', stock: 28, min: 10, cost: 1.4, sup: 'sup1-rungis' },
    { id: 'ing1-creme', name: 'Crème liquide 35%', cat: 'Produits laitiers', unit: 'L', stock: 0, min: 4, cost: 3.8, sup: 'sup1-rungis' },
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

  // Produits
  const t1Products = [
    { id: 'p1-burrata', cat: 'cat1-entrees', name: 'Burrata & Tomates Anciennes', desc: 'Basilic frais, huile d’olive vierge, pignons torréfiés', price: 13.5, cost: 3.6, tax: 10, prep: 6, station: 'froid', allergens: 'Lait, Fruits à coque' },
    { id: 'p1-veloute', cat: 'cat1-entrees', name: 'Velouté de Saison & Croûtons', desc: 'Crème légère aux herbes et huile de truffe', price: 10.5, cost: 2.2, tax: 10, prep: 5, station: 'cuisine', allergens: 'Gluten, Lait' },
    { id: 'p1-tartare-ent', cat: 'cat1-entrees', name: 'Gravlax de Saumon Maison', desc: 'Aneth, baies roses, blinis tièdes', price: 14.5, cost: 4.5, tax: 10, prep: 7, station: 'froid', allergens: 'Poisson, Gluten' },
    {
      id: 'p1-entrecote',
      cat: 'cat1-plats',
      name: 'Entrecôte Grillée 300g',
      desc: 'Sauce poivre vert, frites maison ou grenailles',
      price: 27.0,
      cost: 8.2,
      tax: 10,
      prep: 16,
      station: 'cuisine',
      allergens: 'Lait',
      variants: JSON.stringify([
        { name: '300g Standard', price_delta: 0 },
        { name: '450g XL', price_delta: 8 },
      ]),
      addons: JSON.stringify([
        { name: 'Sauce Béarnaise', price_delta: 2.5 },
        { name: 'Double Frites', price_delta: 3.5 },
      ]),
    },
    { id: 'p1-saumon', cat: 'cat1-plats', name: 'Pavé de Saumon Rôti', desc: 'Purée maison, beurre blanc citronné, légumes croquants', price: 23.5, cost: 6.4, tax: 10, prep: 14, station: 'cuisine', allergens: 'Poisson, Lait' },
    {
      id: 'p1-burger',
      cat: 'cat1-plats',
      name: 'Bistrot Smash Burger',
      desc: 'Bœuf charolais, comté affiné, oignons confits, frites',
      price: 18.5,
      cost: 4.9,
      tax: 10,
      prep: 12,
      station: 'cuisine',
      allergens: 'Gluten, Lait, Œuf',
      variants: JSON.stringify([
        { name: 'Simple Steak', price_delta: 0 },
        { name: 'Double Steak', price_delta: 4.5 },
      ]),
      addons: JSON.stringify([
        { name: 'Bacon fumé', price_delta: 2.0 },
        { name: 'Cheddar affiné', price_delta: 1.5 },
      ]),
    },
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
      `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, variants_json, addons_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      p.id,
      t1,
      p.cat,
      p.name,
      p.desc,
      p.price,
      p.cost,
      p.tax,
      p.prep,
      p.station,
      p.allergens,
      (p as { variants?: string }).variants ?? '[]',
      (p as { addons?: string }).addons ?? '[]',
      isoDaysAgo(40)
    );
  }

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

  db.prepare(
    `INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, supplier_name, status, total_amount, currency, expected_date, received_at, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?)`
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
    `INSERT INTO purchase_orders (id, tenant_id, po_number, supplier_id, supplier_name, status, total_amount, currency, expected_date, received_at, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?)`
  ).run('po1-2', t1, 'APPRO-2026-013', 'sup1-boucherie', 'Maison Charolais Viandes', 'received', 370.0, isoDaysAgo(3).slice(0, 10), isoDaysAgo(3), 'Livraison conforme', isoDaysAgo(4));
  db.prepare(
    `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, ingredient_id, ingredient_name, quantity, unit, unit_cost, line_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('poi1-4', t1, 'po1-2', 'ing1-entrecote', 'Entrecôte Charolaise', 20, 'kg', 18.5, 370.0);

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
      lat: null,
      lng: null,
      trackingToken: null,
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
      lat: null,
      lng: null,
      trackingToken: null,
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
      lat: null,
      lng: null,
      trackingToken: null,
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
      addr: '15 Rue Notre-Dame-de-Lorette, 75009 Paris',
      fee: 3.5,
      status: 'ready',
      createdAt: isoMinutesAgo(9),
      lat: 48.8768,
      lng: 2.3342,
      trackingToken: 'trk-demo-paris-145',
      items: [
        { prodId: 'p1-burger', name: 'Bistrot Smash Burger', station: 'cuisine', qty: 2, price: 18.5, cost: 4.9, tax: 10, notes: 'Sachet sauces à part', kstatus: 'ready' },
        { prodId: 'p1-tiramisu', name: 'Tiramisu Classique', station: 'froid', qty: 2, price: 8.5, cost: 1.8, tax: 10, notes: '', kstatus: 'ready' },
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
      lat: null,
      lng: null,
      trackingToken: null,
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
      `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, customer_phone, delivery_address, delivery_lat, delivery_lng, delivery_fee, currency, tracking_token, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, notes, waiter_id, waiter_name, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, 'unpaid', ?, ?, 0, 0, ?, ?, '', 'u1-waiter', 'Lucas Petit', ?, ?)`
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
      o.lat,
      o.lng,
      o.fee,
      o.trackingToken,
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
      ).run(`${o.id}-it-${idx}`, t1, o.id, it.prodId, it.name, it.station, it.qty, it.price, it.cost, it.tax, it.notes, it.kstatus, o.createdAt);
    }
  }

  // Livraison en cours de démonstration avec suivi GPS actif (Gozem-like)
  db.prepare(
    `INSERT INTO deliveries (id, tenant_id, order_id, driver_id, tracking_token, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, distance_km, delivery_fee, currency, estimated_minutes, assigned_at, accepted_at, picked_up_at, created_at, updated_at)
     VALUES ('del1-live-1', ?, 'ord1-live-4', 'drv1-1', 'trk-demo-paris-145', 'in_transit', '24 Rue des Martyrs, 75009 Paris', 48.8789, 2.3396, '15 Rue Notre-Dame-de-Lorette, 75009 Paris', 48.8768, 2.3342, 0.72, 3.5, 'EUR', 6, ?, ?, ?, ?, ?)`
  ).run(t1, isoMinutesAgo(7), isoMinutesAgo(6), isoMinutesAgo(3), isoMinutesAgo(9), now);

  const delEvents = [
    ['pending', 'Commande confirmée et transmise'],
    ['assigned', 'Attribuée à Moussa Diallo'],
    ['accepted', 'Mission acceptée par Moussa Diallo'],
    ['picked_up', 'Commande récupérée au restaurant'],
    ['in_transit', 'Livreur en route vers le client'],
  ];
  for (let i = 0; i < delEvents.length; i++) {
    db.prepare(
      `INSERT INTO delivery_events (id, tenant_id, delivery_id, status, actor_name, note, created_at)
       VALUES (?, ?, 'del1-live-1', ?, 'Système', ?, ?)`
    ).run(`delev1-${i}`, t1, delEvents[i][0], delEvents[i][1], isoMinutesAgo(9 - i));
  }
  db.prepare(
    `INSERT INTO delivery_locations (id, tenant_id, delivery_id, driver_id, lat, lng, accuracy, recorded_at)
     VALUES ('dloc1-1', ?, 'del1-live-1', 'drv1-1', 48.8778, 2.3371, 12, ?)`
  ).run(t1, now);

  // Commandes historiques payées sur 30 jours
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
        `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, currency, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at, ready_at, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'EUR', 'paid', 'paid', ?, ?, 0, ?, ?, ?, 'u1-waiter', 'Lucas Petit', ?, ?, ?, ?)`
      ).run(
        ordId,
        t1,
        num,
        oType,
        oType === 'dine_in' ? `tab1-${(j % 6) + 1}` : null,
        oType === 'dine_in' ? `Table ${(j % 6) + 1}` : oType === 'takeaway' ? 'À emporter' : 'Livraison',
        oType === 'dine_in' ? 'Client salle' : `Client #${day}${j}`,
        Number(sub.toFixed(2)),
        Number(tax.toFixed(2)),
        tip,
        total,
        Number(cost.toFixed(2)),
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
        ).run(`${ordId}-it-${k}`, t1, ordId, it.prod.id, it.prod.name, it.prod.station, it.qty, it.prod.price, it.prod.cost, it.prod.tax, createdAt);
      }

      const method = methods[(day + j) % methods.length];
      db.prepare(
        `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, currency, tip_amount, cash_received, change_given, cashier_id, cashier_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'EUR', ?, ?, 0, 'u1-cashier', 'Sarah Benali', ?)`
      ).run(`pay1-${day}-${j}`, t1, ordId, `FAC-2026-${String(invCounter++).padStart(4, '0')}`, method, total, tip, method === 'cash' ? total : 0, createdAt);
    }
  }

  db.prepare(
    `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
     VALUES (?, ?, ?, ?, 'in', 20, 'Réception APPRO-2026-013', 'Thomas Laurent', ?)`
  ).run('sm1-1', t1, 'ing1-entrecote', 'Entrecôte Charolaise', isoDaysAgo(3));
  db.prepare(
    `INSERT INTO stock_movements (id, tenant_id, ingredient_id, ingredient_name, type, quantity, reason, user_name, created_at)
     VALUES (?, ?, ?, ?, 'waste', 1.5, 'Perte fin de service', 'Chef Marc Dubois', ?)`
  ).run('sm1-2', t1, 'ing1-saumon', 'Pavé de Saumon Frais', isoDaysAgo(1));

  // =========================================================
  // TENANT 2 : Burger Flash Lyon (Starter - EUR)
  // =========================================================
  const t2 = 'tenant-burger';
  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, country, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, latitude, longitude, created_at)
     VALUES (?, ?, ?, ?, 'FR', ?, ?, ?, 'EUR', 10.0, 'starter', 'active', ?, ?, 45.7604, 4.8555, ?)`
  ).run(t2, 'Burger Flash Lyon', 'burger-flash', 'fast_food', '112 Cours Lafayette, 69003 Lyon', '04 78 62 11 22', 'hello@burgerflash.fr', cycleStart.toISOString(), cycleEnd.toISOString(), isoDaysAgo(45));

  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, ?, ?, 'EUR', ?, 'manual', ?, ?, ?, ?)`
  ).run('subinv-2', t2, 'starter', 39, 'paid', isoDaysAgo(15), now, 'SAAS-2026-1098', isoDaysAgo(15));

  const t2Users = [
    { id: 'u2-owner', name: 'Karim Zidi', email: 'karim@burgerflash.fr', pin: '1111', role: 'OWNER', phone: '06 55 44 33 01', rate: 25 },
    { id: 'u2-cashier', name: 'Inès Mercier', email: 'ines@burgerflash.fr', pin: '3333', role: 'CASHIER', phone: '06 55 44 33 02', rate: 14 },
    { id: 'u2-kitchen', name: 'Hugo Vidal', email: 'hugo@burgerflash.fr', pin: '5555', role: 'KITCHEN', phone: '06 55 44 33 03', rate: 15 },
  ];
  for (const u of t2Users) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, ?, ?, ?, 1, ?)`
    ).run(u.id, t2, u.name, u.email, defaultPassHash, hashPin(u.pin), u.role, u.phone, u.rate, isoDaysAgo(40));
  }

  const t2Cats = [
    { id: 'cat2-burgers', name: 'Burgers', color: '#dc2626', icon: 'flame', sort: 1 },
    { id: 'cat2-sides', name: 'Frites & Sides', color: '#d97706', icon: 'utensils', sort: 2 },
    { id: 'cat2-drinks', name: 'Boissons', color: '#0284c7', icon: 'cup', sort: 3 },
  ];
  for (const c of t2Cats) {
    db.prepare(`INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)`).run(c.id, t2, c.name, c.color, c.icon, c.sort);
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
    db.prepare(`INSERT INTO tables (id, tenant_id, name, zone, capacity, status, current_order_id) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(tb.id, t2, tb.name, tb.zone, tb.cap, tb.status, tb.orderId);
  }

  db.prepare(
    `INSERT INTO orders (id, tenant_id, order_number, type, table_id, table_name, customer_name, currency, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at)
     VALUES ('ord2-live-1', ?, 'BF-0021', 'dine_in', 'tab2-1', 'Borne C1', 'Client Comptoir', 'EUR', 'sent_to_kitchen', 'unpaid', 15.82, 1.58, 0, 0, 17.4, 4.2, 'u2-cashier', 'Inès Mercier', ?, ?)`
  ).run(t2, isoMinutesAgo(3), isoMinutesAgo(3));
  db.prepare(
    `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
     VALUES ('ord2-it-1', ?, 'ord2-live-1', 'p2-double', 'Double Smash Cheese', 'cuisine', 1, 11.9, 3.1, 10, 'Sans cornichons', 'pending', ?)`
  ).run(t2, isoMinutesAgo(3));
  db.prepare(
    `INSERT INTO order_items (id, tenant_id, order_id, product_id, product_name, station, quantity, unit_price, unit_cost, tax_rate, notes, kitchen_status, created_at)
     VALUES ('ord2-it-2', ?, 'ord2-live-1', 'p2-frites', 'Frites Cheddar & Bacon', 'cuisine', 1, 5.5, 1.1, 10, '', 'pending', ?)`
  ).run(t2, isoMinutesAgo(3));

  db.prepare(
    `INSERT INTO orders (id, tenant_id, order_number, type, table_name, customer_name, currency, status, payment_status, subtotal, tax_amount, discount_amount, tip_amount, total_amount, total_cost, waiter_id, waiter_name, created_at, sent_at, ready_at, paid_at)
     VALUES ('ord2-hist-1', ?, 'BF-0020', 'takeaway', 'À emporter', 'Léa', 'EUR', 'paid', 'paid', 12.82, 1.28, 0, 0, 14.1, 3.4, 'u2-cashier', 'Inès Mercier', ?, ?, ?, ?)`
  ).run(t2, isoDaysAgo(0, 11, 45), isoDaysAgo(0, 11, 45), isoDaysAgo(0, 11, 50), isoDaysAgo(0, 11, 52));
  db.prepare(
    `INSERT INTO payments (id, tenant_id, order_id, invoice_number, method, amount, currency, tip_amount, cash_received, change_given, cashier_id, cashier_name, created_at)
     VALUES ('pay2-1', ?, 'ord2-hist-1', 'FAC-BF-0001', 'card', 14.1, 'EUR', 0, 0, 0, 'u2-cashier', 'Inès Mercier', ?)`
  ).run(t2, isoDaysAgo(0, 11, 52));

  // =========================================================
  // TENANT 3 : Chez Amina Abidjan (Pro - XOF Franc CFA)
  // =========================================================
  const t3 = 'tenant-abidjan';
  db.prepare(
    `INSERT INTO tenants (id, name, slug, type, country, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, latitude, longitude, created_at)
     VALUES (?, ?, ?, ?, 'CI', ?, ?, ?, 'XOF', 18.0, 'pro', 'active', ?, ?, 5.3484, -4.0067, ?)`
  ).run(t3, 'Chez Amina Grill', 'chez-amina', 'restaurant', 'Boulevard Lagunaire, Cocody, Abidjan', '+225 07 08 09 10 11', 'contact@chezamina.ci', cycleStart.toISOString(), cycleEnd.toISOString(), isoDaysAgo(30));

  db.prepare(
    `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, period_start, period_end, invoice_number, created_at)
     VALUES (?, ?, 'pro', 89, 'EUR', 'paid', 'mobile_money', ?, ?, 'SAAS-2026-1120', ?)`
  ).run('subinv-3', t3, isoDaysAgo(20), now, isoDaysAgo(20));

  const t3Users = [
    { id: 'u3-owner', name: 'Amina Koné', email: 'amina@chezamina.ci', pin: '1111', role: 'OWNER', phone: '+225 07 08 09 10 11', rate: 3000 },
    { id: 'u3-cashier', name: 'Koffi Yao', email: 'koffi@chezamina.ci', pin: '3333', role: 'CASHIER', phone: '+225 05 11 22 33 44', rate: 1500 },
    { id: 'u3-driver1', name: 'Ibrahim Touré', email: 'ibrahim@chezamina.ci', pin: '6666', role: 'DELIVERY_DRIVER', phone: '+225 01 44 55 66 77', rate: 1400 },
  ];
  for (const u of t3Users) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, created_at)
       VALUES (?, ?, ?, ?, ?, '****', ?, ?, ?, ?, 1, ?)`
    ).run(u.id, t3, u.name, u.email, defaultPassHash, hashPin(u.pin), u.role, u.phone, u.rate, isoDaysAgo(25));
  }
  db.prepare(
    `INSERT INTO delivery_drivers (id, tenant_id, user_id, name, phone, email, vehicle_type, plate_number, available, active, current_lat, current_lng, last_location_at, created_at)
     VALUES ('drv3-1', ?, 'u3-driver1', 'Ibrahim Touré', '+225 01 44 55 66 77', 'ibrahim@chezamina.ci', 'moto', 'CI-8812-AB', 1, 1, 5.3512, -4.0011, ?, ?)`
  ).run(t3, now, isoDaysAgo(20));

  db.prepare(`INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES ('cat3-grill', ?, 'Grillades & Braises', '#ea580c', 'flame', 1, 1)`).run(t3);
  db.prepare(`INSERT INTO categories (id, tenant_id, name, color, icon, sort_order, active) VALUES ('cat3-boissons', ?, 'Jus & Boissons', '#0284c7', 'cup', 2, 1)`).run(t3);
  db.prepare(
    `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
     VALUES ('p3-poulet', ?, 'cat3-grill', 'Poulet Braisé & Attiéké', 'Alloco, oignons pimentés maison', 6500, 2400, 18, 15, 'cuisine', 1, '', ?)`
  ).run(t3, isoDaysAgo(20));
  db.prepare(
    `INSERT INTO products (id, tenant_id, category_id, name, description, price, cost_price, tax_rate, prep_time_min, station, available, allergens, created_at)
     VALUES ('p3-bissap', ?, 'cat3-boissons', 'Jus de Bissap Frais 50cl', 'Menthe fraîche et gingembre', 1500, 350, 18, 2, 'bar', 1, '', ?)`
  ).run(t3, isoDaysAgo(20));
  db.prepare(`INSERT INTO tables (id, tenant_id, name, zone, capacity, status) VALUES ('tab3-1', ?, 'Paillote 1', 'Terrasse', 4, 'free')`).run(t3);

  console.log(`[Seed] Base initialisée avec 3 tenants (${crypto.randomUUID().slice(0, 6)})`);
}

function ensurePlatformAdmin(): void {
  const platformId = 'platform';
  const existsTenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get(platformId);
  const now = new Date().toISOString();
  if (!existsTenant) {
    db.prepare(
      `INSERT INTO tenants (id, name, slug, type, country, address, phone, email, currency, tax_rate, plan_id, subscription_status, billing_cycle_start, billing_cycle_end, created_at)
       VALUES ('platform', 'RestoFlow Platform HQ', 'platform-hq', 'platform', 'FR', '', '', 'admin@restoflow.io', 'EUR', 0, 'enterprise', 'active', ?, ?, ?)`
    ).run(now, now, now);
  }
  const existsAdmin = db.prepare(`SELECT id FROM users WHERE tenant_id = 'platform' AND is_super_admin = 1`).get();
  if (!existsAdmin) {
    db.prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, pin_code, pin_hash, role, phone, hourly_rate, active, is_super_admin, created_at)
       VALUES ('u-superadmin', 'platform', 'Super Admin RestoFlow', 'superadmin@restoflow.io', ?, '****', ?, 'SUPER_ADMIN', '', 0, 1, 1, ?)`
    ).run(hashPassword('superadmin1234'), hashPin('9999'), now);
  }
}
