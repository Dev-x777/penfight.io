import type { NextFunction, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { generateAvatarDataUri } from '../shared/avatar.js';
import type { UserProfile } from '../shared/types.js';
import { CONFIG } from './config.js';
import type { GameDatabase } from './db.js';

export const SESSION_COOKIE = 'pf_session';

const oauthClient = CONFIG.googleClientId ? new OAuth2Client(CONFIG.googleClientId) : null;

export interface JwtPayload {
  userId: string;
  googleSub: string;
}

export function signSessionToken(user: UserProfile): string {
  const payload: JwtPayload = {
    userId: user.id,
    googleSub: user.googleSub,
  };
  return jwt.sign(payload, CONFIG.jwtSecret, { expiresIn: '14d' });
}

export function verifySessionToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, CONFIG.jwtSecret) as JwtPayload;
    if (!decoded || typeof decoded.userId !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function verifyGoogleIdToken(credential: string): Promise<{
  googleSub: string;
  email: string;
  displayName: string;
  avatarUrl: string;
}> {
  if (!oauthClient || !CONFIG.googleClientId) {
    throw new Error('Google Sign-In is not configured on the server.');
  }
  const ticket = await oauthClient.verifyIdToken({
    idToken: credential,
    audience: CONFIG.googleClientId,
  });
  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new Error('Invalid Google ID token payload.');
  }
  return {
    googleSub: `google:${payload.sub}`,
    email: payload.email,
    displayName: payload.name || payload.email.split('@')[0],
    avatarUrl:
      payload.picture ||
      generateAvatarDataUri(payload.name || payload.email),
  };
}

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'system',
  'moderator',
  'mod',
  'penfight',
  'bot',
  'guest',
  'support',
  'null',
  'undefined',
]);

export function validateUsername(raw: string): { valid: boolean; clean: string; error?: string } {
  const clean = raw.trim();
  if (clean.length < 3 || clean.length > 20) {
    return { valid: false, clean, error: 'Username must be between 3 and 20 characters.' };
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,19}$/.test(clean)) {
    return {
      valid: false,
      clean,
      error: 'Username must start with a letter and use only letters, numbers, or underscores.',
    };
  }
  if (RESERVED_USERNAMES.has(clean.toLowerCase())) {
    return { valid: false, clean, error: 'That username is reserved.' };
  }
  return { valid: true, clean };
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE];
  return typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : null;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.isProduction && process.env.FORCE_HTTPS === 'true',
    maxAge: 14 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export interface AuthedRequest extends Request {
  authUser?: UserProfile;
  authToken?: string;
}

export function createAuthMiddleware(db: GameDatabase, required = true) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractTokenFromRequest(req);
    if (!token) {
      if (required) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      next();
      return;
    }

    const decoded = verifySessionToken(token);
    if (!decoded) {
      if (required) {
        res.status(401).json({ error: 'Session expired or invalid.' });
        return;
      }
      next();
      return;
    }

    const user = db.getUserById(decoded.userId);
    if (!user) {
      if (required) {
        res.status(401).json({ error: 'User account not found.' });
        return;
      }
      next();
      return;
    }

    req.authUser = user;
    req.authToken = token;
    next();
  };
}
