import React, { useEffect, useState } from 'react';
import {
  Banknote,
  CreditCard,
  FileText,
  Printer,
  Receipt,
  Ticket,
  Truck,
  Utensils,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { Order, Payment, Tenant } from '../types';
import {
  formatDateTime,
  formatMoney,
  ORDER_STATUS_META,
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../utils/format';

interface OrdersPaymentsViewProps {
  tenant: Tenant;
  canPay: boolean;
  initialPayOrder?: Order | null;
  onClearInitialPayOrder: () => void;
}

export const OrdersPaymentsView: React.FC<OrdersPaymentsViewProps> = ({
  tenant,
  canPay,
  initialPayOrder,
  onClearInitialPayOrder,
}) => {
  const [subTab, setSubTab] = useState<'active' | 'invoices'>('active');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  // Modal d'encaissement
  const [payingOrder, setPayingOrder] = useState<Order | null>(initialPayOrder || null);
  const [payMethod, setPayMethod] = useState<'card' | 'cash' | 'meal_voucher' | 'transfer' | 'mixed'>('card');
  const [tip, setTip] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [cashReceived, setCashReceived] = useState(0);
  const [payLoading, setPayLoading] = useState(false);

  // Modal facture imprimable
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const loadData = async () => {
    const ordRes = await api<{ orders: Order[] }>(
      `/orders?scope=active${typeFilter !== 'all' ? `&type=${typeFilter}` : ''}`
    );
    setOrders(ordRes.orders);
    if (canPay) {
      const payRes = await api<{ payments: Payment[] }>('/payments');
      setPayments(payRes.payments);
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [typeFilter, canPay]);

  useEffect(() => {
    if (initialPayOrder) {
      setPayingOrder(initialPayOrder);
      setCashReceived(initialPayOrder.total_amount);
      onClearInitialPayOrder();
    }
  }, [initialPayOrder, onClearInitialPayOrder]);

  const openPayModal = (order: Order) => {
    setPayingOrder(order);
    setPayMethod('card');
    setTip(0);
    setDiscount(0);
    setCashReceived(order.total_amount);
  };

  const confirmPayment = async () => {
    if (!payingOrder) return;
    setPayLoading(true);
    try {
      const paid = await api<Order>(`/orders/${payingOrder.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          method: payMethod,
          tip_amount: tip,
          discount_amount: discount,
          cash_received: cashReceived,
        }),
      });
      setPayingOrder(null);
      setReceiptOrder(paid);
      await loadData();
    } finally {
      setPayLoading(false);
    }
  };

  const cancelOrder = async (orderId: string) => {
    await api(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    await loadData();
  };

  const amountDue = payingOrder ? Math.max(0, payingOrder.total_amount - discount + tip) : 0;
  const changeDue = payMethod === 'cash' ? Math.max(0, cashReceived - amountDue) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Commandes, Caisse & Factures</h2>
          <p className="text-sm text-slate-500">
            Suivi Sur place, À emporter & Livraison — Encaissement et édition des factures
          </p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('active')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
              subTab === 'active' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Utensils className="w-4 h-4" />
            Commandes en cours ({orders.length})
          </button>
          {canPay && (
            <button
              type="button"
              onClick={() => setSubTab('invoices')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
                subTab === 'invoices' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Receipt className="w-4 h-4" />
              Factures & Paiements
            </button>
          )}
        </div>
      </div>

      {subTab === 'active' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'Tous canaux' },
              { id: 'dine_in', label: 'Sur place' },
              { id: 'takeaway', label: 'À emporter' },
              { id: 'delivery', label: 'Livraison' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTypeFilter(f.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  typeFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {orders.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">
              Aucune commande active pour ce filtre.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {orders.map((o) => {
                const sm = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.sent_to_kitchen;
                return (
                  <div
                    key={o.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-4 shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-900">{o.order_number}</span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                              {o.type === 'dine_in' ? o.table_name : ORDER_TYPE_LABELS[o.type]}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {formatDateTime(o.created_at)} • {o.waiter_name}
                          </div>
                        </div>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${sm.cls}`}>
                          {sm.label}
                        </span>
                      </div>

                      {o.customer_name && (
                        <div className="mt-2 p-2.5 rounded-xl bg-slate-50 text-xs text-slate-700">
                          <strong>{o.customer_name}</strong> {o.customer_phone && `• ${o.customer_phone}`}
                          {o.delivery_address && (
                            <div className="text-slate-500 mt-0.5 flex items-center gap-1">
                              <Truck className="w-3.5 h-3.5 shrink-0" /> {o.delivery_address}
                            </div>
                          )}
                        </div>
                      )}

                      <ul className="mt-3 space-y-1 text-xs border-t border-slate-100 pt-2.5">
                        {o.items.map((it) => (
                          <li key={it.id} className="flex justify-between text-slate-700">
                            <span>
                              <strong>{it.quantity}×</strong> {it.product_name}
                            </span>
                            <span className="font-semibold">
                              {formatMoney(it.unit_price * it.quantity, tenant.currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500 font-semibold">Total TTC</span>
                        <span className="text-lg font-extrabold text-slate-900">
                          {formatMoney(o.total_amount, tenant.currency)}
                        </span>
                      </div>

                      <div className="flex gap-2">
                        {canPay && (
                          <button
                            type="button"
                            onClick={() => openPayModal(o)}
                            className="flex-1 py-2.5 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                          >
                            <CreditCard className="w-4 h-4" /> Encaisser
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setReceiptOrder(o)}
                          className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                          title="Aperçu addition"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => cancelOrder(o.id)}
                          className="py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ONGLET FACTURES & PAIEMENTS */}
      {subTab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4">N° Facture</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Commande</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4 text-right">Montant TTC</th>
                  <th className="py-3 px-4 text-right">Pourboire</th>
                  <th className="py-3 px-4">Caissier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-900">{p.invoice_number}</td>
                    <td className="py-3 px-4 text-slate-600 text-xs">{formatDateTime(p.created_at)}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold">{p.order_number}</span>
                      <span className="text-xs text-slate-500 ml-1.5">({p.table_name})</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-800">
                        {PAYMENT_METHOD_LABELS[p.method] || p.method}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                      {formatMoney(p.amount, tenant.currency)}
                    </td>
                    <td className="py-3 px-4 text-right text-emerald-700 font-semibold">
                      {p.tip_amount > 0 ? formatMoney(p.tip_amount, tenant.currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{p.cashier_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL ENCAISSEMENT TACTILE */}
      {payingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-extrabold text-slate-900">
                  Encaissement • {payingOrder.order_number}
                </h3>
                <p className="text-xs text-slate-500">
                  {payingOrder.table_name} • Sous-total {formatMoney(payingOrder.total_amount, tenant.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingOrder(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: 'card', label: 'Carte bancaire', icon: CreditCard },
                { id: 'cash', label: 'Espèces', icon: Banknote },
                { id: 'meal_voucher', label: 'Titres-resto', icon: Ticket },
                { id: 'transfer', label: 'Mobile / Vir.', icon: Receipt },
                { id: 'mixed', label: 'Paiement mixte', icon: CreditCard },
              ].map((m) => {
                const Icon = m.icon;
                const active = payMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPayMethod(m.id as typeof payMethod)}
                    className={`p-3 rounded-xl border-2 text-xs font-bold flex items-center gap-2 transition ${
                      active
                        ? 'border-orange-600 bg-orange-50 text-orange-700'
                        : 'border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Remise (€)</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Pourboire (€)</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={tip}
                  onChange={(e) => setTip(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>

            {payMethod === 'cash' && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">Espèces reçues</label>
                  <div className="flex gap-1.5">
                    {[10, 20, 50, 100].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setCashReceived(v)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold hover:bg-slate-100"
                      >
                        {v} €
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={cashReceived}
                  onChange={(e) => setCashReceived(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base font-extrabold"
                />
                <div className="flex justify-between text-sm font-bold text-emerald-700">
                  <span>Monnaie à rendre :</span>
                  <span>{formatMoney(changeDue, tenant.currency)}</span>
                </div>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-slate-900 text-white flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-300">Total à encaisser</span>
              <span className="text-2xl font-extrabold">{formatMoney(amountDue, tenant.currency)}</span>
            </div>

            <button
              type="button"
              disabled={payLoading}
              onClick={confirmPayment}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-lg shadow-emerald-600/20 transition"
            >
              {payLoading ? 'Validation...' : 'Valider le paiement & Générer la facture'}
            </button>
          </div>
        </div>
      )}

      {/* MODAL APERÇU FACTURE / TICKET IMPRIMABLE */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-extrabold text-slate-900">Ticket / Facture Client</h3>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 font-mono text-xs space-y-3">
              <div className="text-center border-b border-dashed border-slate-300 pb-3">
                <div className="text-base font-extrabold text-slate-900">{tenant.name}</div>
                {tenant.address && <div className="text-slate-500">{tenant.address}</div>}
                {tenant.phone && <div className="text-slate-500">Tél : {tenant.phone}</div>}
              </div>

              <div className="flex justify-between text-slate-700">
                <span>Commande : {receiptOrder.order_number}</span>
                <span>{formatDateTime(receiptOrder.paid_at || receiptOrder.created_at)}</span>
              </div>
              {receiptOrder.payment && (
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Facture : {receiptOrder.payment.invoice_number}</span>
                  <span>{PAYMENT_METHOD_LABELS[receiptOrder.payment.method]}</span>
                </div>
              )}

              <div className="border-t border-b border-dashed border-slate-300 py-2.5 space-y-1.5">
                {receiptOrder.items.map((it) => (
                  <div key={it.id} className="flex justify-between">
                    <span>
                      {it.quantity}× {it.product_name}
                    </span>
                    <span>{formatMoney(it.quantity * it.unit_price, tenant.currency)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-slate-700">
                <div className="flex justify-between">
                  <span>Total HT</span>
                  <span>{formatMoney(receiptOrder.subtotal, tenant.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span>TVA</span>
                  <span>{formatMoney(receiptOrder.tax_amount, tenant.currency)}</span>
                </div>
                {receiptOrder.tip_amount > 0 && (
                  <div className="flex justify-between">
                    <span>Pourboire</span>
                    <span>{formatMoney(receiptOrder.tip_amount, tenant.currency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1">
                  <span>TOTAL PAYÉ TTC</span>
                  <span>{formatMoney(receiptOrder.total_amount + receiptOrder.tip_amount, tenant.currency)}</span>
                </div>
              </div>
              <div className="text-center text-[11px] text-slate-500 pt-2">
                Merci de votre visite et à bientôt !
              </div>
            </div>

            <div className="flex gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-3 rounded-xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" /> Imprimer / PDF
              </button>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
