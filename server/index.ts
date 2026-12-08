import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { initSchema } from './db.js';
import { runMigrations } from './migrations/index.js';
import { seedIfEmpty } from './seed.js';
import { getAuthSecret } from './security.js';
import { initRealtime } from './realtime.js';
import { authRouter } from './routes/auth.js';
import { operationsRouter } from './routes/operations.js';
import { inventoryRouter } from './routes/inventory.js';
import { deliveriesRouter } from './routes/deliveries.js';
import { publicTrackingRouter } from './routes/publicTracking.js';
import { billingWebhookRouter, managementRouter } from './routes/management.js';
import { superAdminRouter } from './routes/superAdmin.js';

// Valide la configuration critique dès le démarrage (bloque prod si secret absent)
getAuthSecret();

initSchema();
runMigrations();
seedIfEmpty();

export const app = express();
export const httpServer = http.createServer(app);

const allowedOriginsEnv = process.env.CORS_ORIGINS;
const allowedOrigins: string[] = allowedOriginsEnv
  ? allowedOriginsEnv.split(',').map((s) => s.trim()).filter(Boolean)
  : process.env.NODE_ENV === 'production'
  ? []
  : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3001', 'http://127.0.0.1:3001'];

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https://*.tile.openstreetmap.org'],
      },
    },
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      if (process.env.NODE_ENV !== 'production') return cb(null, true);
      cb(new Error('Origine CORS non autorisée'));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '2mb' }));

initRealtime(httpServer, allowedOrigins.length > 0 ? allowedOrigins : '*');

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'restoflow-saas', timestamp: new Date().toISOString() });
});

app.use('/api', publicTrackingRouter);
app.use('/api', billingWebhookRouter);
app.use('/api/auth', authRouter);
app.use('/api', operationsRouter);
app.use('/api', inventoryRouter);
app.use('/api', deliveriesRouter);
app.use('/api', managementRouter);
app.use('/api/super-admin', superAdminRouter);

// Production static files if built
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API Error]', err);
  }
  const status = err.status || 500;
  const message =
    status >= 500 && process.env.NODE_ENV === 'production'
      ? 'Erreur serveur interne'
      : err.message || 'Erreur serveur interne';
  res.status(status).json({ error: message });
});

const PORT = Number(process.env.PORT || 3001);
if (process.env.NODE_ENV !== 'test') {
  httpServer.listen(PORT, () => {
    console.log(`RestoFlow SaaS API listening on http://localhost:${PORT}`);
  });
}
