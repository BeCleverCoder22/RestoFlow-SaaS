import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { db, withTransaction } from '../db.js';
import { getPlansMap, getPlanById } from './planService.js';
import { logAudit } from './auditService.js';
import type { PlanId } from '../plans.js';

export function verifyWebhookSignature(
  provider: 'stripe' | 'mobile_money',
  rawBody: string,
  signatureHeader?: string
): boolean {
  const secret =
    provider === 'stripe' ? process.env.STRIPE_WEBHOOK_SECRET : process.env.MOMO_WEBHOOK_SECRET;
  if (!secret) {
    // En production, un webhook sans secret configuré doit toujours être rejeté
    if (process.env.NODE_ENV === 'production') return false;
    return Boolean(signatureHeader);
  }
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigClean = signatureHeader.replace(/^sha256=/, '');
  const a = Buffer.from(sigClean);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function changePlanAtomic(params: {
  tenantId: string;
  planId: PlanId;
  userId: string;
  userName: string;
  provider?: 'stripe' | 'mobile_money' | 'manual';
  paymentConfirmed?: boolean;
}) {
  return withTransaction(() => {
    const nextPlan = getPlanById(params.planId);
    const activeUsers = (
      db.prepare('SELECT COUNT(*) as cnt FROM users WHERE tenant_id = ? AND active = 1').get(params.tenantId) as {
        cnt: number;
      }
    ).cnt;

    if (activeUsers > nextPlan.maxUsers) {
      throw Object.assign(
        new Error(
          `Impossible de passer au forfait ${nextPlan.name} : vous avez ${activeUsers} utilisateurs actifs (max ${nextPlan.maxUsers}).`
        ),
        { status: 400 }
      );
    }

    const now = new Date();
    const cycleEnd = new Date(now);
    cycleEnd.setMonth(cycleEnd.getMonth() + 1);

    // En production, si paiement externe non encore confirmé par webhook, on crée une facture 'pending'
    const isProd = process.env.NODE_ENV === 'production';
    const isConfirmed = params.paymentConfirmed ?? !isProd;
    const invoiceStatus = isConfirmed ? 'paid' : 'pending';
    const nextSubStatus = isConfirmed ? 'active' : 'past_due';

    if (isConfirmed) {
      db.prepare(
        `UPDATE tenants SET plan_id = ?, subscription_status = ?, billing_cycle_start = ?, billing_cycle_end = ? WHERE id = ?`
      ).run(nextPlan.id, nextSubStatus, now.toISOString(), cycleEnd.toISOString(), params.tenantId);
    }

    const invId = `subinv-${crypto.randomUUID().slice(0, 8)}`;
    const invoiceNumber = `SAAS-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    db.prepare(
      `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, period_start, period_end, invoice_number, created_at)
       VALUES (?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?, ?)`
    ).run(
      invId,
      params.tenantId,
      nextPlan.id,
      nextPlan.priceMonthly,
      invoiceStatus,
      params.provider ?? 'manual',
      now.toISOString(),
      cycleEnd.toISOString(),
      invoiceNumber,
      now.toISOString()
    );

    logAudit({
      tenantId: params.tenantId,
      userId: params.userId,
      userName: params.userName,
      action: 'SUBSCRIPTION_PLAN_CHANGE',
      entityType: 'subscription',
      entityId: invId,
      details: { planId: nextPlan.id, amountEur: nextPlan.priceMonthly, status: invoiceStatus },
    });

    return {
      plan: nextPlan,
      invoice: db.prepare('SELECT * FROM subscription_invoices WHERE id = ?').get(invId),
      requiresPaymentConfirmation: !isConfirmed,
    };
  });
}

export function processPaymentWebhookAtomic(params: {
  provider: 'stripe' | 'mobile_money';
  externalEventId: string;
  tenantId: string;
  planId: PlanId;
  amount: number;
  currency: string;
  status: 'succeeded' | 'failed';
  rawPayload: unknown;
}) {
  return withTransaction(() => {
    // Idempotence stricte
    const existing = db
      .prepare('SELECT id, status FROM saas_payment_events WHERE external_event_id = ?')
      .get(params.externalEventId) as { id: string; status: string } | undefined;
    if (existing) {
      return { deduplicated: true, eventId: existing.id, status: existing.status };
    }

    const now = new Date();
    const cycleEnd = new Date(now);
    cycleEnd.setMonth(cycleEnd.getMonth() + 1);
    const evtId = `evt-${crypto.randomUUID().slice(0, 8)}`;

    db.prepare(
      `INSERT INTO saas_payment_events (id, provider, external_event_id, tenant_id, plan_id, amount, currency, status, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      evtId,
      params.provider,
      params.externalEventId,
      params.tenantId,
      params.planId,
      params.amount,
      params.currency,
      params.status,
      JSON.stringify(params.rawPayload ?? {}),
      now.toISOString()
    );

    if (params.status === 'succeeded') {
      const plan = getPlansMap()[params.planId];
      db.prepare(
        `UPDATE tenants SET plan_id = ?, subscription_status = 'active', billing_cycle_start = ?, billing_cycle_end = ? WHERE id = ?`
      ).run(params.planId, now.toISOString(), cycleEnd.toISOString(), params.tenantId);

      db.prepare(
        `INSERT INTO subscription_invoices (id, tenant_id, plan_id, amount, currency, status, provider, external_ref, period_start, period_end, invoice_number, created_at)
         VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?)`
      ).run(
        `subinv-${crypto.randomUUID().slice(0, 8)}`,
        params.tenantId,
        params.planId,
        plan ? plan.priceMonthly : params.amount,
        params.currency,
        params.provider,
        params.externalEventId,
        now.toISOString(),
        cycleEnd.toISOString(),
        `SAAS-${now.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        now.toISOString()
      );
    } else {
      db.prepare(`UPDATE tenants SET subscription_status = 'past_due' WHERE id = ?`).run(params.tenantId);
    }

    logAudit({
      tenantId: params.tenantId,
      action: `SAAS_WEBHOOK_${params.status.toUpperCase()}`,
      entityType: 'subscription',
      entityId: evtId,
      details: { provider: params.provider, planId: params.planId, amount: params.amount },
    });

    return { deduplicated: false, eventId: evtId, status: params.status };
  });
}

export function buildSaaSInvoicePdfBuffer(invoiceId: string, tenantId: string): Promise<Buffer> {
  const inv = db
    .prepare(
      `SELECT si.*, t.name as tenant_name, t.address as tenant_address, t.email as tenant_email
       FROM subscription_invoices si
       JOIN tenants t ON t.id = si.tenant_id
       WHERE si.id = ? AND si.tenant_id = ?`
    )
    .get(invoiceId, tenantId) as Record<string, unknown> | undefined;

  if (!inv) {
    return Promise.reject(Object.assign(new Error('Facture SaaS introuvable.'), { status: 404 }));
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).text('RestoFlow SaaS — Facture Abonnement', { align: 'left' });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#555555').text(`Facture N° : ${inv.invoice_number}`);
    doc.text(`Date d'émission : ${String(inv.created_at).slice(0, 10)}`);
    doc.text(`Statut : ${String(inv.status).toUpperCase()} (${inv.provider})`);
    doc.moveDown(1);

    doc.fillColor('#000000').fontSize(12).text('Client :', { underline: true });
    doc.fontSize(11).text(String(inv.tenant_name));
    if (inv.tenant_address) doc.text(String(inv.tenant_address));
    if (inv.tenant_email) doc.text(String(inv.tenant_email));
    doc.moveDown(1.5);

    doc.fontSize(12).text('Détail de la prestation :', { underline: true });
    doc.moveDown(0.5);
    doc
      .fontSize(11)
      .text(
        `Abonnement mensuel RestoFlow — Forfait ${String(inv.plan_id).toUpperCase()} (${String(
          inv.period_start
        ).slice(0, 10)} au ${String(inv.period_end).slice(0, 10)})`
      );
    doc.moveDown(1);
    doc.fontSize(14).text(`Montant total : ${inv.amount} ${inv.currency}`, { align: 'right' });
    doc.moveDown(2);
    doc.fontSize(9).fillColor('#666666').text('Merci de votre confiance — RestoFlow SaaS Platform');
    doc.end();
  });
}
