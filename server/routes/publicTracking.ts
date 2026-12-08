import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getPublicTrackingByToken } from '../services/deliveryService.js';

export const publicTrackingRouter = Router();

const trackLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 120,
  standardHeaders: true,
  legacyHeaders: false,
});

// Route publique strictement isolée par jeton unique de livraison (aucune donnée sensible exposée)
publicTrackingRouter.get('/track/:trackingToken', trackLimiter, (req, res) => {
  const token = String(req.params.trackingToken || '').trim();
  if (!token || token.length < 8) {
    res.status(404).json({ error: 'Suivi de livraison introuvable.' });
    return;
  }
  const tracking = getPublicTrackingByToken(token);
  if (!tracking) {
    res.status(404).json({ error: 'Suivi de livraison introuvable ou expiré.' });
    return;
  }
  res.json(tracking);
});
