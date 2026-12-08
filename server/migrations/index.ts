import { db, withTransaction } from '../db.js';
import { hashSecret } from '../security.js';
import { PLANS } from '../plans.js';

interface Migration {
  version: number;
  name: string;
  up: () => void;
}

function hasColumn(table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(table: string, column: string, definition: string): void {
  if (!hasColumn(table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const migrations: Migration[] = [
  {
    version: 1,
    name: 'security_sessions_audit_and_historical_currency',
    up: () => {
      // Extensions table users (PIN haché, verrouillage brute-force, reset MDP, super admin)
      addColumnIfMissing('users', 'pin_hash', `TEXT NOT NULL DEFAULT ''`);
      addColumnIfMissing('users', 'failed_login_attempts', `INTEGER NOT NULL DEFAULT 0`);
      addColumnIfMissing('users', 'locked_until', `TEXT`);
      addColumnIfMissing('users', 'reset_token_hash', `TEXT`);
      addColumnIfMissing('users', 'reset_token_expires', `TEXT`);
      addColumnIfMissing('users', 'is_super_admin', `INTEGER NOT NULL DEFAULT 0`);

      // Migration sécurisée des anciens PIN en clair vers scrypt pin_hash
      const legacyUsers = db
        .prepare(`SELECT id, pin_code, pin_hash FROM users WHERE (pin_hash = '' OR pin_hash IS NULL) AND pin_code IS NOT NULL AND pin_code != '****'`)
        .all() as Array<{ id: string; pin_code: string; pin_hash: string }>;
      for (const u of legacyUsers) {
        const hashed = hashSecret(String(u.pin_code));
        db.prepare(`UPDATE users SET pin_hash = ?, pin_code = '****' WHERE id = ?`).run(hashed, u.id);
      }

      // Extensions tenants (pays, période d'essai, géolocalisation restaurant)
      addColumnIfMissing('tenants', 'country', `TEXT NOT NULL DEFAULT 'FR'`);
      addColumnIfMissing('tenants', 'trial_ends_at', `TEXT`);
      addColumnIfMissing('tenants', 'latitude', `REAL`);
      addColumnIfMissing('tenants', 'longitude', `REAL`);

      // Devise historique sur les documents financiers + remboursements
      addColumnIfMissing('orders', 'currency', `TEXT NOT NULL DEFAULT 'EUR'`);
      addColumnIfMissing('orders', 'refunded_amount', `REAL NOT NULL DEFAULT 0`);
      addColumnIfMissing('orders', 'refund_reason', `TEXT DEFAULT ''`);
      addColumnIfMissing('payments', 'currency', `TEXT NOT NULL DEFAULT 'EUR'`);
      addColumnIfMissing('payments', 'status', `TEXT NOT NULL DEFAULT 'completed'`);
      addColumnIfMissing('purchase_orders', 'currency', `TEXT NOT NULL DEFAULT 'EUR'`);
      addColumnIfMissing('subscription_invoices', 'currency', `TEXT NOT NULL DEFAULT 'EUR'`);
      addColumnIfMissing('subscription_invoices', 'provider', `TEXT NOT NULL DEFAULT 'manual'`);
      addColumnIfMissing('subscription_invoices', 'external_ref', `TEXT DEFAULT ''`);

      // Backfill devise historique depuis la devise actuelle du tenant si déjà existante
      db.exec(`
        UPDATE orders SET currency = COALESCE((SELECT t.currency FROM tenants t WHERE t.id = orders.tenant_id), 'EUR') WHERE currency = 'EUR';
        UPDATE payments SET currency = COALESCE((SELECT t.currency FROM tenants t WHERE t.id = payments.tenant_id), 'EUR') WHERE currency = 'EUR';
        UPDATE purchase_orders SET currency = COALESCE((SELECT t.currency FROM tenants t WHERE t.id = purchase_orders.tenant_id), 'EUR') WHERE currency = 'EUR';
      `);

      // Table sessions révocables
      db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          tenant_id TEXT NOT NULL,
          refresh_token_hash TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          revoked_at TEXT,
          user_agent TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          user_id TEXT DEFAULT '',
          user_name TEXT DEFAULT '',
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT DEFAULT '',
          details TEXT DEFAULT '{}',
          ip_address TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at);

        CREATE TABLE IF NOT EXISTS cash_closures (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          closed_by_id TEXT NOT NULL,
          closed_by_name TEXT NOT NULL,
          currency TEXT NOT NULL,
          orders_count INTEGER NOT NULL DEFAULT 0,
          total_sales REAL NOT NULL DEFAULT 0,
          total_cash REAL NOT NULL DEFAULT 0,
          total_card REAL NOT NULL DEFAULT 0,
          total_other REAL NOT NULL DEFAULT 0,
          total_tips REAL NOT NULL DEFAULT 0,
          total_refunds REAL NOT NULL DEFAULT 0,
          counted_cash REAL NOT NULL DEFAULT 0,
          variance REAL NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 2,
    name: 'variants_deliveries_gps_notifications_billing_superadmin',
    up: () => {
      addColumnIfMissing('products', 'variants_json', `TEXT NOT NULL DEFAULT '[]'`);
      addColumnIfMissing('products', 'addons_json', `TEXT NOT NULL DEFAULT '[]'`);
      addColumnIfMissing('order_items', 'variant_name', `TEXT DEFAULT ''`);
      addColumnIfMissing('order_items', 'addons_json', `TEXT NOT NULL DEFAULT '[]'`);

      addColumnIfMissing('orders', 'delivery_lat', `REAL`);
      addColumnIfMissing('orders', 'delivery_lng', `REAL`);
      addColumnIfMissing('orders', 'delivery_zone_id', `TEXT`);
      addColumnIfMissing('orders', 'delivery_distance_km', `REAL`);
      addColumnIfMissing('orders', 'tracking_token', `TEXT`);

      db.exec(`
        CREATE TABLE IF NOT EXISTS delivery_drivers (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT DEFAULT '',
          photo_url TEXT DEFAULT '',
          vehicle_type TEXT NOT NULL DEFAULT 'moto',
          plate_number TEXT DEFAULT '',
          available INTEGER NOT NULL DEFAULT 1,
          active INTEGER NOT NULL DEFAULT 1,
          current_lat REAL,
          current_lng REAL,
          last_location_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_drivers_tenant ON delivery_drivers(tenant_id);

        CREATE TABLE IF NOT EXISTS delivery_zones (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          name TEXT NOT NULL,
          base_fee REAL NOT NULL DEFAULT 2.5,
          per_km_fee REAL NOT NULL DEFAULT 0.8,
          max_distance_km REAL NOT NULL DEFAULT 15,
          min_order_amount REAL NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS deliveries (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          order_id TEXT NOT NULL UNIQUE,
          driver_id TEXT,
          tracking_token TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'pending',
          pickup_address TEXT DEFAULT '',
          pickup_lat REAL,
          pickup_lng REAL,
          dropoff_address TEXT NOT NULL,
          dropoff_lat REAL,
          dropoff_lng REAL,
          distance_km REAL,
          delivery_fee REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'EUR',
          estimated_minutes INTEGER,
          incident_reason TEXT DEFAULT '',
          incident_notes TEXT DEFAULT '',
          assigned_at TEXT,
          accepted_at TEXT,
          picked_up_at TEXT,
          arrived_at TEXT,
          delivered_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
          FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_status ON deliveries(tenant_id, status);
        CREATE INDEX IF NOT EXISTS idx_deliveries_driver ON deliveries(driver_id, status);

        CREATE TABLE IF NOT EXISTS delivery_events (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          delivery_id TEXT NOT NULL,
          status TEXT NOT NULL,
          actor_id TEXT DEFAULT '',
          actor_name TEXT DEFAULT '',
          note TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          FOREIGN KEY (delivery_id) REFERENCES deliveries(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS delivery_locations (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          delivery_id TEXT NOT NULL,
          driver_id TEXT NOT NULL,
          lat REAL NOT NULL,
          lng REAL NOT NULL,
          accuracy REAL,
          recorded_at TEXT NOT NULL,
          FOREIGN KEY (delivery_id) REFERENCES deliveries(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_delivery_loc_del ON delivery_locations(delivery_id, recorded_at);

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          user_id TEXT,
          channel TEXT NOT NULL DEFAULT 'in_app',
          event_type TEXT NOT NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          entity_id TEXT DEFAULT '',
          read_at TEXT,
          delivery_status TEXT NOT NULL DEFAULT 'sent',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_tenant ON notifications(tenant_id, created_at);

        CREATE TABLE IF NOT EXISTS saas_payment_events (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          external_event_id TEXT NOT NULL UNIQUE,
          tenant_id TEXT NOT NULL,
          plan_id TEXT NOT NULL,
          amount REAL NOT NULL,
          currency TEXT NOT NULL DEFAULT 'EUR',
          status TEXT NOT NULL,
          payload_json TEXT DEFAULT '{}',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS plan_configs (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          tagline TEXT NOT NULL,
          price_monthly REAL NOT NULL,
          max_users INTEGER NOT NULL,
          max_tables INTEGER NOT NULL,
          features_json TEXT NOT NULL,
          highlights_json TEXT NOT NULL,
          recommended INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
      `);

      // Initialiser plan_configs depuis PLANS s'il est vide
      const cnt = (db.prepare('SELECT COUNT(*) as cnt FROM plan_configs').get() as { cnt: number }).cnt;
      if (cnt === 0) {
        const now = new Date().toISOString();
        for (const p of Object.values(PLANS)) {
          db.prepare(
            `INSERT INTO plan_configs (id, name, tagline, price_monthly, max_users, max_tables, features_json, highlights_json, recommended, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            p.id,
            p.name,
            p.tagline,
            p.priceMonthly,
            p.maxUsers,
            p.maxTables,
            JSON.stringify(p.features),
            JSON.stringify(p.highlights),
            p.recommended ? 1 : 0,
            now
          );
        }
      }
    },
  },
];

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version
    )
  );

  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    withTransaction(() => {
      m.up();
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        new Date().toISOString()
      );
    });
  }
}
