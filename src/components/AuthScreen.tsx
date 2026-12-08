import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChefHat,
  Coins,
  CreditCard,
  KeyRound,
  Lock,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { api, setStoredToken } from '../api';
import type { AuthUser, CurrencyInfo, PlanId, Role, SubscriptionPlan, Tenant } from '../types';
import { ROLE_BADGE_CLASSES, ROLE_LABELS } from '../utils/format';

interface DemoTenant {
  id: string;
  name: string;
  slug: string;
  type: string;
  country: string;
  currency: string;
  address: string;
  plan_id: PlanId;
  planName: string;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: Role;
  }>;
}

interface AuthScreenProps {
  onAuthenticated: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [tab, setTab] = useState<'demo' | 'login' | 'register'>('demo');
  const [demoTenants, setDemoTenants] = useState<DemoTenant[]>([]);
  const [demoAvailable, setDemoAvailable] = useState(true);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyInfo[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login standard
  const [email, setEmail] = useState('claire@bistrot-lumiere.fr');
  const [password, setPassword] = useState('demo1234');

  // Register nouveau restaurant SaaS
  const [restaurantName, setRestaurantName] = useState('');
  const [restType, setRestType] = useState('restaurant');
  const [country, setCountry] = useState('CI');
  const [currency, setCurrency] = useState('XOF');
  const [currencySearch, setCurrencySearch] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [planId, setPlanId] = useState<PlanId>('pro');

  useEffect(() => {
    api<{ currencies: CurrencyInfo[] }>('/auth/currencies')
      .then((r) => setCurrencies(r.currencies))
      .catch(() => {});

    api<{ tenants: DemoTenant[]; plans: SubscriptionPlan[] }>('/auth/demo-tenants')
      .then((res) => {
        setDemoTenants(res.tenants);
        setPlans(res.plans);
        if (res.tenants.length > 0) setSelectedTenantId(res.tenants[0].id);
      })
      .catch(() => {
        setDemoAvailable(false);
        setTab('login');
      });
  }, []);

  const filteredCurrencies = useMemo(() => {
    const q = currencySearch.trim().toLowerCase();
    if (!q) return currencies;
    return currencies.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q)
    );
  }, [currencies, currencySearch]);

  const currentDemoTenant = demoTenants.find((t) => t.id === selectedTenantId) || demoTenants[0];

  const handleQuickDemoLogin = async (tenantId: string, userId: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ token: string; user: AuthUser; tenant: Tenant }>('/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ tenantId, userId }),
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

  const handleSuperAdminDemo = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ token: string }>('/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ tenantId: 'platform', userId: 'u-superadmin' }),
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
          country,
          currency,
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

  const handleCountryChange = (code: string) => {
    setCountry(code);
    const matched = currencies.find((c) => c.countries.includes(code));
    if (matched) setCurrency(matched.code);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-orange-950 text-white flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto w-full">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-orange-500/15 border border-orange-400/30 mb-4">
            <UtensilsCrossed className="w-6 h-6 text-orange-400" />
            <span className="font-bold text-lg tracking-tight text-orange-100">RestoFlow SaaS</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-orange-500 text-white font-medium">
              Multi-Tenant • Multidevise • GPS
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Pilotez votre restaurant en plein service
          </h1>
          <p className="mt-2 text-slate-300 text-sm sm:text-base max-w-2xl mx-auto">
            Caisse tactile, cuisine KDS temps réel, livraisons géolocalisées type Gozem, multidevise
            (XOF, XAF, EUR, USD...), stocks, fournisseurs et abonnements SaaS.
          </p>
        </div>

        <div className="bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200/80">
          <div className="flex flex-wrap border-b border-slate-200 bg-slate-50">
            {demoAvailable && (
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
            )}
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

            {tab === 'demo' && demoAvailable && (
              <div className="space-y-6">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Choisissez un établissement (données & devise isolées)
                  </label>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSuperAdminDemo}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4 text-orange-400" />
                    Portail Super Admin SaaS
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                          <p className="text-xs text-slate-500 mt-1">{t.address}</p>
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                              {t.planName}
                            </span>
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              {t.currency}
                            </span>
                          </div>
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

                {currentDemoTenant && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                      2. Connectez-vous avec un profil métier (dont Livreur GPS)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {currentDemoTenant.users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          disabled={loading}
                          onClick={() => handleQuickDemoLogin(currentDemoTenant.id, u.id)}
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
                            <span className="text-[11px] text-slate-400 group-hover:text-orange-600 font-semibold">
                              Démo sécurisée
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
                      placeholder="Ex: Maquis Le Prestige"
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
                      <option value="bar">Bar / Lounge / Café</option>
                      <option value="bistro">Bistrot / Maquis / Traiteur</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Pays</label>
                    <select
                      value={country}
                      onChange={(e) => handleCountryChange(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none bg-white"
                    >
                      <option value="CI">Côte d’Ivoire (suggestion XOF)</option>
                      <option value="SN">Sénégal (suggestion XOF)</option>
                      <option value="BJ">Bénin (suggestion XOF)</option>
                      <option value="TG">Togo (suggestion XOF)</option>
                      <option value="CM">Cameroun (suggestion XAF)</option>
                      <option value="GA">Gabon (suggestion XAF)</option>
                      <option value="NG">Nigeria (suggestion NGN)</option>
                      <option value="GH">Ghana (suggestion GHS)</option>
                      <option value="MA">Maroc (suggestion MAD)</option>
                      <option value="FR">France (suggestion EUR)</option>
                      <option value="US">États-Unis (suggestion USD)</option>
                      <option value="GB">Royaume-Uni (suggestion GBP)</option>
                      <option value="CA">Canada (suggestion CAD)</option>
                      <option value="CH">Suisse (suggestion CHF)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                      <Coins className="w-4 h-4 text-orange-600" />
                      Devise commerciale de l’établissement *
                    </label>
                    <div className="space-y-1.5">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={currencySearch}
                          onChange={(e) => setCurrencySearch(e.target.value)}
                          placeholder="Rechercher devise (XOF, EUR, USD...)"
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none focus:border-orange-500"
                        />
                      </div>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none bg-white font-semibold text-sm"
                      >
                        {filteredCurrencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} — {c.name} ({c.symbol})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Nom du propriétaire *</label>
                    <input
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Ex: Koffi Mensah"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Téléphone</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+225 07 00 00 00"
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
                      placeholder="contact@monresto.com"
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
                      placeholder="Quartier, rue, ville"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    Forfait mensuel SaaS (14 jours d’essai inclus, facturation plateforme en EUR)
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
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

        <div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Isolation multi-tenant & sessions révocables
          </span>
          <span className="flex items-center gap-1.5">
            <ChefHat className="w-4 h-4 text-orange-400" /> KDS & GPS Socket.IO temps réel
          </span>
          <span className="flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-blue-400" /> Multidevise ISO 4217 & Factures PDF
          </span>
        </div>
      </div>
    </div>
  );
};
