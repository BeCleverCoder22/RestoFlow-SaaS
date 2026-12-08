import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.js';
import { runMigrations } from '../migrations/index.js';

runMigrations();

const outPath = path.resolve(process.argv[2] || './data/postgres-export.sql');
const tables = db
  .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
  .all() as Array<{ name: string }>;

const lines: string[] = [
  '-- Export RestoFlow SaaS (SQLite -> PostgreSQL)',
  `-- Généré le ${new Date().toISOString()}`,
  'BEGIN;',
  '',
];

for (const { name } of tables) {
  const rows = db.prepare(`SELECT * FROM ${name}`).all() as Array<Record<string, unknown>>;
  if (rows.length === 0) continue;
  lines.push(`-- Table: ${name} (${rows.length} lignes)`);
  const cols = Object.keys(rows[0]);
  for (const r of rows) {
    const vals = cols.map((c) => {
      const v = r[c];
      if (v === null || v === undefined) return 'NULL';
      if (typeof v === 'number') return String(v);
      return `'${String(v).replace(/'/g, "''")}'`;
    });
    lines.push(`INSERT INTO ${name} (${cols.join(', ')}) VALUES (${vals.join(', ')}) ON CONFLICT DO NOTHING;`);
  }
  lines.push('');
}

lines.push('COMMIT;');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
console.log(`Export PostgreSQL généré : ${outPath} (${tables.length} tables analysées)`);
