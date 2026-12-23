import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  listWorkspaceRecords,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from '../_lib/supabase.js';
import { requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, sanitizeText } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, DELETE, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(200).json({ conversations: [], messages: [] });
  }

  try {
    if (req.method === 'GET') {
      const requestedConvId = sanitizeText(req.query.conversation_id as string, 120);
      const records = await listWorkspaceRecords('june_chat', 500);

      // If conversation_id is specified, return ordered messages for that conversation
      if (requestedConvId) {
        const messages = records
          .filter((r) => r.conversation_id === requestedConvId)
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          .map((m) => ({
            id: m.id,
            role: m.role === 'user' ? 'user' : 'assistant',
            content: m.content || '',
            actions: Array.isArray(m.actions) ? m.actions : undefined,
            created_at: m.created_at
          }));

        return res.status(200).json({
          success: true,
          conversation_id: requestedConvId,
          messages
        });
      }

      // Otherwise return conversation summaries
      const convMap: Record<string, { id: string; title: string; lastMessage: string; updatedAt: string; count: number }> = {};

      for (const msg of records) {
        const cId = msg.conversation_id || 'default';
        if (!convMap[cId]) {
          convMap[cId] = {
            id: cId,
            title: msg.role === 'user' ? (String(msg.content || '').slice(0, 40) + '…') : 'Discussion with June',
            lastMessage: msg.content || '',
            updatedAt: msg.created_at || new Date().toISOString(),
            count: 1
          };
        } else {
          convMap[cId].count++;
          if (msg.role === 'user' && convMap[cId].title === 'Discussion with June') {
            convMap[cId].title = String(msg.content || '').slice(0, 40) + '…';
          }
          if (new Date(msg.created_at).getTime() > new Date(convMap[cId].updatedAt).getTime()) {
            convMap[cId].updatedAt = msg.created_at;
            convMap[cId].lastMessage = msg.content || '';
          }
        }
      }

      const list = Object.values(convMap).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );

      return res.status(200).json({ success: true, conversations: list });
    }

    if (req.method === 'DELETE') {
      const convId = sanitizeText(req.query.conversation_id as string, 120);
      if (!convId) return res.status(400).json({ success: false, error: 'Missing conversation_id parameter' });

      const records = await listWorkspaceRecords('june_chat', 500);
      const matches = records.filter((r) => r.conversation_id === convId);

      for (const m of matches) {
        await deleteWorkspaceRecord('june_chat', m.id);
      }

      return res.status(200).json({ success: true, deleted: matches.length });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Error loading conversations' });
  }
}
