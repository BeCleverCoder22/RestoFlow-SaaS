import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';

export function validateBody<T>(schema: z.ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        error: firstIssue ? `${firstIssue.path.join('.') || 'champ'}: ${firstIssue.message}` : 'Données invalides',
        details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export const registerTenantSchema = z.object({
  restaurantName: z.string().trim().min(2, 'Nom établissement trop court').max(120),
  type: z.enum(['restaurant', 'fast_food', 'bar', 'bistro']).default('restaurant'),
  country: z.string().trim().min(2).max(4).default('FR'),
  currency: z.string().trim().length(3).default('EUR'),
  address: z.string().trim().max(250).default(''),
  phone: z.string().trim().max(40).default(''),
  ownerName: z.string().trim().min(2, 'Nom propriétaire requis').max(100),
  email: z.string().trim().email('Email invalide'),
  password: z.string().min(6, 'Mot de passe minimum 6 caractères').max(128),
  pinCode: z.string().regex(/^\d{4}$/, 'Code PIN à 4 chiffres requis').optional(),
  planId: z.enum(['starter', 'pro', 'enterprise']).default('pro'),
  seedStarterMenu: z.boolean().default(true),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Email invalide'),
  password: z.string().min(1, 'Mot de passe requis'),
  tenantId: z.string().trim().optional(),
  tenantSlug: z.string().trim().optional(),
});

export const pinLoginSchema = z.object({
  tenantId: z.string().trim().min(1, 'Établissement requis'),
  userId: z.string().trim().optional(),
  pinCode: z.string().regex(/^\d{4}$/, 'Le code PIN doit contenir 4 chiffres'),
});

export const createOrderSchema = z.object({
  type: z.enum(['dine_in', 'takeaway', 'delivery']).default('dine_in'),
  table_id: z.string().nullable().optional(),
  customer_name: z.string().trim().max(120).default(''),
  customer_phone: z.string().trim().max(40).default(''),
  delivery_address: z.string().trim().max(300).default(''),
  delivery_lat: z.number().min(-90).max(90).nullable().optional(),
  delivery_lng: z.number().min(-180).max(180).nullable().optional(),
  delivery_zone_id: z.string().nullable().optional(),
  delivery_fee: z.number().min(0).max(100000).default(0),
  discount_amount: z.number().min(0).default(0),
  notes: z.string().trim().max(500).default(''),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        quantity: z.number().int().min(1).max(200).default(1),
        notes: z.string().trim().max(250).default(''),
        variant_name: z.string().trim().max(80).default(''),
        addons: z
          .array(z.object({ name: z.string().min(1), price_delta: z.number().min(0) }))
          .default([]),
      })
    )
    .min(1, 'Au moins un produit est requis'),
});

export const payOrderSchema = z.object({
  method: z.enum(['card', 'cash', 'meal_voucher', 'transfer', 'mixed']).default('card'),
  tip_amount: z.number().min(0).default(0),
  discount_amount: z.number().min(0).default(0),
  cash_received: z.number().min(0).default(0),
  splits: z
    .array(
      z.object({
        method: z.enum(['card', 'cash', 'meal_voucher', 'transfer']),
        amount: z.number().positive(),
        cash_received: z.number().min(0).optional(),
      })
    )
    .optional(),
});

export const refundOrderSchema = z.object({
  amount: z.number().positive('Montant positif requis'),
  reason: z.string().trim().min(3, 'Motif de remboursement requis').max(300),
});

export const createDriverSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(40),
  email: z.string().trim().email('Email invalide'),
  password: z.string().min(6).max(128).default('driver1234'),
  pin_code: z.string().regex(/^\d{4}$/).optional(),
  vehicle_type: z.enum(['moto', 'velo', 'voiture', 'scooter', 'pied']).default('moto'),
  plate_number: z.string().trim().max(30).default(''),
  photo_url: z.string().trim().max(500).default(''),
});

export const gpsUpdateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(10000).optional(),
  deliveryId: z.string().min(1).optional(),
});
