import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, CheckCircle2, ChefHat, Clock, Flame, RefreshCw, Truck, Utensils, Wifi } from 'lucide-react';
import { api } from '../api';
import { createRealtimeSocket } from '../realtimeClient';
import type { Order } from '../types';
import { minutesSince, ORDER_TYPE_LABELS } from '../utils/format';

export const KdsView: React.FC = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [stationFilter, setStationFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [, setTick] = useState(0);

  const loadKitchen = useCallback(async () => {
    try {
      const res = await api<{ orders: Order[] }>('/orders?scope=kitchen');
      setOrders(res.orders);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKitchen();
    const socket = createRealtimeSocket();
    socket.on('connect', () => {
      setWsConnected(true);
      loadKitchen(); // Resynchronisation automatique après reconnexion
    });
    socket.on('disconnect', () => setWsConnected(false));
    socket.on('kds:order_updated', () => {
      loadKitchen();
    });

    const fallbackPoll = setInterval(loadKitchen, 15000);
    const clock = setInterval(() => setTick((t) => t + 1), 15000);
    return () => {
      socket.disconnect();
      clearInterval(fallbackPoll);
      clearInterval(clock);
    };
  }, [loadKitchen]);

  const updateOrderStatus = async (orderId: string, status: string) => {
    await api(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadKitchen();
  };

  const cycleItemStatus = async (orderId: string, itemId: string, current: string) => {
    const next = current === 'pending' ? 'preparing' : current === 'preparing' ? 'ready' : 'served';
    await api(`/orders/${orderId}/items/${itemId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ kitchen_status: next }),
    });
    await loadKitchen();
  };

  const visibleOrders = orders
    .map((o) => ({
      ...o,
      filteredItems:
        stationFilter === 'all' ? o.items : o.items.filter((it) => it.station === stationFilter),
    }))
    .filter((o) => o.filteredItems.length > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-orange-500 text-white">
            <ChefHat className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold flex items-center gap-2">
              Écran Cuisine (KDS)
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                  wsConnected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                <Wifi className="w-3 h-3" /> {wsConnected ? 'Temps réel Socket.IO' : 'Reconnexion...'}
              </span>
            </h2>
            <p className="text-xs text-slate-300">{visibleOrders.length} bon(s) actif(s)</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: 'Tous postes' },
            { id: 'cuisine', label: 'Cuisine chaude' },
            { id: 'froid', label: 'Froid / Entrées' },
            { id: 'bar', label: 'Bar' },
          ].map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStationFilter(st.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                stationFilter === st.id
                  ? 'bg-orange-500 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {st.label}
            </button>
          ))}
          <button
            type="button"
            onClick={loadKitchen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Rafraîchir"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <div className="p-12 text-center text-slate-500">Chargement des bons de cuisine...</div>
      ) : visibleOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-slate-900">Aucune commande en attente</h3>
          <p className="text-sm text-slate-500 mt-1">
            Les commandes envoyées depuis la caisse apparaîtront ici instantanément.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleOrders.map((o) => {
            const mins = minutesSince(o.sent_at || o.created_at);
            const urgent = mins >= 15;
            const warning = mins >= 10 && mins < 15;
            const headerBg =
              o.status === 'ready'
                ? 'bg-emerald-600 text-white'
                : urgent
                ? 'bg-rose-600 text-white'
                : warning
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-white';

            return (
              <div
                key={o.id}
                className={`bg-white rounded-2xl border-2 overflow-hidden flex flex-col justify-between shadow-sm ${
                  o.status === 'ready'
                    ? 'border-emerald-500'
                    : urgent
                    ? 'border-rose-500'
                    : 'border-slate-200'
                }`}
              >
                <div>
                  <div className={`px-4 py-3 flex items-center justify-between ${headerBg}`}>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-lg">{o.order_number}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-black/20">
                          {o.type === 'dine_in'
                            ? o.table_name
                            : `${ORDER_TYPE_LABELS[o.type]}${o.customer_name ? ` • ${o.customer_name}` : ''}`}
                        </span>
                      </div>
                      <div className="text-[11px] opacity-90 mt-0.5">Serveur : {o.waiter_name || 'Comptoir'}</div>
                    </div>
                    <div className="text-right">
                      <div className="flex items-center gap-1 font-extrabold text-base">
                        <Clock className="w-4 h-4" />
                        {mins} min
                      </div>
                      <span className="text-[10px] uppercase font-bold tracking-wider opacity-90">
                        {o.status === 'ready' ? 'PRÊTE' : o.status === 'preparing' ? 'EN COURS' : 'NOUVELLE'}
                      </span>
                    </div>
                  </div>

                  {o.notes && (
                    <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-900">
                      Note : {o.notes}
                    </div>
                  )}

                  <div className="p-3 space-y-2">
                    {o.filteredItems.map((it) => {
                      const done = it.kitchen_status === 'ready' || it.kitchen_status === 'served';
                      const prep = it.kitchen_status === 'preparing';
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => cycleItemStatus(o.id, it.id, it.kitchen_status)}
                          className={`w-full text-left p-3 rounded-xl border transition flex items-start justify-between gap-3 ${
                            done
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : prep
                              ? 'bg-blue-50 border-blue-200 text-blue-950'
                              : 'bg-slate-50 border-slate-200 hover:border-orange-400'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="w-7 h-7 rounded-lg bg-slate-900 text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                                {it.quantity}
                              </span>
                              <span className={`font-bold text-sm ${done ? 'line-through opacity-75' : ''}`}>
                                {it.product_name}
                              </span>
                            </div>
                            {it.notes && (
                              <div className="mt-1 ml-9 text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded inline-block">
                                ⚠ {it.notes}
                              </div>
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                              done
                                ? 'bg-emerald-600 text-white'
                                : prep
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {it.kitchen_status === 'pending'
                              ? 'À faire'
                              : it.kitchen_status === 'preparing'
                              ? 'En cours'
                              : it.kitchen_status === 'ready'
                              ? 'Prêt'
                              : 'Servi'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3 border-t border-slate-100 bg-slate-50 grid grid-cols-2 gap-2">
                  {o.status === 'sent_to_kitchen' && (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(o.id, 'preparing')}
                      className="col-span-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <Flame className="w-4 h-4" />
                      Lancer prépa
                    </button>
                  )}
                  {o.status !== 'ready' && (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(o.id, 'ready')}
                      className={`${
                        o.status === 'sent_to_kitchen' ? 'col-span-1' : 'col-span-2'
                      } py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5`}
                    >
                      <BellRing className="w-4 h-4" />
                      Tout est prêt !
                    </button>
                  )}
                  {o.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(o.id, 'served')}
                      className="col-span-2 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      {o.type === 'delivery' ? <Truck className="w-4 h-4" /> : <Utensils className="w-4 h-4" />}
                      <Check className="w-4 h-4" />
                      Marquer servi / remis
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
