export type Role =
  | 'OWNER'
  | 'ADMIN'
  | 'CASHIER'
  | 'WAITER'
  | 'KITCHEN'
  | 'DELIVERY_DRIVER'
  | 'SUPER_ADMIN';

export type PlanId = 'starter' | 'pro' | 'enterprise';

export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  countries: string[];
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number;
  maxUsers: number;
  maxTables: number;
  features: string[];
  highlights: string[];
  recommended?: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  type: string;
  country?: string;
  address?: string;
  phone?: string;
  email?: string;
  currency: string;
  tax_rate: number;
  plan_id: PlanId;
  subscription_status: string;
  billing_cycle_start?: string;
  billing_cycle_end?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface AuthUser {
  id: string;
  tenantId: string;
  name: string;
  email?: string;
  role: Role;
  isSuperAdmin?: boolean;
}

export interface SessionInfo {
  user: AuthUser;
  tenant: Tenant;
  plan: SubscriptionPlan;
  permissions: string[];
  usage: {
    activeUsers: number;
    maxUsers: number;
    tables: number;
    maxTables: number;
    lowStockAlerts: number;
    pendingDeliveries?: number;
  };
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  color: string;
  icon: string;
  sort_order: number;
  active: number;
}

export interface ProductOption {
  name: string;
  price_delta: number;
}

export interface Product {
  id: string;
  tenant_id: string;
  category_id: string;
  name: string;
  description: string;
  price: number;
  cost_price: number;
  tax_rate: number;
  prep_time_min: number;
  station: 'cuisine' | 'bar' | 'froid' | 'comptoir';
  available: number;
  allergens: string;
  variants_json?: string;
  addons_json?: string;
}

export interface TableItem {
  id: string;
  tenant_id: string;
  name: string;
  zone: string;
  capacity: number;
  status: 'free' | 'occupied' | 'reserved' | 'cleaning';
  current_order_id: string | null;
  order_number?: string | null;
  order_total?: number | null;
  order_currency?: string | null;
  order_status?: string | null;
  order_created_at?: string | null;
}

export interface Reservation {
  id: string;
  tenant_id: string;
  table_id: string | null;
  table_name?: string | null;
  table_zone?: string | null;
  customer_name: string;
  customer_phone: string;
  party_size: number;
  reserved_at: string;
  status: 'confirmed' | 'seated' | 'completed' | 'cancelled';
  notes: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  station: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  tax_rate: number;
  notes: string;
  variant_name?: string;
  addons_json?: string;
  kitchen_status: 'pending' | 'preparing' | 'ready' | 'served';
  created_at: string;
}

export interface Payment {
  id: string;
  order_id: string;
  invoice_number: string;
  method: 'card' | 'cash' | 'meal_voucher' | 'transfer' | 'mixed' | 'refund';
  amount: number;
  currency?: string;
  status?: string;
  tip_amount: number;
  cash_received: number;
  change_given: number;
  cashier_name: string;
  created_at: string;
  order_number?: string;
  order_type?: string;
  table_name?: string;
  customer_name?: string;
  subtotal?: number;
  tax_amount?: number;
  discount_amount?: number;
}

export interface DeliveryRecord {
  id: string;
  tenant_id: string;
  order_id: string;
  order_number?: string;
  customer_name?: string;
  customer_phone?: string;
  total_amount?: number;
  currency: string;
  order_status?: string;
  driver_id: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  driver_vehicle?: string | null;
  driver_photo?: string | null;
  driver_lat?: number | null;
  driver_lng?: number | null;
  driver_location_at?: string | null;
  tracking_token: string;
  status:
    | 'pending'
    | 'assigned'
    | 'accepted'
    | 'preparing'
    | 'ready_for_pickup'
    | 'picked_up'
    | 'in_transit'
    | 'arrived'
    | 'delivered'
    | 'failed'
    | 'cancelled';
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_address: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  distance_km: number | null;
  delivery_fee: number;
  estimated_minutes: number | null;
  incident_reason?: string;
  incident_notes?: string;
  created_at: string;
  updated_at: string;
  events?: Array<{ id: string; status: string; actor_name: string; note: string; created_at: string }>;
  trail?: Array<{ lat: number; lng: number; accuracy: number | null; recorded_at: string }>;
}

export interface DeliveryDriver {
  id: string;
  tenant_id: string;
  user_id: string;
  name: string;
  phone: string;
  email: string;
  photo_url: string;
  vehicle_type: 'moto' | 'velo' | 'voiture' | 'scooter' | 'pied';
  plate_number: string;
  available: number;
  active: number;
  current_lat: number | null;
  current_lng: number | null;
  last_location_at: string | null;
  delivered_count?: number;
  active_count?: number;
}

export interface DeliveryZone {
  id: string;
  name: string;
  base_fee: number;
  per_km_fee: number;
  max_distance_km: number;
  min_order_amount: number;
  active: number;
}

export interface Order {
  id: string;
  tenant_id: string;
  order_number: string;
  type: 'dine_in' | 'takeaway' | 'delivery';
  table_id: string | null;
  table_name: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_fee: number;
  currency?: string;
  tracking_token?: string | null;
  status: 'draft' | 'sent_to_kitchen' | 'preparing' | 'ready' | 'served' | 'paid' | 'cancelled';
  payment_status: 'unpaid' | 'paid' | 'partial';
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  tip_amount: number;
  total_amount: number;
  refunded_amount?: number;
  refund_reason?: string;
  total_cost: number;
  notes: string;
  waiter_name: string;
  created_at: string;
  sent_at?: string;
  ready_at?: string;
  paid_at?: string;
  items: OrderItem[];
  payment?: Payment | null;
  payments?: Payment[];
  delivery?: DeliveryRecord | null;
}

export interface Ingredient {
  id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  min_stock: number;
  unit_cost: number;
  supplier_id: string | null;
  supplier_name?: string | null;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  type: 'in' | 'out' | 'adjustment' | 'waste';
  quantity: number;
  reason: string;
  user_name: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  address: string;
  category: string;
  lead_time_days: number;
  notes: string;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  status: 'draft' | 'ordered' | 'received' | 'cancelled';
  total_amount: number;
  currency?: string;
  expected_date: string;
  received_at: string | null;
  notes: string;
  created_at: string;
  items: Array<{
    id: string;
    ingredient_id: string;
    ingredient_name: string;
    quantity: number;
    unit: string;
    unit_cost: number;
    line_total: number;
  }>;
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string;
  hourly_rate: number;
  active: number;
  created_at: string;
}

export interface AuditLog {
  id: string;
  tenant_id: string;
  user_id: string;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  ip_address: string;
  created_at: string;
}
