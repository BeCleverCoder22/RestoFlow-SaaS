import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

// Isoler la DB de test
const testDbPath = path.resolve(process.cwd(), 'data', 'test-restoflow.sqlite');
if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
process.env.RESTOFLOW_DB_PATH = testDbPath;
process.env.NODE_ENV = 'test';

const { app } = await import('./index.js');
const { db } = await import('./db.js');

const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address() as { port: number };
const baseUrl = `http://127.0.0.1:${addr.port}/api`;

async function req(urlPath: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, body };
}

try {
  // 1. Santé & Tenants démo
  const health = await req('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const demos = await req('/auth/demo-tenants');
  assert.equal(demos.status, 200);
  assert.equal(demos.body.tenants.length, 2);

  // 2. Connexion PIN Propriétaire Bistrot Lumière (Enterprise)
  const ownerLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '1111' }),
  });
  assert.equal(ownerLogin.status, 200);
  const bistrotToken = ownerLogin.body.token as string;

  // 3. Connexion Serveur & vérification RBAC
  const waiterLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '4444' }),
  });
  assert.equal(waiterLogin.status, 200);
  const waiterToken = waiterLogin.body.token as string;
  const forbiddenSub = await req('/subscription', {}, waiterToken);
  assert.equal(forbiddenSub.status, 403);

  // 4. Création commande Sur place + envoi cuisine + déduction stock + KDS + encaissement
  const orderRes = await req(
    '/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'dine_in',
        table_id: 'tab1-3',
        items: [{ product_id: 'p1-entrecote', quantity: 2, notes: 'À point' }],
      }),
    },
    waiterToken
  );
  assert.equal(orderRes.status, 201);
  const createdOrder = orderRes.body;
  assert.equal(createdOrder.status, 'sent_to_kitchen');
  assert.equal(createdOrder.items.length, 1);

  // Vérification KDS Cuisine
  const kitchenLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '5555' }),
  });
  const kitchenToken = kitchenLogin.body.token as string;
  const itemReady = await req(
    `/orders/${createdOrder.id}/items/${createdOrder.items[0].id}/status`,
    { method: 'PATCH', body: JSON.stringify({ kitchen_status: 'ready' }) },
    kitchenToken
  );
  assert.equal(itemReady.status, 200);
  assert.equal(itemReady.body.status, 'ready');

  // Encaissement Caissier
  const cashierLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '3333' }),
  });
  const cashierToken = cashierLogin.body.token as string;
  const paidRes = await req(
    `/orders/${createdOrder.id}/pay`,
    { method: 'POST', body: JSON.stringify({ method: 'cash', cash_received: 100, tip_amount: 2 }) },
    cashierToken
  );
  assert.equal(paidRes.status, 200);
  assert.equal(paidRes.body.payment_status, 'paid');
  assert.ok(paidRes.body.payment.invoice_number.startsWith('FAC-'));
  assert.equal(paidRes.body.payment.change_given, 44);

  // 5. Réception bon d'approvisionnement & incrément stock
  const poReceive = await req('/purchase-orders/po1-1/receive', { method: 'PATCH' }, bistrotToken);
  assert.equal(poReceive.status, 200);

  // 6. Statistiques & Export CSV
  const statsMonthly = await req('/stats?period=monthly', {}, bistrotToken);
  assert.equal(statsMonthly.status, 200);
  assert.ok(statsMonthly.body.kpis.revenueTtc > 0);
  assert.ok(statsMonthly.body.kpis.grossProfit > 0);

  const csvRes = await req('/reports?days=30&format=csv&section=products', {}, bistrotToken);
  assert.equal(csvRes.status, 200);
  assert.ok(String(csvRes.body).includes('product;quantity_sold'));

  // 7. Inscription nouveau tenant SaaS (Starter) + test isolation + limite forfait + upgrade Pro
  const regRes = await req('/auth/register-tenant', {
    method: 'POST',
    body: JSON.stringify({
      restaurantName: 'Chez Mario Pizza',
      type: 'restaurant',
      ownerName: 'Mario Rossi',
      email: 'mario@pizza.fr',
      password: 'password123',
      planId: 'starter',
    }),
  });
  assert.equal(regRes.status, 201);
  const marioToken = regRes.body.token as string;

  // Isolation multi-tenant : Mario ne voit aucune commande du Bistrot Lumière
  const marioOrders = await req('/orders?scope=all', {}, marioToken);
  assert.equal(marioOrders.status, 200);
  assert.equal(marioOrders.body.orders.length, 0);

  // Forfait Starter bloque la livraison (402)
  const menuMario = await req('/menu', {}, marioToken);
  const firstProdId = menuMario.body.products[0].id;
  const blockedDelivery = await req(
    '/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'delivery',
        customer_name: 'Test',
        delivery_address: '1 rue Test',
        items: [{ product_id: firstProdId, quantity: 1 }],
      }),
    },
    marioToken
  );
  assert.equal(blockedDelivery.status, 402);

  // Upgrade vers Pro -> débloque immédiatement la livraison !
  const upgradeRes = await req(
    '/subscription/change-plan',
    { method: 'POST', body: JSON.stringify({ planId: 'pro' }) },
    marioToken
  );
  assert.equal(upgradeRes.status, 200);

  const allowedDelivery = await req(
    '/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'delivery',
        customer_name: 'Test',
        delivery_address: '1 rue Test',
        items: [{ product_id: firstProdId, quantity: 1 }],
      }),
    },
    marioToken
  );
  assert.equal(allowedDelivery.status, 201);

  console.log('✅ Tous les tests API multi-tenant, RBAC, POS, KDS, stocks, paiements, stats et SaaS ont réussi !');
} finally {
  server.close();
  try {
    db.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(testDbPath + suffix)) fs.unlinkSync(testDbPath + suffix);
    } catch {}
  }
}
