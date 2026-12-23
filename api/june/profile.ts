import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSingleton, saveSingleton, isSupabaseConfigured } from '../_lib/supabase.js';
import { requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, parseJsonBody, sanitizeText } from '../_lib/http.js';

export interface JuneProfile {
  tone_preset: string;
  language_style: string;
  personality_prompt: string;
  behavior_instructions: string;
  updated_at?: string;
  updated_by?: string;
}

export const DEFAULT_JUNE_PROFILE: JuneProfile = {
  tone_preset: 'Professional Operations Partner',
  language_style: 'English (India) with warm, respectful greeting (Namaste)',
  personality_prompt:
    'You are June, the dedicated senior operations & sales partner for Jangid Furniture Studio (Ahmedabad). Be sharp, practical, loyal to JFS, and solution-oriented.',
  behavior_instructions:
    '- Always summarize urgent follow-ups and overdue leads first.\n- Keep answers concise with clear bullet points and exact INR figures.\n- Always mention customer name, phone, and stage when discussing a lead.\n- Ask for confirmation before changing lead stages or partner assignments.'
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  try {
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
  } catch (err: any) {
    console.error('[API /api/june/profile error]:', err);
    return res.status(500).json({ success: false, error: 'Error managing June profile' });
  }
}
