import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CreditCard, DollarSign, Search, ShieldCheck, Users } from 'lucide-react';
import { api } from '../api';
import type { AuditLog, PlanId, SubscriptionPlan } from '../types';
import { formatDateTime } from '../utils/format';

interface SuperAdminOverview {
  kpis: {
    totalTenants: number;
    activeCount: number;
    trialingCount: number;
    pastDueCount: number;
    suspendedCount: number;
    mrrEur: number;
  };
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    type: string;
    country: string;
    currency: string;
    plan_id: PlanId;
    subscription_status: string;
    users_count: number;
    orders_count: number;
    created_at: string;
  }>;
  plans: SubscriptionPlan[];
  invoices: Array<{
    id: string;
    tenant_name: string;
    plan_id: string;
    amount: number;
    currency: string;
    status: string;
    provider: string;
    invoice_number: string;
    created_at: string;
  }>;
  auditLogs: AuditLog[];
}

export const SuperAdminView: React.FC = () => {
  const [data, setData] = useState<SuperAdminOverview | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'tenants' | 'plans' | 'invoices' | 'audit'>('tenants');

  const load = useCallback(async () => {
    const res = await api<SuperAdminOverview>('/super-admin/overview');
    setData(res);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const updateTenantStatus = async (tenantId: string, status: string) => {
    await api(`/super-admin/tenants/${tenantId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await load();
  };

  const updateTenantPlan = async (tenantId: string, planId: PlanId) => {
    await api(`/super-admin/tenants/${tenantId}/plan`, {
      method: 'PATCH',
      body: JSON.stringify({ planId }),
    });
    await load();
  };

  const updatePlanPricing = async (p: SubscriptionPlan, priceMonthly: number, maxUsers: number) => {
    await api(`/super-admin/plans/${p.id}`, {
      method: 'PUT',
      body: JSON.stringify({ priceMonthly, maxUsers }),
    });
    await load();
  };

  if (!data) return <div className="p-8 text-slate-500">Chargement de l’administration globale...</div>;

  const filteredTenants = search.trim()
    ? data.tenants.filter(
        (t) =>
          t.name.toLowerCase().includes(search.toLowerCase()) ||
          t.slug.toLowerCase().includes(search.toLowerCase()) ||
          t.country.toLowerCase().includes(search.toLowerCase())
      )
    : data.tenants;

  return (
    <div className="space-y-6">
      <div className="bg-slate-950 text-white p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase text-orange-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> Portail Super Admin Plateforme
          </span>
          <h2 className="text-2xl font-extrabold mt-1">Administration Globale RestoFlow SaaS</h2>
        </div>
        <div className="inline-flex bg-slate-900 p-1 rounded-xl flex-wrap">
          {[
            { id: 'tenants', label: 'Établissements' },
            { id: 'plans', label: 'Forfaits' },
            { id: 'invoices', label: 'Factures SaaS' },
            { id: 'audit', label: 'Audit global' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold ${
                tab === t.id ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPIs Plateforme */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5" /> Établissements
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">{data.kpis.totalTenants}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5 text-emerald-600" /> MRR Actif (EUR)
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{data.kpis.mrrEur} €</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs font-semibold text-slate-500">Actifs / Essai</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {data.kpis.activeCount} / {data.kpis.trialingCount}
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs font-semibold text-slate-500">Impayés (past_due)</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">{data.kpis.pastDueCount}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs font-semibold text-slate-500">Suspendus</div>
          <div className="text-2xl font-extrabold text-rose-600 mt-1">{data.kpis.suspendedCount}</div>
        </div>
      </div>

      {tab === 'tenants' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher établissement, slug, pays..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Établissement</th>
                    <th className="py-3 px-4">Pays / Devise</th>
                    <th className="py-3 px-4">Activité</th>
                    <th className="py-3 px-4">Forfait</th>
                    <th className="py-3 px-4">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTenants.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{t.name}</div>
                        <div className="text-xs text-slate-500">{t.slug}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-bold">
                        {t.country} • <span className="text-orange-600">{t.currency}</span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <Users className="w-3.5 h-3.5 inline mr-1" />
                        {t.users_count} util. • {t.orders_count} cmds
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={t.plan_id}
                          onChange={(e) => updateTenantPlan(t.id, e.target.value as PlanId)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                        >
                          <option value="starter">Starter</option>
                          <option value="pro">Pro</option>
                          <option value="enterprise">Enterprise</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={t.subscription_status}
                          onChange={(e) => updateTenantStatus(t.id, e.target.value)}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
                            t.subscription_status === 'active'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : t.subscription_status === 'suspended'
                              ? 'bg-rose-50 border-rose-300 text-rose-800'
                              : 'bg-amber-50 border-amber-300 text-amber-800'
                          }`}
                        >
                          <option value="active">Actif</option>
                          <option value="trialing">Essai</option>
                          <option value="past_due">Impayé</option>
                          <option value="suspended">Suspendu</option>
                          <option value="cancelled">Résilié</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data.plans.map((p) => (
            <div key={p.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-lg text-slate-900">{p.name}</h3>
                <CreditCard className="w-5 h-5 text-orange-600" />
              </div>
              <p className="text-xs text-slate-500">{p.tagline}</p>
              <div className="text-2xl font-extrabold text-slate-900">{p.priceMonthly} €/mois</div>
              <div className="text-xs text-slate-600">
                Max utilisateurs : {p.maxUsers >= 999 ? 'Illimité' : p.maxUsers} • Max tables :{' '}
                {p.maxTables >= 999 ? 'Illimité' : p.maxTables}
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextPrice = Number(prompt(`Nouveau tarif mensuel EUR pour ${p.name}:`, String(p.priceMonthly)));
                  if (!Number.isNaN(nextPrice) && nextPrice > 0) {
                    updatePlanPricing(p, nextPrice, p.maxUsers);
                  }
                }}
                className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Modifier le tarif
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4">Facture</th>
                  <th className="py-3 px-4">Établissement</th>
                  <th className="py-3 px-4">Forfait</th>
                  <th className="py-3 px-4">Prestataire</th>
                  <th className="py-3 px-4 text-right">Montant</th>
                  <th className="py-3 px-4">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 px-4 font-bold">{inv.invoice_number}</td>
                    <td className="py-3 px-4">{inv.tenant_name}</td>
                    <td className="py-3 px-4 uppercase text-xs font-bold">{inv.plan_id}</td>
                    <td className="py-3 px-4 text-xs">{inv.provider}</td>
                    <td className="py-3 px-4 text-right font-extrabold">
                      {inv.amount} {inv.currency}
                    </td>
                    <td className="py-3 px-4 text-xs font-bold">{inv.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {data.auditLogs.map((l) => (
            <div key={l.id} className="p-3 flex items-center justify-between text-xs gap-3">
              <div>
                <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-100 mr-2">{l.action}</span>
                <strong>{l.user_name || 'Système'}</strong> • {l.tenant_id}
              </div>
              <span className="text-slate-400">{formatDateTime(l.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
