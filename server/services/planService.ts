import { db } from '../db.js';
import { PLANS, type PlanId, type SubscriptionPlan } from '../plans.js';

export function getPlansMap(): Record<PlanId, SubscriptionPlan> {
  const rows = db.prepare('SELECT * FROM plan_configs').all() as Array<{
    id: PlanId;
    name: string;
    tagline: string;
    price_monthly: number;
    max_users: number;
    max_tables: number;
    features_json: string;
    highlights_json: string;
    recommended: number;
  }>;

  if (!rows || rows.length === 0) return PLANS;

  const map = { ...PLANS };
  for (const r of rows) {
    if (r.id in map) {
      map[r.id] = {
        id: r.id,
        name: r.name,
        tagline: r.tagline,
        priceMonthly: r.price_monthly,
        maxUsers: r.max_users,
        maxTables: r.max_tables,
        features: JSON.parse(r.features_json || '[]'),
        highlights: JSON.parse(r.highlights_json || '[]'),
        recommended: r.recommended === 1,
      };
    }
  }
  return map;
}

export function getPlanById(planId: PlanId): SubscriptionPlan {
  const map = getPlansMap();
  return map[planId] ?? PLANS.pro;
}
