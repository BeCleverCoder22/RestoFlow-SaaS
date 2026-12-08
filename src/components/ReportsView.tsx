import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Lock, Printer } from 'lucide-react';
import { api, ApiError, getStoredToken } from '../api';
import { formatMoney } from '../utils/format';

interface ReportsResponse {
  days: number;
  productPerf: Array<{ product: string; quantity_sold: number; revenue_ttc: number; food_cost: number; gross_profit: number }>;
  teamPerf: Array<{ employee: string; orders_handled: number; total_sales: number; avg_ticket: number; total_tips: number }>;
  inventoryVal: Array<{ name: string; category: string; unit: string; current_stock: number; min_stock: number; unit_cost: number; stock_value: number }>;
  dailySales: Array<{ date: string; orders: number; revenue_ttc: number; tva: number; gross_profit: number }>;
}

interface ReportsViewProps {
  currency: string;
  onRequireUpgrade: (msg: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ currency, onRequireUpgrade }) => {
  const [days, setDays] = useState(30);
  const [section, setSection] = useState<'dailySales' | 'products' | 'team' | 'inventory'>('dailySales');
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [lockedMsg, setLockedMsg] = useState<string | null>(null);

  useEffect(() => {
    setLockedMsg(null);
    api<ReportsResponse>(`/reports?days=${days}`)
      .then(setData)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 402) {
          setLockedMsg(err.message);
        }
      });
  }, [days]);

  const downloadCsv = async () => {
    const token = getStoredToken();
    const res = await fetch(`/api/reports?days=${days}&format=csv&section=${section}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rapport-${section}-${days}j.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (lockedMsg) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center max-w-xl mx-auto my-8 space-y-4">
        <Lock className="w-10 h-10 text-amber-600 mx-auto" />
        <h3 className="text-xl font-extrabold text-amber-950">Rapports de Performance Enterprise</h3>
        <p className="text-sm text-amber-800">{lockedMsg}</p>
        <button
          type="button"
          onClick={() => onRequireUpgrade(lockedMsg)}
          className="px-6 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm"
        >
          Découvrir le forfait Enterprise
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Rapports de Performance</h2>
          <p className="text-sm text-slate-500">
            Journal Z, rentabilité produits, performance équipe et valorisation des stocks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
          >
            <option value={7}>7 derniers jours</option>
            <option value={30}>30 derniers jours</option>
            <option value={90}>90 derniers jours</option>
          </select>
          <button
            type="button"
            onClick={downloadCsv}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center gap-2"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center gap-2"
          >
            <Printer className="w-4 h-4" /> Imprimer
          </button>
        </div>
      </div>

      {/* Onglets de rapport */}
      <div className="flex flex-wrap gap-2 no-print">
        {[
          { id: 'dailySales', label: 'Journal des ventes (Z)' },
          { id: 'products', label: 'Rentabilité Produits' },
          { id: 'team', label: 'Performance Équipe' },
          { id: 'inventory', label: 'Valorisation Stocks' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id as typeof section)}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 ${
              section === t.id
                ? 'bg-orange-600 text-white'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>

      {data && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            {section === 'dailySales' && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Commandes</th>
                    <th className="py-3 px-4 text-right">CA TTC</th>
                    <th className="py-3 px-4 text-right">TVA collectée</th>
                    <th className="py-3 px-4 text-right">Bénéfice brut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.dailySales.map((r) => (
                    <tr key={r.date}>
                      <td className="py-3 px-4 font-bold text-slate-900">{r.date}</td>
                      <td className="py-3 px-4 text-right">{r.orders}</td>
                      <td className="py-3 px-4 text-right font-bold">{formatMoney(r.revenue_ttc, currency)}</td>
                      <td className="py-3 px-4 text-right text-slate-600">{formatMoney(r.tva, currency)}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-emerald-700">
                        {formatMoney(r.gross_profit, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'products' && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Produit</th>
                    <th className="py-3 px-4 text-right">Vendus</th>
                    <th className="py-3 px-4 text-right">CA TTC</th>
                    <th className="py-3 px-4 text-right">Coût matière</th>
                    <th className="py-3 px-4 text-right">Marge brute (€)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.productPerf.map((r) => (
                    <tr key={r.product}>
                      <td className="py-3 px-4 font-bold text-slate-900">{r.product}</td>
                      <td className="py-3 px-4 text-right">{r.quantity_sold}</td>
                      <td className="py-3 px-4 text-right font-bold">{formatMoney(r.revenue_ttc, currency)}</td>
                      <td className="py-3 px-4 text-right text-slate-600">{formatMoney(r.food_cost, currency)}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-emerald-700">
                        {formatMoney(r.gross_profit, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'team' && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Employé</th>
                    <th className="py-3 px-4 text-right">Commandes</th>
                    <th className="py-3 px-4 text-right">Ventes totales</th>
                    <th className="py-3 px-4 text-right">Ticket moyen</th>
                    <th className="py-3 px-4 text-right">Pourboires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.teamPerf.map((r) => (
                    <tr key={r.employee}>
                      <td className="py-3 px-4 font-bold text-slate-900">{r.employee}</td>
                      <td className="py-3 px-4 text-right">{r.orders_handled}</td>
                      <td className="py-3 px-4 text-right font-bold">{formatMoney(r.total_sales, currency)}</td>
                      <td className="py-3 px-4 text-right">{formatMoney(r.avg_ticket, currency)}</td>
                      <td className="py-3 px-4 text-right font-bold text-emerald-700">
                        {formatMoney(r.total_tips, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'inventory' && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Ingrédient</th>
                    <th className="py-3 px-4">Catégorie</th>
                    <th className="py-3 px-4 text-right">Quantité</th>
                    <th className="py-3 px-4 text-right">Coût unit.</th>
                    <th className="py-3 px-4 text-right">Valeur stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.inventoryVal.map((r) => (
                    <tr key={r.name}>
                      <td className="py-3 px-4 font-bold text-slate-900">{r.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{r.category}</td>
                      <td className="py-3 px-4 text-right">
                        {r.current_stock} {r.unit}
                      </td>
                      <td className="py-3 px-4 text-right">{formatMoney(r.unit_cost, currency)}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                        {formatMoney(r.stock_value, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
