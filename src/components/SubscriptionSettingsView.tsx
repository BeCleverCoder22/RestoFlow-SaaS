import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Check, Coins, CreditCard, Download, MapPin, Receipt, Search, Sparkles } from 'lucide-react';
import { api, getStoredToken } from '../api';
import type { CurrencyInfo, PlanId, SubscriptionPlan, Tenant } from '../types';
import { formatDateTime } from '../utils/format';

interface SubResponse {
  tenant: Tenant;
  currentPlan: SubscriptionPlan;
  plans: SubscriptionPlan[];
  currencies: CurrencyInfo[];
  usage: { activeUsers: number; tablesCount: number };
  invoices: Array<{
    id: string;
    plan_id: string;
    amount: number;
    currency: string;
    status: string;
    provider: string;
    invoice_number: string;
    created_at: string;
  }>;
}

interface SubscriptionSettingsViewProps {
  onUpdated: () => void;
}

export const SubscriptionSettingsView: React.FC<SubscriptionSettingsViewProps> = ({ onUpdated }) => {
  const [data, setData] = useState<SubResponse | null>(null);
  const [savingPlan, setSavingPlan] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [currencySearch, setCurrencySearch] = useState('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');

  const load = async () => {
    const res = await api<SubResponse>('/subscription');
    setData(res);
    setName(res.tenant.name);
    setAddress(res.tenant.address || '');
    setPhone(res.tenant.phone || '');
    setEmail(res.tenant.email || '');
    setCurrency(res.tenant.currency || 'EUR');
    setLat(res.tenant.latitude != null ? String(res.tenant.latitude) : '');
    setLng(res.tenant.longitude != null ? String(res.tenant.longitude) : '');
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const filteredCurrencies = useMemo(() => {
    const list = data?.currencies ?? [];
    const q = currencySearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q)
    );
  }, [data, currencySearch]);

  const changePlan = async (planId: PlanId) => {
    setError(null);
    setMessage(null);
    setSavingPlan(planId);
    try {
      await api('/subscription/change-plan', {
        method: 'POST',
        body: JSON.stringify({ planId }),
      });
      setMessage(`Forfait mis à jour vers ${planId.toUpperCase()} !`);
      await load();
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPlan(null);
    }
  };

  const saveTenantSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await api('/tenant', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          address,
          phone,
          email,
          currency,
          latitude: lat ? Number(lat) : null,
          longitude: lng ? Number(lng) : null,
        }),
      });
      setMessage(
        'Paramètres et devise enregistrés. Les anciennes factures conservent leur devise d’origine.'
      );
      await load();
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const downloadInvoicePdf = async (invoiceId: string, invoiceNumber: string) => {
    const token = getStoredToken();
    const res = await fetch(`/api/subscription/invoices/${invoiceId}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!data) return <div className="p-8 text-slate-500">Chargement de l’abonnement...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900">Abonnement SaaS, Devise & Établissement</h2>
        <p className="text-sm text-slate-500">
          Forfait mensuel (facturé en EUR) séparé de la devise commerciale de votre établissement ({data.tenant.currency})
        </p>
      </div>

      {message && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold">
          {message}
        </div>
      )}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold">
          {error}
        </div>
      )}

      <div className="bg-slate-900 text-white p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-bold text-orange-400">
            Forfait actif ({data.tenant.subscription_status})
          </span>
          <div className="text-2xl font-extrabold mt-0.5">
            {data.currentPlan.name} — {data.currentPlan.priceMonthly} €/mois
          </div>
          <p className="text-xs text-slate-300 mt-1">{data.currentPlan.tagline}</p>
        </div>
        <div className="flex gap-6 text-sm">
          <div>
            <div className="text-xs text-slate-400">Utilisateurs actifs</div>
            <div className="font-extrabold text-lg">
              {data.usage.activeUsers} / {data.currentPlan.maxUsers >= 999 ? '∞' : data.currentPlan.maxUsers}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Tables</div>
            <div className="font-extrabold text-lg">
              {data.usage.tablesCount} / {data.currentPlan.maxTables >= 999 ? '∞' : data.currentPlan.maxTables}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {data.plans.map((p) => {
          const isCurrent = data.currentPlan.id === p.id;
          return (
            <div
              key={p.id}
              className={`rounded-3xl p-6 border-2 flex flex-col justify-between bg-white ${
                isCurrent ? 'border-orange-600 shadow-lg shadow-orange-600/10' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold text-slate-900">{p.name}</h3>
                  {p.recommended && (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-700 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> Recommandé
                    </span>
                  )}
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-slate-900">{p.priceMonthly} €</span>
                  <span className="text-xs text-slate-500 font-semibold">/ mois HT</span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">{p.tagline}</p>

                <ul className="mt-5 space-y-2.5">
                  {p.highlights.map((h, i) => (
                    <li key={i} className="text-xs text-slate-700 flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCurrent || savingPlan === p.id}
                onClick={() => changePlan(p.id)}
                className={`mt-6 w-full py-3 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 ${
                  isCurrent
                    ? 'bg-slate-100 text-slate-500 cursor-default'
                    : 'bg-slate-900 hover:bg-orange-600 text-white'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                {isCurrent ? 'Forfait actuel' : savingPlan === p.id ? 'Activation...' : `Choisir ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={saveTenantSettings} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-orange-600" /> Paramètres & Devise de l’établissement
          </h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Nom commercial</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-orange-50/70 border border-orange-200 space-y-2">
              <label className="text-xs font-extrabold text-orange-950 flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-orange-600" /> Devise de l’établissement (ISO 4217)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={currencySearch}
                  onChange={(e) => setCurrencySearch(e.target.value)}
                  placeholder="Rechercher devise (XOF, XAF, EUR, USD...)"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold"
              >
                {filteredCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({c.symbol})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-orange-800">
                Un changement de devise s’applique aux nouvelles opérations sans altérer les montants historiques.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Adresse</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Téléphone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Latitude restaurant
                </label>
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="48.8789"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Longitude restaurant
                </label>
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="2.3396"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
          </div>
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">
            Enregistrer les paramètres
          </button>
        </form>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-orange-600" /> Historique des factures SaaS (PDF)
          </h3>
          <div className="divide-y divide-slate-100">
            {data.invoices.map((inv) => (
              <div key={inv.id} className="py-2.5 flex items-center justify-between text-sm gap-3">
                <div>
                  <div className="font-bold text-slate-900">{inv.invoice_number}</div>
                  <div className="text-xs text-slate-500">
                    Forfait {inv.plan_id.toUpperCase()} ({inv.provider}) • {formatDateTime(inv.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-extrabold text-slate-900">{inv.amount} €</div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        inv.status === 'paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {inv.status === 'paid' ? 'Payée' : inv.status}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadInvoicePdf(inv.id, inv.invoice_number)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                    title="Télécharger PDF"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
