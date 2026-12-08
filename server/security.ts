import crypto from 'node:crypto';

export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifySecret(value: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(value, salt, 64).toString('hex');
    const hashBuf = Buffer.from(hash, 'hex');
    const derivedBuf = Buffer.from(derived, 'hex');
    return hashBuf.length === derivedBuf.length && crypto.timingSafeEqual(hashBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function getAuthSecret(): string {
  const envSecret = process.env.RESTOFLOW_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'CONFIGURATION CRITIQUE: la variable d’environnement RESTOFLOW_SECRET (>= 16 caractères) est obligatoire en production.'
    );
  }
  // En développement / test uniquement : secret éphémère par processus (non codé en dur pour JWT prévisible)
  return devEphemeralSecret;
}

const devEphemeralSecret = crypto.randomBytes(32).toString('hex');
