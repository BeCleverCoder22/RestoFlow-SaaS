import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ChefHat,
  CreditCard,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  ShoppingCart,
  Store,
  Users,
  Utensils,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './api';
import type { Order, Role, SessionInfo } from './types';
import { ROLE_BADGE_CLASSES, ROLE_LABELS } from './utils/format';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { PosView } from './components/PosView';
import { KdsView } from './components/KdsView';
import { TablesReservationsView } from './components/TablesReservationsView';
import { OrdersPaymentsView } from './components/OrdersPaymentsView';
import { MenuView } from './components/MenuView';
import { InventorySuppliersView } from './components/InventorySuppliersView';
import { EmployeesView } from './components/EmployeesView';
import { ReportsView } from './components/ReportsView';
import { SubscriptionSettingsView } from './components/SubscriptionSettingsView';

function defaultTabForRole(role: Role): string {
  if (role === 'KITCHEN') return 'kds';
  if (role === 'CASHIER') return 'pos';
  if (role === 'WAITER') return 'tables';
  return 'dashboard';
}

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [checking, setChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-view contextual states
  const [posTableId, setPosTableId] = useState<string | null>(null);
  const [payOrderFromPos, setPayOrderFromPos] = useState<Order | null>(null);

  // Quick PIN switch modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Upgrade modal
  const [upgradeModalMsg, setUpgradeModalMsg] = useState<string | null>(null);

  const loadSession = useCallback(async (resetTab = false) => {
    const token = getStoredToken();
    if (!token) {
      setSession(null);
      setChecking(false);
      return;
    }
    try {
      const me = await api<SessionInfo>('/auth/me');
      setSession(me);
      if (resetTab) {
        setActiveTab(defaultTabForRole(me.user.role));
      } else {
        setActiveTab((prev) => (me.permissions.includes(prev) ? prev : defaultTabForRole(me.user.role)));
      }
    } catch {
      setStoredToken(null);
      setSession(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadSession(true);
  }, [loadSession]);

  const handleLogout = () => {
    setStoredToken(null);
    setSession(null);
  };

  const handlePinSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setPinError(null);
    try {
      const res = await api<{ token: string }>('/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({ tenantId: session.tenant.id, pinCode: pinInput }),
      });
      setStoredToken(res.token);
      setPinInput('');
      setPinModalOpen(false);
      await loadSession(true);
    } catch (err) {
      setPinError((err as Error).message);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <div className="text-center space-y-3">
          <UtensilsCrossed className="w-10 h-10 text-orange-500 mx-auto animate-pulse" />
          <p className="text-sm font-semibold text-slate-300">Chargement de RestoFlow SaaS...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen onAuthenticated={() => loadSession(true)} />;
  }

  const perms = session.permissions;
  const navItems = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, perm: 'stats' },
    { id: 'pos', label: 'Prise de commande (POS)', icon: ShoppingCart, perm: 'pos' },
    { id: 'tables', label: 'Tables & Réservations', icon: Utensils, perm: 'tables' },
    { id: 'kds', label: 'Écran Cuisine (KDS)', icon: ChefHat, perm: 'kds' },
    { id: 'orders', label: 'Commandes & Caisse', icon: Receipt, perm: 'orders' },
    { id: 'menu', label: 'Menus & Produits', icon: BookOpen, perm: 'menu' },
    {
      id: 'inventory',
      label: 'Stocks & Fournisseurs',
      icon: Package,
      perm: 'inventory',
      badge: session.usage.lowStockAlerts > 0 ? session.usage.lowStockAlerts : undefined,
    },
    { id: 'employees', label: 'Équipe & Rôles', icon: Users, perm: 'employees' },
    { id: 'reports', label: 'Rapports Performance', icon: FileSpreadsheet, perm: 'reports' },
    { id: 'subscription', label: 'Abonnement & Réglages', icon: CreditCard, perm: 'subscription' },
  ].filter((item) => perms.includes(item.perm));

  const mobileBottomItems = navItems.slice(0, 4);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col lg:flex-row">
      {/* SIDEBAR DESKTOP */}
      <aside className="hidden lg:flex lg:w-64 xl:w-72 bg-slate-950 text-slate-200 flex-col justify-between shrink-0 no-print">
        <div className="p-4 space-y-6">
          {/* Logo & Tenant */}
          <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-orange-600 text-white">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-extrabold text-white text-sm truncate">{session.tenant.name}</div>
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Forfait {session.plan.name}
                </div>
              </div>
            </div>
          </div>

          {/* Navigation */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPosTableId(null);
                    setActiveTab(item.id);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between transition ${
                    active
                      ? 'bg-orange-600 text-white shadow-md shadow-orange-600/20'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-500 text-white">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer utilisateur */}
        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="font-bold text-white text-sm truncate">{session.user.name}</div>
              <span
                className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  ROLE_BADGE_CLASSES[session.user.role]
                }`}
              >
                {ROLE_LABELS[session.user.role]}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              title="Changer d’employé (PIN)"
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300"
            >
              <KeyRound className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 text-xs font-bold flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Changer de restaurant / Quitter
          </button>
        </div>
      </aside>

      {/* TIROIR MOBILE / TABLETTE */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 lg:hidden flex">
          <div className="w-72 bg-slate-950 text-slate-200 p-4 flex flex-col justify-between h-full overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Store className="w-5 h-5 text-orange-500" />
                  <span className="font-extrabold text-white text-sm">{session.tenant.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-xl bg-slate-900 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPosTableId(null);
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between ${
                        active ? 'bg-orange-600 text-white' : 'text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-4 h-4" />
                        {item.label}
                      </span>
                      {item.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-4 py-2.5 rounded-xl bg-slate-900 text-rose-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" /> Déconnexion
            </button>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* CONTENU PRINCIPAL */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOPBAR */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-100 text-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 text-sm sm:text-base truncate">
                  {session.tenant.name}
                </span>
                <span className="hidden sm:inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                  {session.plan.name}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 lg:hidden">
                {session.user.name} • {ROLE_LABELS[session.user.role]}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {session.usage.lowStockAlerts > 0 && perms.includes('inventory') && (
              <button
                type="button"
                onClick={() => setActiveTab('inventory')}
                className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{session.usage.lowStockAlerts} alerte(s) stock</span>
                <span className="sm:hidden">{session.usage.lowStockAlerts}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-orange-600" />
              <span className="hidden sm:inline">Switch PIN</span>
            </button>
          </div>
        </header>

        {/* ZONE VUE ACTIVE */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-6 overflow-x-hidden">
          {activeTab === 'dashboard' && (
            <DashboardView currency={session.tenant.currency} onNavigate={(t) => setActiveTab(t)} />
          )}

          {activeTab === 'pos' && (
            <PosView
              currency={session.tenant.currency}
              canPay={perms.includes('payments')}
              preselectedTableId={posTableId}
              onOrderCreatedOrUpdated={(order, openPay) => {
                loadSession(false);
                if (openPay && order) {
                  setPayOrderFromPos(order);
                  setActiveTab('orders');
                }
              }}
              onRequireUpgrade={(msg) => setUpgradeModalMsg(msg)}
            />
          )}

          {activeTab === 'tables' && (
            <TablesReservationsView
              currency={session.tenant.currency}
              canManageTables={perms.includes('tables')}
              canViewReservations={perms.includes('reservations')}
              onOpenTableInPos={(tid) => {
                setPosTableId(tid);
                setActiveTab('pos');
              }}
              onRequireUpgrade={(msg) => setUpgradeModalMsg(msg)}
            />
          )}

          {activeTab === 'kds' && <KdsView />}

          {activeTab === 'orders' && (
            <OrdersPaymentsView
              tenant={session.tenant}
              canPay={perms.includes('payments')}
              initialPayOrder={payOrderFromPos}
              onClearInitialPayOrder={() => setPayOrderFromPos(null)}
            />
          )}

          {activeTab === 'menu' && <MenuView currency={session.tenant.currency} />}

          {activeTab === 'inventory' && (
            <InventorySuppliersView
              currency={session.tenant.currency}
              canViewSuppliers={perms.includes('suppliers')}
              onRequireUpgrade={(msg) => setUpgradeModalMsg(msg)}
            />
          )}

          {activeTab === 'employees' && (
            <EmployeesView
              currency={session.tenant.currency}
              onRequireUpgrade={(msg) => setUpgradeModalMsg(msg)}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              currency={session.tenant.currency}
              onRequireUpgrade={(msg) => setUpgradeModalMsg(msg)}
            />
          )}

          {activeTab === 'subscription' && (
            <SubscriptionSettingsView onUpdated={() => loadSession(false)} />
          )}
        </main>

        {/* BARRE INFÉRIEURE MOBILE / TABLETTE */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 grid grid-cols-4 py-1.5 px-2 no-print">
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setPosTableId(null);
                  setActiveTab(item.id);
                }}
                className={`py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-bold ${
                  active ? 'text-orange-600' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-full px-1">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* MODAL SWITCH PIN RAPIDE */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">Changement rapide par PIN</h3>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Saisissez le code PIN à 4 chiffres de l’employé (ex. démo : 1111 Propriétaire, 2222 Admin, 3333
              Caissier, 4444 Serveur, 5555 Cuisine).
            </p>
            {pinError && (
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">{pinError}</div>
            )}
            <form onSubmit={handlePinSwitch} className="space-y-3">
              <input
                type="password"
                maxLength={4}
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••"
                className="w-full text-center text-2xl tracking-[0.6em] font-mono py-3 rounded-2xl border-2 border-slate-300 focus:border-orange-500 outline-none"
              />
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm"
              >
                Basculer sur ce profil
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL UPGRADE FORFAIT SAAS */}
      {upgradeModalMsg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <BarChart3 className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-extrabold text-slate-900">Forfait supérieur requis</h3>
            <p className="text-sm text-slate-600">{upgradeModalMsg}</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUpgradeModalMsg(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Fermer
              </button>
              {perms.includes('subscription') && (
                <button
                  type="button"
                  onClick={() => {
                    setUpgradeModalMsg(null);
                    setActiveTab('subscription');
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 text-white font-bold text-sm"
                >
                  Voir les forfaits
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
