export type Role =
  | 'OWNER'
  | 'ADMIN'
  | 'CASHIER'
  | 'WAITER'
  | 'KITCHEN'
  | 'DELIVERY_DRIVER'
  | 'SUPER_ADMIN';

export type PlanId = 'starter' | 'pro' | 'enterprise';

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number;
  maxUsers: number; // 9999 = illimité
  maxTables: number;
  features: string[];
  highlights: string[];
  recommended?: boolean;
}

export const PLANS: Record<PlanId, SubscriptionPlan> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    tagline: 'Idéal pour food-trucks, snacks et petits cafés',
    priceMonthly: 39,
    maxUsers: 5,
    maxTables: 15,
    features: ['pos', 'menu', 'tables', 'kds', 'payments', 'stats_daily'],
    highlights: [
      'Jusqu’à 5 utilisateurs actifs',
      'Jusqu’à 15 tables en salle',
      'Prise de commande POS & Écran Cuisine (KDS)',
      'Gestion des menus & encaissements',
      'Statistiques du jour en temps réel',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Parfait pour restaurants, brasseries et fast-foods actifs',
    priceMonthly: 89,
    maxUsers: 15,
    maxTables: 60,
    recommended: true,
    features: [
      'pos',
      'menu',
      'tables',
      'kds',
      'payments',
      'stats_daily',
      'reservations',
      'takeaway_delivery',
      'deliveries_gps',
      'inventory',
      'suppliers',
      'stats_weekly_monthly',
    ],
    highlights: [
      'Jusqu’à 15 utilisateurs actifs',
      'Jusqu’à 60 tables + Réservations',
      'Livraisons avec livreurs & suivi GPS temps réel',
      'Gestion des stocks & alertes de rupture',
      'Fournisseurs & bons d’approvisionnement',
      'Statistiques quotidiennes, hebdomadaires & mensuelles',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Pour groupes, grands restaurants et opérations intensives',
    priceMonthly: 179,
    maxUsers: 9999,
    maxTables: 9999,
    features: [
      'pos',
      'menu',
      'tables',
      'kds',
      'payments',
      'stats_daily',
      'reservations',
      'takeaway_delivery',
      'deliveries_gps',
      'inventory',
      'suppliers',
      'stats_weekly_monthly',
      'reports',
      'profit_analytics',
      'priority_support',
    ],
    highlights: [
      'Utilisateurs & tables illimités',
      'Tout le forfait Pro + Suivi GPS inclus',
      'Rapports de performance avancés (CSV & Impression)',
      'Analyse détaillée des marges & bénéfices',
      'Support prioritaire 7j/7 & SLA 99,9%',
    ],
  },
};

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Propriétaire',
  ADMIN: 'Administrateur',
  CASHIER: 'Caissier',
  WAITER: 'Serveur',
  KITCHEN: 'Responsable de cuisine',
  DELIVERY_DRIVER: 'Livreur',
  SUPER_ADMIN: 'Super Admin Plateforme',
};

export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  OWNER: [
    'dashboard',
    'pos',
    'kds',
    'tables',
    'reservations',
    'menu',
    'orders',
    'deliveries',
    'payments',
    'inventory',
    'suppliers',
    'employees',
    'stats',
    'reports',
    'audit',
    'subscription',
    'settings',
  ],
  ADMIN: [
    'dashboard',
    'pos',
    'kds',
    'tables',
    'reservations',
    'menu',
    'orders',
    'deliveries',
    'payments',
    'inventory',
    'suppliers',
    'employees',
    'stats',
    'reports',
    'audit',
    'settings',
  ],
  CASHIER: ['dashboard', 'pos', 'tables', 'orders', 'deliveries', 'payments', 'stats'],
  WAITER: ['dashboard', 'pos', 'kds', 'tables', 'reservations', 'orders'],
  KITCHEN: ['kds', 'orders', 'inventory', 'menu'],
  DELIVERY_DRIVER: ['driver_portal'],
  SUPER_ADMIN: ['super_admin'],
};

export function hasRolePermission(role: Role, perm: string): boolean {
  return ROLE_PERMISSIONS[role]?.includes(perm) ?? false;
}

export function planHasFeature(planId: PlanId, feature: string, dynamicPlans?: Record<PlanId, SubscriptionPlan>): boolean {
  const source = dynamicPlans ?? PLANS;
  return source[planId]?.features.includes(feature) ?? false;
}
