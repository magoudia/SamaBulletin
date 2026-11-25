import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.ts';

const JWT_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export type UserRole = 'SUPER_ADMIN' | 'ADMIN_ETABLISSEMENT' | 'ENSEIGNANT';

export interface AuthUser {
  id: number;
  etablissement_id: number | null;
  nom: string;
  email: string | null;
  telephone: string | null;
  role: UserRole;
  actif: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      etabId: user.etablissement_id,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '12h' }
  );
}

// Simple in-memory rate limiter for login attempts (section 5.4)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string): void {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogin(key: string): void {
  loginAttempts.delete(key);
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as unknown as {
      sub: number;
      etabId: number | null;
      role: UserRole;
    };
    const user = db
      .prepare('SELECT id, etablissement_id, nom, email, telephone, role, actif FROM utilisateur WHERE id = ?')
      .get(decoded.sub) as AuthUser | undefined;

    if (!user || !user.actif) {
      res.status(401).json({ error: 'Compte utilisateur inactif ou introuvable.' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN') {
      if (!user.etablissement_id) {
        res.status(403).json({ error: 'Aucun établissement associé à ce compte.' });
        return;
      }
      const etab = db
        .prepare('SELECT statut FROM etablissement WHERE id = ?')
        .get(user.etablissement_id) as { statut: string } | undefined;
      if (!etab || etab.statut === 'SUSPENDU') {
        res.status(403).json({
          error: 'Accès suspendu : cet établissement est actuellement désactivé par l\'éditeur.',
        });
        return;
      }
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session expirée ou jeton invalide. Veuillez vous reconnecter.' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Accès refusé pour votre rôle.' });
      return;
    }
    next();
  };
}
