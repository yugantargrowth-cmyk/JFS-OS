import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isAuthConfigured, getAuthenticatedUser } from '../lib/auth';
import { setCorsHeaders } from '../lib/http';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });

  const configured = isAuthConfigured();
  const user = configured ? getAuthenticatedUser(req) : null;

  return res.status(200).json({
    success: true,
    configured,
    authenticated: Boolean(user),
    user: user
      ? {
          username: user.username,
          role: user.role,
          displayName: user.displayName
        }
      : null
  });
}
