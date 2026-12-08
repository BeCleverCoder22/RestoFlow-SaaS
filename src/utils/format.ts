import type { Role } from '../types';

export function formatMoney(amount: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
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
};

export const ROLE_BADGE_CLASSES: Record<Role, string> = {
  OWNER: 'bg-purple-100 text-purple-800 border-purple-200',
  ADMIN: 'bg-blue-100 text-blue-800 border-blue-200',
  CASHIER: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  WAITER: 'bg-amber-100 text-amber-800 border-amber-200',
  KITCHEN: 'bg-orange-100 text-orange-800 border-orange-200',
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
};
