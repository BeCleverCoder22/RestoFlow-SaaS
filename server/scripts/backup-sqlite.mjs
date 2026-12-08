import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const targetDir = path.resolve(process.argv[2] || './backups');
const dbPath = path.resolve(process.env.RESTOFLOW_DB_PATH || './data/restoflow.sqlite');

if (!fs.existsSync(dbPath)) {
  console.error(`Base introuvable : ${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outPath = path.join(targetDir, `restoflow-${stamp}.sqlite`);

const db = new DatabaseSync(dbPath, { readOnly: true });
db.exec(`VACUUM INTO '${outPath.replace(/'/g, "''")}'`);
db.close();

console.log(`Sauvegarde SQLite créée : ${outPath}`);
