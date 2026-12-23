import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from '../_lib/supabase.js';
import { getVapidPublicKey, isPushConfigured } from '../_lib/push.js';
import { requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, parseJsonBody, sanitizeText } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, DELETE, OPTIONS' });

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Require authenticated CRM user for all push subscription operations
  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  // GET: return public key (if configured)
  if (req.method === 'GET') {
    if (!isPushConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'Web Push VAPID keys are not configured on the server.'
      });
    }
    const publicKey = getVapidPublicKey();
    return res.status(200).json({ success: true, publicKey });
  }

  // POST: save subscription
  if (req.method === 'POST') {
    try {
      const body = parseJsonBody(req);
      const subscription = body.subscription || body;

      if (!subscription || typeof subscription.endpoint !== 'string' || !subscription.endpoint.startsWith('https://')) {
        return res.status(400).json({ success: false, error: 'Invalid push subscription payload' });
      }

      if (!isSupabaseConfigured()) {
        return res.status(503).json({
          success: false,
          error: 'Database not configured.'
        });
      }

      const existing = await listWorkspaceRecords('push_subscriptions', 200);
      const found = existing.find((s) => (s.subscription?.endpoint || s.endpoint) === subscription.endpoint);

      if (found) {
        return res.status(200).json({ success: true, message: 'Push subscription already active', id: found.id });
      }

      const record = await insertWorkspaceRecord('push_subscriptions', {
        id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        endpoint: subscription.endpoint,
        subscription,
        username: user.username,
        user_agent: sanitizeText(req.headers['user-agent'] || '', 300),
        created_at: new Date().toISOString()
      });

      return res.status(201).json({ success: true, message: 'Push subscription activated', id: record.id });
    } catch (err: any) {
      console.error('[API /api/push/subscribe POST error]:', err);
      return res.status(500).json({ success: false, error: 'Error saving push subscription' });
    }
  }

  // DELETE: remove subscription
  if (req.method === 'DELETE') {
    try {
      const body = parseJsonBody(req);
      const endpoint = sanitizeText(body?.endpoint || (req.query.endpoint as string), 500);

      if (!endpoint || !isSupabaseConfigured()) {
        return res.status(200).json({ success: true });
      }

      const existing = await listWorkspaceRecords('push_subscriptions', 200);
      const matches = existing.filter((s) => (s.subscription?.endpoint || s.endpoint) === endpoint);

      for (const m of matches) {
        await deleteWorkspaceRecord('push_subscriptions', m.id);
      }

      return res.status(200).json({ success: true, message: 'Push subscription removed' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'Error removing push subscription' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
