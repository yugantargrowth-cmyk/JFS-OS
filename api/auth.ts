import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  isAuthConfigured,
  verifyCredentials,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getAuthenticatedUser
} from './_lib/auth.js';
import {
  setCorsHeaders,
  parseJsonBody,
  getClientIp,
  checkRateLimit,
  sanitizeText
} from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const url = req.url || '';
  const action =
    (typeof req.query.action === 'string' && req.query.action) ||
    (url.includes('/logout') ? 'logout' : url.includes('/me') ? 'me' : 'login');

  if (action === 'me') {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
    const configured = isAuthConfigured();
    const user = configured ? getAuthenticatedUser(req) : null;
    return res.status(200).json({
      success: true,
      configured,
      authenticated: Boolean(user),
      user: user ? { username: user.username, role: user.role, displayName: user.displayName } : null
    });
  }

  if (action === 'logout') {
    if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
    clearSessionCookie(res);
    return res.status(200).json({ success: true });
  }

  // Default: login
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });

  if (!isAuthConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'Authentication is not configured on the server. Set JFS_AUTH_SECRET and JFS_ADMIN_PASSWORD.'
    });
  }

  const ip = getClientIp(req);
  const rate = checkRateLimit(`login:${ip}`, 10, 15 * 60 * 1000);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      success: false,
      error: `Too many login attempts. Please wait ${rate.retryAfterSeconds} seconds.`
    });
  }

  const body = parseJsonBody(req);
  const username = sanitizeText(body.username, 64);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    return res.status(400).json({ success: false, error: 'Username and password are required.' });
  }

  const user = verifyCredentials(username, password);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Invalid username or password.' });
  }

  const token = signSessionToken(user);
  setSessionCookie(res, token);

  return res.status(200).json({
    success: true,
    user: { username: user.username, role: user.role, displayName: user.displayName }
  });
}
