import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CreditCard,
  DollarSign,
  Lock,
  ShoppingBag,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { formatMoney, ORDER_TYPE_LABELS, PAYMENT_METHOD_LABELS } from '../utils/format';

interface StatsResponse {
  period: 'daily' | 'weekly' | 'monthly';
  kpis: {
    revenueTtc: number;
    revenueHt: number;
    taxTotal: number;
    cogs: number;
    grossProfit: number;
    marginPercent: number;
    orderCount: number;
    avgBasket: number;
    tips: number;
    supplySpend: number;
  };
  live: {
    activeOrdersCount: number;
    occupiedTablesCount: number;
    totalTablesCount: number;
    lowStockCount: number;
  };
  byType: Array<{ type: string; count: number; revenue: number }>;
  byPaymentMethod: Array<{ method: string; count: number; total: number }>;
  topProducts: Array<{ product_name: string; qty: number; revenue: number; profit: number }>;
  series: Array<{ label: string; revenue: number; profit: number; orders: number }>;
}

interface DashboardViewProps {
  currency: string;
  onNavigate: (tab: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ currency, onNavigate }) => {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [upgradePrompt, setUpgradePrompt] = useState<string | null>(null);

  const loadStats = useCallback(async (p: 'daily' | 'weekly' | 'monthly') => {
    setLoading(true);
    setUpgradePrompt(null);
    try {
      const res = await api<StatsResponse>(`/stats?period=${p}`);
      setStats(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setUpgradePrompt(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats(period);
  }, [period, loadStats]);

  const maxSeriesRev = Math.max(1, ...(stats?.series.map((s) => s.revenue) ?? [1]));

  return (
    <div className="space-y-6">
      {/* En-tête + Sélecteur de période */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Tableau de bord & Performances</h2>
          <p className="text-sm text-slate-500">
            Suivi en direct du service, chiffre d’affaires, marges et bénéfices
          </p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start sm:self-auto">
          {[
            { id: 'daily', label: 'Aujourd’hui' },
            { id: 'weekly', label: '7 jours' },
            { id: 'monthly', label: '30 jours' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriod(item.id as 'daily' | 'weekly' | 'monthly')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                period === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Upgrade prompt si forfait Starter et période hebdo/mensuelle */}
      {upgradePrompt && (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-amber-950">Statistiques avancées verrouillées</h3>
              <p className="text-sm text-amber-800 mt-0.5">{upgradePrompt}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscription')}
            className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold shrink-0"
          >
            Passer au forfait Pro
          </button>
        </div>
      )}

      {/* Bandeau Live Service */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('kds')}
            className="p-4 rounded-2xl bg-white border border-slate-200 hover:border-orange-300 text-left transition flex items-center justify-between"
          >
            <div>
              <span className="text-xs font-semibold text-slate-500">En cuisine / actives</span>
              <div className="text-2xl font-extrabold text-slate-900 mt-0.5">{stats.live.activeOrdersCount}</div>
            </div>
            <span className="p-2.5 rounded-xl bg-orange-100 text-orange-600">
              <Utensils className="w-5 h-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('tables')}
            className="p-4 rounded-2xl bg-white border border-slate-200 hover:border-blue-300 text-left transition flex items-center justify-between"
          >
            <div>
              <span className="text-xs font-semibold text-slate-500">Tables occupées</span>
              <div className="text-2xl font-extrabold text-slate-900 mt-0.5">
                {stats.live.occupiedTablesCount} / {stats.live.totalTablesCount}
              </div>
            </div>
            <span className="p-2.5 rounded-xl bg-blue-100 text-blue-600">
              <ShoppingBag className="w-5 h-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className={`p-4 rounded-2xl border text-left transition flex items-center justify-between ${
              stats.live.lowStockCount > 0
                ? 'bg-rose-50 border-rose-200 hover:border-rose-400'
                : 'bg-white border-slate-200'
            }`}
          >
            <div>
              <span className="text-xs font-semibold text-slate-600">Alertes stock bas</span>
              <div
                className={`text-2xl font-extrabold mt-0.5 ${
                  stats.live.lowStockCount > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {stats.live.lowStockCount}
              </div>
            </div>
            <span
              className={`p-2.5 rounded-xl ${
                stats.live.lowStockCount > 0 ? 'bg-rose-200 text-rose-700' : 'bg-emerald-100 text-emerald-600'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="p-4 rounded-2xl bg-orange-600 hover:bg-orange-700 text-white text-left transition flex items-center justify-between shadow-md shadow-orange-600/20"
          >
            <div>
              <span className="text-xs font-semibold text-orange-100">Accès rapide</span>
              <div className="text-lg font-extrabold mt-0.5">Nouvelle commande</div>
            </div>
            <ArrowUpRight className="w-6 h-6" />
          </button>
        </div>
      )}

      {/* KPIs Financiers */}
      {loading && !stats ? (
        <div className="p-12 text-center text-slate-500">Chargement des statistiques...</div>
      ) : (
        stats &&
        !upgradePrompt && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>Chiffre d’affaires TTC</span>
                  <DollarSign className="w-4 h-4 text-orange-600" />
                </div>
                <div className="text-3xl font-extrabold text-slate-900 mt-2">
                  {formatMoney(stats.kpis.revenueTtc, currency)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  HT : {formatMoney(stats.kpis.revenueHt, currency)} • TVA : {formatMoney(stats.kpis.taxTotal, currency)}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>Bénéfice brut estimé</span>
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-3xl font-extrabold text-emerald-700 mt-2">
                  {formatMoney(stats.kpis.grossProfit, currency)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Marge brute : <strong className="text-emerald-700">{stats.kpis.marginPercent}%</strong> • Coût matière :{' '}
                  {formatMoney(stats.kpis.cogs, currency)}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>Commandes & Panier moyen</span>
                  <BarChart3 className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-3xl font-extrabold text-slate-900 mt-2">{stats.kpis.orderCount}</div>
                <div className="text-xs text-slate-500 mt-1">
                  Panier moyen : <strong className="text-slate-800">{formatMoney(stats.kpis.avgBasket, currency)}</strong>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>Pourboires & Achats</span>
                  <CreditCard className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-3xl font-extrabold text-slate-900 mt-2">
                  {formatMoney(stats.kpis.tips, currency)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Approvisionnements reçus : {formatMoney(stats.kpis.supplySpend, currency)}
                </div>
              </div>
            </div>

            {/* Graphique principal CA & Bénéfices */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-bold text-slate-900">Évolution des ventes & bénéfices</h3>
                    <p className="text-xs text-slate-500">Orange = Chiffre d’affaires TTC • Vert = Bénéfice brut</p>
                  </div>
                </div>
                <div className="h-56 flex items-end gap-1.5 sm:gap-2 pt-4 overflow-x-auto">
                  {stats.series.map((pt, idx) => {
                    const revH = Math.max(4, Math.round((pt.revenue / maxSeriesRev) * 100));
                    const profH = Math.max(2, Math.round((Math.max(0, pt.profit) / maxSeriesRev) * 100));
                    return (
                      <div key={idx} className="flex-1 min-w-[22px] flex flex-col items-center gap-1 group">
                        <div className="w-full h-44 flex items-end justify-center gap-0.5 relative">
                          <div
                            style={{ height: `${revH}%` }}
                            title={`${pt.label} — CA: ${formatMoney(pt.revenue, currency)} (${pt.orders} cmd)`}
                            className="w-2.5 sm:w-3.5 bg-orange-500 rounded-t-md transition-all group-hover:bg-orange-600"
                          />
                          <div
                            style={{ height: `${profH}%` }}
                            title={`${pt.label} — Bénéfice: ${formatMoney(pt.profit, currency)}`}
                            className="w-2 sm:w-2.5 bg-emerald-500 rounded-t-md transition-all group-hover:bg-emerald-600"
                          />
                        </div>
                        <span className="text-[10px] text-slate-500 truncate max-w-full">{pt.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Canaux & Modes de paiement */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5">
                <div>
                  <h3 className="font-bold text-slate-900 mb-3">Par canal de vente</h3>
                  <div className="space-y-2.5">
                    {stats.byType.length === 0 ? (
                      <p className="text-xs text-slate-400">Aucune vente encaissée sur la période.</p>
                    ) : (
                      stats.byType.map((t) => {
                        const pct =
                          stats.kpis.revenueTtc > 0
                            ? Math.round((t.revenue / stats.kpis.revenueTtc) * 100)
                            : 0;
                        return (
                          <div key={t.type}>
                            <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                              <span>
                                {ORDER_TYPE_LABELS[t.type] || t.type} ({t.count})
                              </span>
                              <span>{formatMoney(t.revenue, currency)}</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div className="h-full bg-orange-500 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100">
                  <h3 className="font-bold text-slate-900 mb-3">Par mode de paiement</h3>
                  <div className="space-y-2">
                    {stats.byPaymentMethod.map((pm) => (
                      <div key={pm.method} className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 font-medium">
                          {PAYMENT_METHOD_LABELS[pm.method] || pm.method} ({pm.count})
                        </span>
                        <span className="font-bold text-slate-900">{formatMoney(pm.total, currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Top Produits */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-slate-900">Top produits les plus performants</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-xs font-semibold text-orange-600 hover:text-orange-700"
                >
                  Voir les rapports complets →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs uppercase text-slate-500">
                      <th className="py-2.5 pr-4">Produit</th>
                      <th className="py-2.5 px-4 text-right">Quantité</th>
                      <th className="py-2.5 px-4 text-right">CA TTC</th>
                      <th className="py-2.5 pl-4 text-right">Bénéfice brut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.topProducts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-400 text-xs">
                          Aucune vente enregistrée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      stats.topProducts.map((p) => (
                        <tr key={p.product_name} className="hover:bg-slate-50">
                          <td className="py-2.5 pr-4 font-semibold text-slate-900">{p.product_name}</td>
                          <td className="py-2.5 px-4 text-right text-slate-600">{p.qty}</td>
                          <td className="py-2.5 px-4 text-right font-semibold">{formatMoney(p.revenue, currency)}</td>
                          <td className="py-2.5 pl-4 text-right font-bold text-emerald-700">
                            {formatMoney(p.profit, currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
};
