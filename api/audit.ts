import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from './lib/auth';
import { listWorkspaceRecords, isSupabaseConfigured } from './lib/supabase';
import { setCorsHeaders } from './lib/http';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const entityType = typeof req.query.entity_type === 'string' ? req.query.entity_type.trim() : '';
    const logs = await listWorkspaceRecords('activity_log', limit);
    const filtered = entityType
      ? logs.filter((l) => l.entity_type === entityType || l.type === entityType)
      : logs;

    return res.status(200).json({ success: true, logs: filtered });
  } catch (err: any) {
    console.error('[API /api/audit GET error]:', err);
    return res.status(500).json({ success: false, error: 'Failed to load audit logs.' });
  }
}
