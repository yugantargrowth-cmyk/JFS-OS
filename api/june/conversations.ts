import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  listWorkspaceRecords,
  deleteWorkspaceRecord,
  getSingleton,
  saveSingleton,
  isSupabaseConfigured
} from '../_lib/supabase.js';
import { requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, parseJsonBody, sanitizeText } from '../_lib/http.js';
import { DEFAULT_JUNE_PROFILE, JuneProfile } from '../_lib/juneProfile.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, DELETE, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  const resource = sanitizeText(req.query.resource as string, 40);
  if (resource === 'profile') {
    if (req.method === 'GET') {
      const profile = await getSingleton<JuneProfile>('june_profile', DEFAULT_JUNE_PROFILE);
      return res.status(200).json({ success: true, profile: { ...DEFAULT_JUNE_PROFILE, ...profile } });
    }
    if (req.method === 'POST' || req.method === 'PATCH') {
      if (user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Only admins can update June personality & behavior prompts.' });
      }
      if (!isSupabaseConfigured()) {
        return res.status(503).json({ success: false, error: 'Database not configured.' });
      }
      const body = parseJsonBody(req);
      const current = await getSingleton<JuneProfile>('june_profile', DEFAULT_JUNE_PROFILE);
      const updated: JuneProfile = {
        tone_preset: sanitizeText(body.tone_preset ?? current.tone_preset, 100) || DEFAULT_JUNE_PROFILE.tone_preset,
        language_style: sanitizeText(body.language_style ?? current.language_style, 200) || DEFAULT_JUNE_PROFILE.language_style,
        personality_prompt: sanitizeText(body.personality_prompt ?? current.personality_prompt, 2000),
        behavior_instructions: sanitizeText(body.behavior_instructions ?? current.behavior_instructions, 3000),
        updated_at: new Date().toISOString(),
        updated_by: user.username
      };
      await saveSingleton('june_profile', updated);
      return res.status(200).json({ success: true, profile: updated });
    }
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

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
