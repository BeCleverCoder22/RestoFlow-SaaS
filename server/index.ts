import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { initSchema } from './db.js';
import { seedIfEmpty } from './seed.js';
import { authRouter } from './routes/auth.js';
import { operationsRouter } from './routes/operations.js';
import { inventoryRouter } from './routes/inventory.js';
import { managementRouter } from './routes/management.js';

initSchema();
seedIfEmpty();

export const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'restoflow-saas', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api', operationsRouter);
app.use('/api', inventoryRouter);
app.use('/api', managementRouter);

// Production static files if built
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Error]', err);
  res.status(500).json({ error: err.message || 'Erreur serveur interne' });
});

const PORT = Number(process.env.PORT || 3001);
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`RestoFlow SaaS API listening on http://localhost:${PORT}`);
  });
}
