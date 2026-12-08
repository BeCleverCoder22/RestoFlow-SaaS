import type { Role } from '../types';

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'JPY', 'GNF', 'RWF', 'UGX']);

export function getCurrencyDecimals(currency = 'EUR'): number {
  return ZERO_DECIMAL_CURRENCIES.has(String(currency).toUpperCase()) ? 0 : 2;
}

export function formatMoney(amount: number, currency = 'EUR'): string {
  const code = String(currency || 'EUR').toUpperCase();
  const decimals = getCurrencyDecimals(code);
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(amount || 0);
  } catch {
    return `${(amount || 0).toFixed(decimals)} ${code}`;
  }
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function minutesSince(iso?: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Propriétaire',
  ADMIN: 'Administrateur',
  CASHIER: 'Caissier',
  WAITER: 'Serveur',
  KITCHEN: 'Responsable cuisine',
  DELIVERY_DRIVER: 'Livreur',
  SUPER_ADMIN: 'Super Admin',
};

export const ROLE_BADGE_CLASSES: Record<Role, string> = {
  OWNER: 'bg-purple-100 text-purple-800 border-purple-200',
  ADMIN: 'bg-blue-100 text-blue-800 border-blue-200',
  CASHIER: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  WAITER: 'bg-amber-100 text-amber-800 border-amber-200',
  KITCHEN: 'bg-orange-100 text-orange-800 border-orange-200',
  DELIVERY_DRIVER: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  SUPER_ADMIN: 'bg-slate-900 text-white border-slate-700',
};

export const ORDER_STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700' },
  sent_to_kitchen: { label: 'Envoyée cuisine', cls: 'bg-amber-100 text-amber-800' },
  preparing: { label: 'En préparation', cls: 'bg-blue-100 text-blue-800' },
  ready: { label: 'Prête à servir', cls: 'bg-emerald-100 text-emerald-800' },
  served: { label: 'Servie', cls: 'bg-indigo-100 text-indigo-800' },
  paid: { label: 'Encaissée', cls: 'bg-slate-200 text-slate-800' },
  cancelled: { label: 'Annulée', cls: 'bg-rose-100 text-rose-800' },
};

export const DELIVERY_STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: 'À attribuer', cls: 'bg-amber-100 text-amber-800' },
  assigned: { label: 'Attribuée', cls: 'bg-blue-100 text-blue-800' },
  accepted: { label: 'Acceptée', cls: 'bg-indigo-100 text-indigo-800' },
  preparing: { label: 'En préparation', cls: 'bg-sky-100 text-sky-800' },
  ready_for_pickup: { label: 'Prête à récupérer', cls: 'bg-teal-100 text-teal-800' },
  picked_up: { label: 'Récupérée', cls: 'bg-cyan-100 text-cyan-800' },
  in_transit: { label: 'En route', cls: 'bg-orange-100 text-orange-800' },
  arrived: { label: 'Arrivée', cls: 'bg-purple-100 text-purple-800' },
  delivered: { label: 'Livrée', cls: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Incident / Échec', cls: 'bg-rose-100 text-rose-800' },
  cancelled: { label: 'Annulée', cls: 'bg-slate-200 text-slate-700' },
};

export const ORDER_TYPE_LABELS: Record<string, string> = {
  dine_in: 'Sur place',
  takeaway: 'À emporter',
  delivery: 'Livraison',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  card: 'Carte bancaire',
  cash: 'Espèces',
  meal_voucher: 'Titres-restaurant',
  transfer: 'Virement / Mobile',
  mixed: 'Mixte',
  refund: 'Remboursement',
};
