import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isAuthConfigured } from './lib/auth';
import { isSupabaseConfigured, getSupabaseClient, getSingleton, WORKSPACE_TABLE } from './lib/supabase';
import { isPushConfigured } from './lib/push';
import { setCorsHeaders } from './lib/http';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });

  const authConfigured = isAuthConfigured();
  const dbConfigured = isSupabaseConfigured();
  const pushConfigured = isPushConfigured();

  let dbConnected = false;
  let dbError: string | null = null;

  if (dbConfigured) {
    try {
      const sb = getSupabaseClient();
      const { error } = await sb.from(WORKSPACE_TABLE).select('id').limit(1);
      if (error) {
        dbError = error.message;
      } else {
        dbConnected = true;
      }
    } catch (err: any) {
      dbError = err?.message || 'Database connection failed';
    }
  }

  let aiConfigured = Boolean(process.env.GROQ_API_KEY);
  if (!aiConfigured && dbConnected) {
    try {
      const integrations = await getSingleton<Record<string, any>>('integrations_config', {});
      aiConfigured = Boolean(integrations?.groq?.apiKey);
    } catch {}
  }

  const healthy = authConfigured && dbConfigured && dbConnected;

  return res.status(200).json({
    success: true,
    status: healthy ? 'ok' : 'degraded',
    checks: {
      authConfigured,
      databaseConfigured: dbConfigured,
      databaseConnected: dbConnected,
      databaseError: dbError,
      pushConfigured,
      aiConfigured
    },
    timestamp: new Date().toISOString()
  });
}
