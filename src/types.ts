export type Role = 'OWNER' | 'ADMIN' | 'CASHIER' | 'WAITER' | 'KITCHEN';
export type PlanId = 'starter' | 'pro' | 'enterprise';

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
  address?: string;
  phone?: string;
  email?: string;
  currency: string;
  tax_rate: number;
  plan_id: PlanId;
  subscription_status: string;
  billing_cycle_start?: string;
  billing_cycle_end?: string;
}

export interface AuthUser {
  id: string;
  tenantId: string;
  name: string;
  email?: string;
  role: Role;
  pin_code?: string;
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
  order_status?: string | null;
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
  kitchen_status: 'pending' | 'preparing' | 'ready' | 'served';
  created_at: string;
}

export interface Payment {
  id: string;
  order_id: string;
  invoice_number: string;
  method: 'card' | 'cash' | 'meal_voucher' | 'transfer' | 'mixed';
  amount: number;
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
  status: 'draft' | 'sent_to_kitchen' | 'preparing' | 'ready' | 'served' | 'paid' | 'cancelled';
  payment_status: 'unpaid' | 'paid' | 'partial';
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  tip_amount: number;
  total_amount: number;
  total_cost: number;
  notes: string;
  waiter_name: string;
  created_at: string;
  sent_at?: string;
  ready_at?: string;
  paid_at?: string;
  items: OrderItem[];
  payment?: Payment | null;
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
  pin_code: string;
  role: Role;
  phone: string;
  hourly_rate: number;
  active: number;
  created_at: string;
}
