import type { VercelRequest, VercelResponse } from '@vercel/node';
import { clearSessionCookie } from '../lib/auth';
import { setCorsHeaders } from '../lib/http';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'POST, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });

  clearSessionCookie(res);
  return res.status(200).json({ success: true });
}
