import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export type UserRole = 'admin' | 'staff';

export interface SessionUser {
  username: string;
  role: UserRole;
  displayName: string;
  exp: number;
}

interface ConfiguredUser {
  username: string;
  password: string;
  role: UserRole;
  displayName: string;
}

export const SESSION_COOKIE_NAME = 'jfs_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = sha256Buffer(a);
  const bufB = sha256Buffer(b);
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAuthSecret(): string | null {
  const secret = process.env.JFS_AUTH_SECRET || process.env.AUTH_SECRET || '';
  if (secret && secret.length >= 16) return secret;
  return null;
}

export function getConfiguredUsers(): ConfiguredUser[] {
  const users: ConfiguredUser[] = [];

  if (process.env.JFS_USERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.JFS_USERS_JSON);
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          if (u && typeof u.username === 'string' && typeof u.password === 'string' && u.password.length > 0) {
            users.push({
              username: u.username.trim(),
              password: u.password,
              role: u.role === 'staff' ? 'staff' : 'admin',
              displayName: typeof u.displayName === 'string' && u.displayName.trim() ? u.displayName.trim() : u.username.trim()
            });
          }
        }
      }
    } catch {
      console.warn('[Auth] Invalid JFS_USERS_JSON format.');
    }
  }

  const adminPass = process.env.JFS_ADMIN_PASSWORD || '';
  if (adminPass) {
    users.push({
      username: (process.env.JFS_ADMIN_USERNAME || 'admin').trim(),
      password: adminPass,
      role: 'admin',
      displayName: 'Ashutosh Jangid (Owner)'
    });
  }

  const staffPass = process.env.JFS_STAFF_PASSWORD || '';
  if (staffPass) {
    users.push({
      username: (process.env.JFS_STAFF_USERNAME || 'staff').trim(),
      password: staffPass,
      role: 'staff',
      displayName: 'JFS Sales Staff'
    });
  }

  return users;
}

export function isAuthConfigured(): boolean {
  return Boolean(getAuthSecret() && getConfiguredUsers().length > 0);
}

export function verifyCredentials(username: string, password: string): Omit<SessionUser, 'exp'> | null {
  const cleanUser = username.trim();
  if (!cleanUser || !password) return null;

  const users = getConfiguredUsers();
  for (const u of users) {
    if (safeEqualString(u.username.toLowerCase(), cleanUser.toLowerCase()) && safeEqualString(u.password, password)) {
      return {
        username: u.username,
        role: u.role,
        displayName: u.displayName
      };
    }
  }
  return null;
}

export function signSessionToken(user: Omit<SessionUser, 'exp'>, ttlSeconds = SESSION_TTL_SECONDS): string {
  const secret = getAuthSecret();
  if (!secret) {
    throw new Error('JFS_AUTH_SECRET is not configured.');
  }

  const payload: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token || typeof token !== 'string') return null;
  const secret = getAuthSecret();
  if (!secret) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');

  if (!safeEqualString(providedSig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionUser;
    if (!decoded || !decoded.username || !decoded.role || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    if (decoded.role !== 'admin' && decoded.role !== 'staff') return null;
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function getAuthenticatedUser(req: VercelRequest): SessionUser | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    const user = verifySessionToken(bearerToken);
    if (user) return user;
  }

  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  }

  return null;
}

export function requireAuth(
  req: VercelRequest,
  res: VercelResponse,
  allowedRoles?: UserRole[]
): SessionUser | null {
  if (!isAuthConfigured()) {
    res.status(503).json({
      success: false,
      error: 'Authentication is not configured on the server. Set JFS_AUTH_SECRET and JFS_ADMIN_PASSWORD.'
    });
    return null;
  }

  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    res.status(403).json({ success: false, error: 'Insufficient permissions for this operation.' });
    return null;
  }

  return user;
}

export function setSessionCookie(res: VercelResponse, token: string): void {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ];
  if (isProd) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(res: VercelResponse): void {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isProd) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}
