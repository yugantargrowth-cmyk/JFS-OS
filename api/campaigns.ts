import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  isSupabaseConfigured
} from './lib/supabase';
import { requireAuth } from './lib/auth';
import { logAuditEvent } from './lib/audit';
import { setCorsHeaders, parseJsonBody, sanitizeText, cleanIndianPhone } from './lib/http';

const VALID_AUDIENCES = new Set([
  'customer_leads',
  'referral_partners',
  'builders_designers',
  'business_contacts'
]);

const VALID_STATUSES = new Set(['pending', 'opened', 'contacted', 'completed']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  if (req.method === 'GET') {
    try {
      const campaigns = await listWorkspaceRecords('campaigns', 100);
      return res.status(200).json({ success: true, campaigns });
    } catch (err: any) {
      console.error('[API /api/campaigns GET error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to load campaigns.' });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = parseJsonBody(req);
      const name = sanitizeText(body.name, 140);
      const templateBody = sanitizeText(body.template_body, 1500);
      const audience = VALID_AUDIENCES.has(body.audience) ? body.audience : 'customer_leads';
      const recipients = Array.isArray(body.recipients) ? body.recipients : [];

      if (name.length < 2 || !templateBody) {
        return res.status(400).json({ success: false, error: 'Campaign name and message template are required.' });
      }
      if (recipients.length === 0) {
        return res.status(400).json({ success: false, error: 'Select at least one recipient.' });
      }

      const now = new Date().toISOString();
      const normalizedRecipients = recipients.map((r: any) => ({
        id: sanitizeText(r.id, 100) || `rcp_${Math.random().toString(36).slice(2, 8)}`,
        name: sanitizeText(r.name, 120),
        phone: cleanIndianPhone(r.phone),
        service: sanitizeText(r.service, 100),
        city_area: sanitizeText(r.city_area, 120),
        status: 'pending'
      }));

      const campaign = await insertWorkspaceRecord('campaigns', {
        id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        audience,
        template_body: templateBody,
        attachment_note: sanitizeText(body.attachment_note, 300),
        recipients: normalizedRecipients,
        created_by: user.username,
        created_at: now,
        updated_at: now
      });

      await logAuditEvent({
        actor: user.username,
        action: 'create_campaign',
        entityType: 'campaign',
        entityId: campaign.id,
        summary: `Created WhatsApp outreach campaign "${name}" (${normalizedRecipients.length} recipients, ${audience})`
      });

      return res.status(201).json({ success: true, campaign });
    } catch (err: any) {
      console.error('[API /api/campaigns POST error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to create campaign.' });
    }
  }

  if (req.method === 'PATCH') {
    try {
      const body = parseJsonBody(req);
      const campaignId = sanitizeText(body.campaign_id, 100);
      const recipientId = sanitizeText(body.recipient_id, 100);
      const status = VALID_STATUSES.has(body.status) ? body.status : null;

      if (!campaignId || !recipientId || !status) {
        return res.status(400).json({ success: false, error: 'campaign_id, recipient_id, and valid status are required.' });
      }

      const existing = await getWorkspaceRecord('campaigns', campaignId);
      if (!existing) return res.status(404).json({ success: false, error: 'Campaign not found.' });

      const now = new Date().toISOString();
      const updatedRecipients = (existing.recipients || []).map((r: any) =>
        r.id === recipientId ? { ...r, status, last_action_at: now } : r
      );

      const updated = await updateWorkspaceRecord('campaigns', campaignId, {
        recipients: updatedRecipients,
        updated_at: now
      });

      return res.status(200).json({ success: true, campaign: updated });
    } catch (err: any) {
      console.error('[API /api/campaigns PATCH error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to update recipient status.' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
