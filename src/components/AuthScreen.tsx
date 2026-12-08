import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  ChefHat,
  CreditCard,
  KeyRound,
  Lock,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { api, setStoredToken } from '../api';
import type { AuthUser, PlanId, Role, SubscriptionPlan, Tenant } from '../types';
import { ROLE_BADGE_CLASSES, ROLE_LABELS } from '../utils/format';

interface DemoTenant {
  id: string;
  name: string;
  slug: string;
  type: string;
  address: string;
  plan_id: PlanId;
  planName: string;
  users: Array<{
    id: string;
    name: string;
    email: string;
    pin_code: string;
    role: Role;
  }>;
}

interface AuthScreenProps {
  onAuthenticated: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [tab, setTab] = useState<'demo' | 'login' | 'register'>('demo');
  const [demoTenants, setDemoTenants] = useState<DemoTenant[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login standard
  const [email, setEmail] = useState('claire@bistrot-lumiere.fr');
  const [password, setPassword] = useState('demo1234');

  // Register nouveau restaurant SaaS
  const [restaurantName, setRestaurantName] = useState('');
  const [restType, setRestType] = useState('restaurant');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [planId, setPlanId] = useState<PlanId>('pro');

  useEffect(() => {
    api<{ tenants: DemoTenant[]; plans: SubscriptionPlan[] }>('/auth/demo-tenants')
      .then((res) => {
        setDemoTenants(res.tenants);
        setPlans(res.plans);
        if (res.tenants.length > 0) setSelectedTenantId(res.tenants[0].id);
      })
      .catch(() => {});
  }, []);

  const currentDemoTenant = demoTenants.find((t) => t.id === selectedTenantId) || demoTenants[0];

  const handleQuickPinLogin = async (tenantId: string, userId: string, pinCode: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ token: string; user: AuthUser; tenant: Tenant }>('/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({ tenantId, userId, pinCode }),
      });
      setStoredToken(res.token);
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(res.token);
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ token: string }>('/auth/register-tenant', {
        method: 'POST',
        body: JSON.stringify({
          restaurantName,
          type: restType,
          address,
          phone,
          ownerName,
          email: regEmail,
          password: regPassword,
          planId,
          seedStarterMenu: true,
        }),
      });
      setStoredToken(res.token);
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-orange-950 text-white flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto w-full">
        {/* Header marque */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-orange-500/15 border border-orange-400/30 mb-4">
            <UtensilsCrossed className="w-6 h-6 text-orange-400" />
            <span className="font-bold text-lg tracking-tight text-orange-100">RestoFlow SaaS</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-orange-500 text-white font-medium">
              Multi-Tenant POS & Gestion
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Pilotez votre restaurant en plein service
          </h1>
          <p className="mt-2 text-slate-300 text-sm sm:text-base max-w-2xl mx-auto">
            Caisse tactile, écran cuisine en direct, plan de salle, livraisons, stocks, fournisseurs,
            statistiques de rentabilité et abonnements mensuels — sur PC, tablette et smartphone.
          </p>
        </div>

        {/* Navigation onglets */}
        <div className="bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200/80">
          <div className="flex flex-wrap border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setTab('demo');
                setError(null);
              }}
              className={`flex-1 min-w-[160px] py-4 px-4 text-sm font-semibold flex items-center justify-center gap-2 transition ${
                tab === 'demo'
                  ? 'bg-white text-orange-600 border-b-2 border-orange-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              Accès Rapide Démo (Multi-Rôles)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`flex-1 min-w-[140px] py-4 px-4 text-sm font-semibold flex items-center justify-center gap-2 transition ${
                tab === 'login'
                  ? 'bg-white text-orange-600 border-b-2 border-orange-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              Connexion Email
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`flex-1 min-w-[180px] py-4 px-4 text-sm font-semibold flex items-center justify-center gap-2 transition ${
                tab === 'register'
                  ? 'bg-white text-orange-600 border-b-2 border-orange-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              Créer un Établissement SaaS
            </button>
          </div>

          <div className="p-6 sm:p-8">
            {error && (
              <div className="mb-6 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium">
                {error}
              </div>
            )}

            {/* TAB 1 : ACCÈS RAPIDE DÉMO MULTI-TENANT */}
            {tab === 'demo' && (
              <div className="space-y-6">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                    1. Choisissez un établissement (espace & données isolées)
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {demoTenants.map((t) => {
                      const active = currentDemoTenant?.id === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedTenantId(t.id)}
                          className={`text-left p-4 rounded-2xl border-2 transition flex items-start justify-between gap-3 ${
                            active
                              ? 'border-orange-500 bg-orange-50/70 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <Store className={`w-5 h-5 ${active ? 'text-orange-600' : 'text-slate-500'}`} />
                              <span className="font-bold text-slate-900">{t.name}</span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">{t.address || 'Établissement actif'}</p>
                            <span className="inline-block mt-2 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 text-white">
                              Forfait {t.planName}
                            </span>
                          </div>
                          {active && (
                            <span className="w-6 h-6 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
                              <Check className="w-4 h-4" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {currentDemoTenant && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                      2. Connectez-vous avec un profil métier (1 clic / PIN)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {currentDemoTenant.users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          disabled={loading}
                          onClick={() => handleQuickPinLogin(currentDemoTenant.id, u.id, u.pin_code)}
                          className="p-4 rounded-2xl border border-slate-200 hover:border-orange-400 hover:bg-orange-50/40 text-left transition group flex flex-col justify-between gap-2 bg-white shadow-xs"
                        >
                          <div className="flex items-center justify-between w-full">
                            <span
                              className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                                ROLE_BADGE_CLASSES[u.role]
                              }`}
                            >
                              {ROLE_LABELS[u.role]}
                            </span>
                            <span className="text-xs font-mono text-slate-400 group-hover:text-orange-600">
                              PIN {u.pin_code}
                            </span>
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 flex items-center gap-1.5">
                              <UserCheck className="w-4 h-4 text-slate-400 group-hover:text-orange-600" />
                              {u.name}
                            </div>
                            <div className="text-xs text-slate-500 truncate mt-0.5">{u.email}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2 : CONNEXION CLASSIQUE */}
            {tab === 'login' && (
              <form onSubmit={handleLogin} className="max-w-md mx-auto space-y-4 py-2">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">Adresse email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                    placeholder="claire@bistrot-lumiere.fr"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">Mot de passe</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                    placeholder="••••••••"
                  />
                  <p className="text-xs text-slate-500 mt-1">Mot de passe comptes démo : demo1234</p>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold shadow-lg shadow-orange-600/20 transition disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? 'Connexion...' : 'Se connecter à mon espace'}
                </button>
              </form>
            )}

            {/* TAB 3 : CRÉATION D'UN NOUVEL ÉTABLISSEMENT MULTI-TENANT */}
            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Nom de l’établissement *
                    </label>
                    <input
                      type="text"
                      required
                      value={restaurantName}
                      onChange={(e) => setRestaurantName(e.target.value)}
                      placeholder="Ex: La Table du Port"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Type d’établissement</label>
                    <select
                      value={restType}
                      onChange={(e) => setRestType(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none bg-white"
                    >
                      <option value="restaurant">Restaurant / Brasserie</option>
                      <option value="fast_food">Fast-Food / Snack</option>
                      <option value="bar">Bar / Pub / Café</option>
                      <option value="bistro">Bistrot / Traiteur</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Nom du propriétaire *</label>
                    <input
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Ex: Marie Dupont"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Téléphone</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01 23 45 67 89"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Email professionnel *</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="marie@latableduport.fr"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Mot de passe *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Minimum 6 caractères"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Adresse</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="12 Quai des Belges, Marseille"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-3">
                    Choisissez votre forfait mensuel SaaS
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {plans.map((p) => {
                      const selected = planId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPlanId(p.id)}
                          className={`text-left p-4 rounded-2xl border-2 transition flex flex-col justify-between ${
                            selected
                              ? 'border-orange-600 bg-orange-50/60 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900">{p.name}</span>
                              {p.recommended && (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-600 text-white">
                                  Populaire
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex items-baseline gap-1">
                              <span className="text-2xl font-extrabold text-slate-900">{p.priceMonthly} €</span>
                              <span className="text-xs text-slate-500">/mois</span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1">{p.tagline}</p>
                            <ul className="mt-3 space-y-1.5">
                              {p.highlights.slice(0, 4).map((h, i) => (
                                <li key={i} className="text-xs text-slate-700 flex items-start gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                  <span>{h}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold shadow-lg shadow-orange-600/20 transition flex items-center justify-center gap-2"
                >
                  <Building2 className="w-5 h-5" />
                  {loading ? 'Création de votre espace...' : 'Créer mon espace restaurant & démarrer'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Footer badges */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Isolation multi-tenant stricte
          </span>
          <span className="flex items-center gap-1.5">
            <ChefHat className="w-4 h-4 text-orange-400" /> KDS Cuisine temps réel
          </span>
          <span className="flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-blue-400" /> Facturation & Abonnements intégrés
          </span>
        </div>
      </div>
    </div>
  );
};
