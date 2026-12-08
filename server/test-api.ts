import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Isoler la DB de test
const testDbPath = path.resolve(process.cwd(), 'data', 'test-restoflow-v2.sqlite');
for (const suffix of ['', '-wal', '-shm']) {
  if (fs.existsSync(testDbPath + suffix)) fs.unlinkSync(testDbPath + suffix);
}
process.env.RESTOFLOW_DB_PATH = testDbPath;
process.env.NODE_ENV = 'test';
process.env.RESTOFLOW_SECRET = 'test-secret-key-restoflow-2026-secure';

const { httpServer } = await import('./index.js');
const { db } = await import('./db.js');
const { roundForCurrency } = await import('./currencies.js');
const { haversineKm } = await import('./services/orderService.js');
const { hashSecret, verifySecret } = await import('./security.js');

await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
const addr = httpServer.address() as { port: number };
const baseUrl = `http://127.0.0.1:${addr.port}/api`;

async function req(urlPath: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json')
    ? await res.json()
    : ct.includes('application/pdf')
    ? await res.arrayBuffer()
    : await res.text();
  return { status: res.status, headers: res.headers, body };
}

try {
  // ==========================================================
  // 1. TESTS UNITAIRES (Sécurité, Devises, Géométrie GPS)
  // ==========================================================
  const h = hashSecret('4829');
  assert.equal(verifySecret('4829', h), true);
  assert.equal(verifySecret('0000', h), false);
  assert.equal(roundForCurrency(1542.67, 'XOF'), 1543);
  assert.equal(roundForCurrency(15.456, 'EUR'), 15.46);
  const distParis = haversineKm(48.8789, 2.3396, 48.8768, 2.3342);
  assert.ok(distParis > 0.3 && distParis < 1.0);

  // ==========================================================
  // 2. DÉMO, PIN HACHÉS & NON-EXPOSITION DES PIN
  // ==========================================================
  const health = await req('/health');
  assert.equal(health.status, 200);

  const demos = await req('/auth/demo-tenants');
  assert.equal(demos.status, 200);
  assert.equal(demos.body.tenants.length, 3);
  for (const t of demos.body.tenants) {
    for (const u of t.users) {
      assert.equal(u.pin_code, undefined, 'pin_code ne doit jamais être exposé dans /demo-tenants');
    }
  }

  const ownerLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '1111' }),
  });
  assert.equal(ownerLogin.status, 200);
  assert.equal(ownerLogin.body.user.pin_code, undefined);
  const bistrotToken = ownerLogin.body.token as string;

  const empList = await req('/employees', {}, bistrotToken);
  assert.equal(empList.status, 200);
  for (const e of empList.body.employees) {
    assert.equal(e.pin_code, undefined, 'pin_code ne doit jamais être exposé dans /employees');
  }

  // ==========================================================
  // 3. SÉCURITÉ RBAC, ANTI-ESCALADE & RÉVOCATION DE SESSION
  // ==========================================================
  const adminLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '2222' }),
  });
  const adminToken = adminLogin.body.token as string;

  // ADMIN ne peut pas promouvoir un employé en OWNER
  const escalate = await req(
    '/employees/u1-waiter',
    { method: 'PUT', body: JSON.stringify({ role: 'OWNER' }) },
    adminToken
  );
  assert.equal(escalate.status, 403);

  // WAITER ne peut pas accéder aux abonnements ni à l'audit
  const waiterLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '4444' }),
  });
  const waiterToken = waiterLogin.body.token as string;
  assert.equal((await req('/subscription', {}, waiterToken)).status, 403);
  assert.equal((await req('/audit-logs', {}, waiterToken)).status, 403);

  // Révocation session via logout
  assert.equal((await req('/auth/logout', { method: 'POST', body: '{}' }, adminToken)).status, 200);
  assert.equal((await req('/employees', {}, adminToken)).status, 401);

  // ==========================================================
  // 4. POS VARIANTES, KDS, PAIEMENT MIXTE, REMBOURSEMENT, CLÔTURE Z
  // ==========================================================
  const orderRes = await req(
    '/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'dine_in',
        table_id: 'tab1-3',
        items: [
          {
            product_id: 'p1-entrecote',
            quantity: 2,
            variant_name: '450g XL',
            addons: [{ name: 'Sauce Béarnaise', price_delta: 2.5 }],
            notes: 'À point',
          },
        ],
      }),
    },
    waiterToken
  );
  assert.equal(orderRes.status, 201);
  const createdOrder = orderRes.body;
  // (27 + 8 + 2.5) * 2 = 75 EUR
  assert.equal(createdOrder.total_amount, 75);
  assert.equal(createdOrder.currency, 'EUR');

  const kitchenLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '5555' }),
  });
  const itemReady = await req(
    `/orders/${createdOrder.id}/items/${createdOrder.items[0].id}/status`,
    { method: 'PATCH', body: JSON.stringify({ kitchen_status: 'ready' }) },
    kitchenLogin.body.token
  );
  assert.equal(itemReady.status, 200);
  assert.equal(itemReady.body.status, 'ready');

  const cashierLogin = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '3333' }),
  });
  const cashierToken = cashierLogin.body.token as string;
  const paidRes = await req(
    `/orders/${createdOrder.id}/pay`,
    {
      method: 'POST',
      body: JSON.stringify({
        method: 'mixed',
        splits: [
          { method: 'card', amount: 50 },
          { method: 'cash', amount: 25, cash_received: 30 },
        ],
      }),
    },
    cashierToken
  );
  assert.equal(paidRes.status, 200);
  assert.equal(paidRes.body.payment_status, 'paid');
  assert.equal(paidRes.body.payments.length, 2);

  // Remboursement partiel + Clôture Z
  const refundRes = await req(
    `/orders/${createdOrder.id}/refund`,
    { method: 'POST', body: JSON.stringify({ amount: 10, reason: 'Erreur cuisson' }) },
    cashierToken
  );
  assert.equal(refundRes.status, 200);
  assert.equal(refundRes.body.refunded_amount, 10);

  const closureRes = await req(
    '/cash-closures',
    { method: 'POST', body: JSON.stringify({ counted_cash: 25, notes: 'Clôture test' }) },
    cashierToken
  );
  assert.equal(closureRes.status, 201);

  // ==========================================================
  // 5. LIVRAISON TEMPS RÉEL, LIVREUR, GPS & SUIVI PUBLIC (GOZEM-LIKE)
  // ==========================================================
  const delOrderRes = await req(
    '/orders',
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'delivery',
        customer_name: 'Jean Client',
        customer_phone: '0611223344',
        delivery_address: '10 Rue Pigalle, Paris',
        delivery_lat: 48.8815,
        delivery_lng: 2.3335,
        delivery_fee: 4.0,
        items: [{ product_id: 'p1-burger', quantity: 1 }],
      }),
    },
    bistrotToken
  );
  assert.equal(delOrderRes.status, 201);
  const deliveryId = delOrderRes.body.delivery.id as string;
  const trackingToken = delOrderRes.body.delivery.tracking_token as string;
  assert.ok(trackingToken);

  // Connexion Livreur 2 (Amélie, sans livraison active -> GPS doit être rejeté 403)
  const driver2Login = await req('/auth/pin-login', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'tenant-bistrot', pinCode: '7777' }),
  });
  const driver2Token = driver2Login.body.token as string;
  assert.equal((await req('/employees', {}, driver2Token)).status, 403);
  const gpsBlocked = await req(
    '/driver/gps',
    { method: 'POST', body: JSON.stringify({ lat: 48.88, lng: 2.34 }) },
    driver2Token
  );
  assert.equal(gpsBlocked.status, 403);

  // Attribution à Amélie (drv1-2)
  const assignRes = await req(
    `/deliveries/${deliveryId}/assign`,
    { method: 'POST', body: JSON.stringify({ driverId: 'drv1-2' }) },
    bistrotToken
  );
  assert.equal(assignRes.status, 200);
  assert.equal(assignRes.body.status, 'assigned');

  // Amélie accepte, récupère, envoie GPS, passe en route, puis livre
  assert.equal((await req(`/driver/deliveries/${deliveryId}/accept`, { method: 'POST', body: '{}' }, driver2Token)).status, 200);
  assert.equal(
    (await req(`/driver/deliveries/${deliveryId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'picked_up' }) }, driver2Token)).status,
    200
  );
  const gpsOk = await req(
    '/driver/gps',
    { method: 'POST', body: JSON.stringify({ lat: 48.8801, lng: 2.3365, accuracy: 8, deliveryId }) },
    driver2Token
  );
  assert.equal(gpsOk.status, 200);
  assert.equal(
    (await req(`/driver/deliveries/${deliveryId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'in_transit' }) }, driver2Token)).status,
    200
  );

  // Suivi public client : ne doit exposer aucune donnée privée et doit montrer la position GPS
  const pubTrack = await req(`/track/${trackingToken}`);
  assert.equal(pubTrack.status, 200);
  assert.equal(pubTrack.body.deliveryStatus, 'in_transit');
  assert.equal(pubTrack.body.driver.lat, 48.8801);
  assert.equal((pubTrack.body as Record<string, unknown>).customer_phone, undefined);
  assert.equal((await req('/track/invalid-token-999')).status, 404);

  // Clôture livraison
  assert.equal(
    (await req(`/driver/deliveries/${deliveryId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'delivered' }) }, driver2Token)).status,
    200
  );

  // ==========================================================
  // 6. MULTIDEVISE & CONSERVATION HISTORIQUE FINANCIER
  // ==========================================================
  const regXof = await req('/auth/register-tenant', {
    method: 'POST',
    body: JSON.stringify({
      restaurantName: 'Maquis Étoile Abidjan',
      type: 'restaurant',
      country: 'CI',
      currency: 'XOF',
      ownerName: 'Yao Konan',
      email: 'yao@etoile.ci',
      password: 'password123',
      planId: 'starter',
    }),
  });
  assert.equal(regXof.status, 201);
  assert.equal(regXof.body.tenant.currency, 'XOF');
  const yaoToken = regXof.body.token as string;
  const yaoTenantId = regXof.body.tenant.id as string;

  // Isolation : Yao ne voit ni commandes ni audit du Bistrot Lumière
  assert.equal((await req('/orders?scope=all', {}, yaoToken)).body.orders.length, 0);
  assert.equal((await req(`/deliveries/${deliveryId}`, {}, yaoToken)).status, 404);

  const yaoMenu = await req('/menu', {}, yaoToken);
  const yaoOrder1 = await req(
    '/orders',
    { method: 'POST', body: JSON.stringify({ type: 'dine_in', items: [{ product_id: yaoMenu.body.products[0].id, quantity: 1 }] }) },
    yaoToken
  );
  assert.equal(yaoOrder1.status, 201);
  assert.equal(yaoOrder1.body.currency, 'XOF');

  // Changement de devise XOF -> EUR : l'ancienne commande doit rester en XOF, la nouvelle en EUR
  const curChange = await req('/tenant', { method: 'PUT', body: JSON.stringify({ currency: 'EUR' }) }, yaoToken);
  assert.equal(curChange.status, 200);
  assert.equal(curChange.body.currency, 'EUR');

  const yaoOrder2 = await req(
    '/orders',
    { method: 'POST', body: JSON.stringify({ type: 'dine_in', items: [{ product_id: yaoMenu.body.products[0].id, quantity: 1 }] }) },
    yaoToken
  );
  assert.equal(yaoOrder2.status, 201);
  assert.equal(yaoOrder2.body.currency, 'EUR');

  const yaoOrdersAll = await req('/orders?scope=all', {}, yaoToken);
  const histXof = yaoOrdersAll.body.orders.find((o: { id: string }) => o.id === yaoOrder1.body.id);
  assert.equal(histXof.currency, 'XOF', 'La devise des commandes historiques doit rester intacte');

  // ==========================================================
  // 7. WEBHOOK SAAS IDEMPOTENT, FACTURE PDF & SUPER ADMIN
  // ==========================================================
  const payload = {
    externalEventId: `evt-test-${crypto.randomUUID().slice(0, 8)}`,
    tenantId: yaoTenantId,
    planId: 'pro',
    amount: 89,
    currency: 'EUR',
    status: 'succeeded',
  };
  const bodyStr = JSON.stringify(payload);
  const wh1 = await req('/billing/webhook/stripe', {
    method: 'POST',
    headers: { 'x-webhook-signature': 'dev-sig' },
    body: bodyStr,
  });
  assert.equal(wh1.status, 200);
  assert.equal(wh1.body.deduplicated, false);

  const wh2 = await req('/billing/webhook/stripe', {
    method: 'POST',
    headers: { 'x-webhook-signature': 'dev-sig' },
    body: bodyStr,
  });
  assert.equal(wh2.status, 200);
  assert.equal(wh2.body.deduplicated, true);

  // Téléchargement facture PDF SaaS
  const subInfo = await req('/subscription', {}, bistrotToken);
  const pdfRes = await req(`/subscription/invoices/${subInfo.body.invoices[0].id}/pdf`, {}, bistrotToken);
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.headers.get('content-type')?.includes('application/pdf'));

  // Super Admin isolé
  assert.equal((await req('/super-admin/overview', {}, bistrotToken)).status, 403);
  const saLogin = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'superadmin@restoflow.io', password: 'superadmin1234' }),
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.body.token as string;
  const saOverview = await req('/super-admin/overview', {}, saToken);
  assert.equal(saOverview.status, 200);
  assert.ok(saOverview.body.kpis.totalTenants >= 4);

  // Suspension tenant -> révoque immédiatement les sessions (401) et bloque toute reconnexion (403)
  assert.equal(
    (await req(`/super-admin/tenants/${yaoTenantId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'suspended' }) }, saToken)).status,
    200
  );
  assert.equal((await req('/orders', {}, yaoToken)).status, 401);
  assert.equal(
    (await req('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'yao@etoile.ci', password: 'password123' }) })).status,
    403
  );

  // Journal d'audit Bistrot Lumière contient nos événements tracés
  const auditRes = await req('/audit-logs', {}, bistrotToken);
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.body.logs.some((l: { action: string }) => l.action === 'ORDER_PAID'));

  console.log('✅ Tous les tests unitaires, sécurité, multidevise, livraison GPS, SaaS & Super Admin V2 ont réussi !');
} finally {
  httpServer.close();
  try {
    db.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(testDbPath + suffix)) fs.unlinkSync(testDbPath + suffix);
    } catch {}
  }
}
