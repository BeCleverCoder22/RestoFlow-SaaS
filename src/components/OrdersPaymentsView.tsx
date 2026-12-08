import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Calculator,
  CreditCard,
  FileText,
  Printer,
  Receipt,
  RotateCcw,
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

interface CashClosure {
  id: string;
  closed_by_name: string;
  currency: string;
  orders_count: number;
  total_sales: number;
  total_cash: number;
  total_card: number;
  total_other: number;
  total_tips: number;
  total_refunds: number;
  counted_cash: number;
  variance: number;
  notes: string;
  created_at: string;
}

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
  const [subTab, setSubTab] = useState<'active' | 'invoices' | 'closures'>('active');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [closures, setClosures] = useState<CashClosure[]>([]);

  // Modal d'encaissement (avec paiement mixte multi-lignes)
  const [payingOrder, setPayingOrder] = useState<Order | null>(initialPayOrder || null);
  const [payMethod, setPayMethod] = useState<'card' | 'cash' | 'meal_voucher' | 'transfer' | 'mixed'>('card');
  const [tip, setTip] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [cashReceived, setCashReceived] = useState(0);
  const [splits, setSplits] = useState<Array<{ method: 'card' | 'cash' | 'meal_voucher' | 'transfer'; amount: number }>>([]);
  const [payError, setPayError] = useState<string | null>(null);
  const [payLoading, setPayLoading] = useState(false);

  // Modal remboursement
  const [refundOrder, setRefundOrder] = useState<Order | null>(null);
  const [refundAmt, setRefundAmt] = useState(0);
  const [refundReason, setRefundReason] = useState('');

  // Clôture de caisse Z
  const [countedCash, setCountedCash] = useState(0);
  const [closureNotes, setClosureNotes] = useState('');

  // Modal facture imprimable
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const loadData = async () => {
    const ordRes = await api<{ orders: Order[] }>(
      `/orders?scope=active${typeFilter !== 'all' ? `&type=${typeFilter}` : ''}`
    );
    setOrders(ordRes.orders);
    if (canPay) {
      const [payRes, closRes] = await Promise.all([
        api<{ payments: Payment[] }>('/payments'),
        api<{ closures: CashClosure[] }>('/cash-closures'),
      ]);
      setPayments(payRes.payments);
      setClosures(closRes.closures);
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [typeFilter, canPay]);

  useEffect(() => {
    if (initialPayOrder) {
      openPayModal(initialPayOrder);
      onClearInitialPayOrder();
    }
  }, [initialPayOrder, onClearInitialPayOrder]);

  const openPayModal = (order: Order) => {
    setPayingOrder(order);
    setPayMethod('card');
    setTip(0);
    setDiscount(0);
    setCashReceived(order.total_amount);
    setSplits([
      { method: 'card', amount: Math.round((order.total_amount / 2) * 100) / 100 },
      { method: 'cash', amount: Math.round((order.total_amount - Math.round((order.total_amount / 2) * 100) / 100) * 100) / 100 },
    ]);
    setPayError(null);
  };

  const confirmPayment = async () => {
    if (!payingOrder) return;
    setPayLoading(true);
    setPayError(null);
    try {
      const paid = await api<Order>(`/orders/${payingOrder.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          method: payMethod,
          tip_amount: tip,
          discount_amount: discount,
          cash_received: cashReceived,
          splits: payMethod === 'mixed' ? splits : undefined,
        }),
      });
      setPayingOrder(null);
      setReceiptOrder(paid);
      await loadData();
    } catch (err) {
      setPayError((err as Error).message);
    } finally {
      setPayLoading(false);
    }
  };

  const confirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOrder) return;
    await api(`/orders/${refundOrder.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ amount: refundAmt, reason: refundReason }),
    });
    setRefundOrder(null);
    setRefundReason('');
    await loadData();
  };

  const createClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/cash-closures', {
      method: 'POST',
      body: JSON.stringify({ counted_cash: countedCash, notes: closureNotes }),
    });
    setClosureNotes('');
    await loadData();
  };

  const cancelOrder = async (orderId: string) => {
    await api(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    await loadData();
  };

  const payCur = payingOrder?.currency || tenant.currency;
  const amountDue = payingOrder ? Math.max(0, payingOrder.total_amount - discount + tip) : 0;
  const changeDue = payMethod === 'cash' ? Math.max(0, cashReceived - amountDue) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Commandes, Caisse & Factures</h2>
          <p className="text-sm text-slate-500">
            Suivi Sur place, À emporter & Livraison — Paiements mixtes, avoirs et clôture de caisse Z
          </p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('active')}
            className={`px-3.5 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
              subTab === 'active' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Utensils className="w-4 h-4" />
            En cours ({orders.length})
          </button>
          {canPay && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('invoices')}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
                  subTab === 'invoices' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Receipt className="w-4 h-4" />
                Factures
              </button>
              <button
                type="button"
                onClick={() => setSubTab('closures')}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
                  subTab === 'closures' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Calculator className="w-4 h-4" />
                Clôture Z
              </button>
            </>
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
                const ordCur = o.currency || tenant.currency;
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
                              {formatMoney(it.unit_price * it.quantity, ordCur)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500 font-semibold">Total TTC</span>
                        <span className="text-lg font-extrabold text-slate-900">
                          {formatMoney(o.total_amount, ordCur)}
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

      {subTab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4">N° Facture / Avoir</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Commande</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4 text-right">Montant TTC</th>
                  <th className="py-3 px-4 text-right">Pourboire</th>
                  <th className="py-3 px-4">Caissier</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => {
                  const pCur = p.currency || tenant.currency;
                  const isRefund = p.status === 'refunded' || p.amount < 0;
                  return (
                    <tr key={p.id} className={`hover:bg-slate-50 ${isRefund ? 'bg-rose-50/40' : ''}`}>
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
                      <td
                        className={`py-3 px-4 text-right font-extrabold ${
                          isRefund ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(p.amount, pCur)}
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-700 font-semibold">
                        {p.tip_amount > 0 ? formatMoney(p.tip_amount, pCur) : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{p.cashier_name}</td>
                      <td className="py-3 px-4 text-right">
                        {!isRefund && p.amount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundOrder({
                                id: p.order_id,
                                order_number: p.order_number || '',
                                total_amount: p.amount,
                                currency: pCur,
                              } as Order);
                              setRefundAmt(p.amount);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100 inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> Rembourser
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'closures' && (
        <div className="space-y-4">
          <form
            onSubmit={createClosure}
            className="bg-white p-5 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Espèces comptées en caisse ({tenant.currency})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={countedCash}
                onChange={(e) => setCountedCash(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes de clôture</label>
              <input
                type="text"
                value={closureNotes}
                onChange={(e) => setClosureNotes(e.target.value)}
                placeholder="Ex: Fin de service soir, RAS"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button type="submit" className="py-2.5 px-5 rounded-xl bg-slate-900 text-white text-sm font-bold">
              Générer Clôture Z du jour
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Caissier</th>
                    <th className="py-3 px-4 text-right">Cmds</th>
                    <th className="py-3 px-4 text-right">Total ventes</th>
                    <th className="py-3 px-4 text-right">Espèces théo.</th>
                    <th className="py-3 px-4 text-right">Compté</th>
                    <th className="py-3 px-4 text-right">Écart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {closures.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4 text-xs font-semibold">{formatDateTime(c.created_at)}</td>
                      <td className="py-3 px-4">{c.closed_by_name}</td>
                      <td className="py-3 px-4 text-right">{c.orders_count}</td>
                      <td className="py-3 px-4 text-right font-bold">{formatMoney(c.total_sales, c.currency)}</td>
                      <td className="py-3 px-4 text-right">{formatMoney(c.total_cash, c.currency)}</td>
                      <td className="py-3 px-4 text-right">{formatMoney(c.counted_cash, c.currency)}</td>
                      <td
                        className={`py-3 px-4 text-right font-bold ${
                          c.variance === 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatMoney(c.variance, c.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ENCAISSEMENT TACTILE */}
      {payingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-extrabold text-slate-900">
                  Encaissement • {payingOrder.order_number}
                </h3>
                <p className="text-xs text-slate-500">
                  {payingOrder.table_name} • Sous-total {formatMoney(payingOrder.total_amount, payCur)}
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

            {payError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {payError}
              </div>
            )}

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
                <label className="block text-xs font-bold text-slate-600 mb-1">Remise ({payCur})</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Pourboire ({payCur})</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={tip}
                  onChange={(e) => setTip(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>

            {payMethod === 'mixed' && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>Ventilation multi-règlements</span>
                  <button
                    type="button"
                    onClick={() => setSplits((s) => [...s, { method: 'card', amount: 0 }])}
                    className="text-orange-600"
                  >
                    + Ajouter ligne
                  </button>
                </div>
                {splits.map((sp, i) => (
                  <div key={i} className="flex gap-2">
                    <select
                      value={sp.method}
                      onChange={(e) =>
                        setSplits((prev) =>
                          prev.map((x, idx) =>
                            idx === i ? { ...x, method: e.target.value as typeof sp.method } : x
                          )
                        )
                      }
                      className="flex-1 px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="card">Carte bancaire</option>
                      <option value="cash">Espèces</option>
                      <option value="meal_voucher">Titres-resto</option>
                      <option value="transfer">Mobile / Virement</option>
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={sp.amount}
                      onChange={(e) =>
                        setSplits((prev) =>
                          prev.map((x, idx) => (idx === i ? { ...x, amount: Number(e.target.value) } : x))
                        )
                      }
                      className="w-28 px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                ))}
              </div>
            )}

            {payMethod === 'cash' && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="text-xs font-bold text-slate-700">Espèces reçues ({payCur})</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base font-extrabold"
                />
                <div className="flex justify-between text-sm font-bold text-emerald-700">
                  <span>Monnaie à rendre :</span>
                  <span>{formatMoney(changeDue, payCur)}</span>
                </div>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-slate-900 text-white flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-300">Total à encaisser</span>
              <span className="text-2xl font-extrabold">{formatMoney(amountDue, payCur)}</span>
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

      {/* MODAL REMBOURSEMENT */}
      {refundOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={confirmRefund} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-extrabold text-lg text-slate-900">Remboursement • {refundOrder.order_number}</h3>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Montant à rembourser ({refundOrder.currency || tenant.currency})
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                max={refundOrder.total_amount}
                required
                value={refundAmt}
                onChange={(e) => setRefundAmt(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Motif obligatoire *</label>
              <input
                type="text"
                required
                minLength={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Ex: Erreur commande, geste commercial..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRefundOrder(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-sm"
              >
                Confirmer l’avoir
              </button>
            </div>
          </form>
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
                    <span>
                      {formatMoney(it.quantity * it.unit_price, receiptOrder.currency || tenant.currency)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-slate-700">
                <div className="flex justify-between">
                  <span>Total HT</span>
                  <span>{formatMoney(receiptOrder.subtotal, receiptOrder.currency || tenant.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span>TVA</span>
                  <span>{formatMoney(receiptOrder.tax_amount, receiptOrder.currency || tenant.currency)}</span>
                </div>
                {receiptOrder.tip_amount > 0 && (
                  <div className="flex justify-between">
                    <span>Pourboire</span>
                    <span>{formatMoney(receiptOrder.tip_amount, receiptOrder.currency || tenant.currency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1">
                  <span>TOTAL PAYÉ TTC</span>
                  <span>
                    {formatMoney(
                      receiptOrder.total_amount + receiptOrder.tip_amount,
                      receiptOrder.currency || tenant.currency
                    )}
                  </span>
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
