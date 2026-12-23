import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from './_lib/supabase.js';
import { requireAuth } from './_lib/auth.js';
import { logAuditEvent } from './_lib/audit.js';
import {
  setCorsHeaders,
  parseJsonBody,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone
} from './_lib/http.js';

const VALID_CATEGORIES = new Set([
  'customer',
  'referral_partner',
  'builder_designer',
  'business_contact'
]);

const VALID_AUDIENCES = new Set([
  'customer_leads',
  'referral_partners',
  'builders_designers',
  'business_contacts'
]);

const VALID_CAMPAIGN_STATUSES = new Set(['pending', 'opened', 'contacted', 'completed']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  const url = req.url || '';
  const resource =
    (typeof req.query.resource === 'string' && req.query.resource) ||
    (url.includes('/campaigns') ? 'campaigns' : 'contacts');

  if (resource === 'campaigns') {
    if (req.method === 'GET') {
      const campaigns = await listWorkspaceRecords('campaigns', 100);
      return res.status(200).json({ success: true, campaigns });
    }

    if (req.method === 'POST') {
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
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody(req);
      const campaignId = sanitizeText(body.campaign_id, 100);
      const recipientId = sanitizeText(body.recipient_id, 100);
      const status = VALID_CAMPAIGN_STATUSES.has(body.status) ? body.status : null;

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
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  // Contacts resource
  if (req.method === 'GET') {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const contacts = await listWorkspaceRecords('contacts', 500);
    const filtered = category && VALID_CATEGORIES.has(category)
      ? contacts.filter((c) => c.category === category)
      : contacts;
    return res.status(200).json({ success: true, contacts: filtered });
  }

  if (req.method === 'POST') {
    const body = parseJsonBody(req);
    const name = sanitizeText(body.name, 120);
    const phone = cleanIndianPhone(body.phone);
    const category = VALID_CATEGORIES.has(body.category) ? body.category : 'business_contact';

    if (name.length < 2) {
      return res.status(400).json({ success: false, error: 'Contact name must be at least 2 characters.' });
    }
    if (!isValidIndianPhone(phone)) {
      return res.status(400).json({ success: false, error: 'Valid 10-digit Indian mobile number is required.' });
    }

    const existing = await listWorkspaceRecords('contacts', 500);
    const dup = existing.find((c) => c.phone === phone && c.category === category);
    if (dup) {
      return res.status(409).json({
        success: false,
        error: `Contact with phone ${phone} already exists in this category (${dup.name}).`
      });
    }

    const now = new Date().toISOString();
    const contact = await insertWorkspaceRecord('contacts', {
      id: `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category,
      name,
      phone,
      email: sanitizeText(body.email, 160),
      company: sanitizeText(body.company, 120),
      city_area: sanitizeText(body.city_area, 120),
      designation: sanitizeText(body.designation, 100),
      notes: sanitizeText(body.notes, 1000),
      created_by: user.username,
      created_at: now,
      updated_at: now
    });

    await logAuditEvent({
      actor: user.username,
      action: 'create_contact',
      entityType: 'contact',
      entityId: contact.id,
      summary: `Added ${category} contact: ${name} (${phone})`
    });

    return res.status(201).json({ success: true, contact });
  }

  if (req.method === 'PATCH') {
    const body = parseJsonBody(req);
    const id = sanitizeText(body.id || (req.query.id as string), 100);
    if (!id) return res.status(400).json({ success: false, error: 'Contact id is required.' });

    const existing = await getWorkspaceRecord('contacts', id);
    if (!existing) return res.status(404).json({ success: false, error: 'Contact not found.' });

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (body.name !== undefined) {
      const name = sanitizeText(body.name, 120);
      if (name.length < 2) return res.status(400).json({ success: false, error: 'Name too short.' });
      patch.name = name;
    }
    if (body.phone !== undefined) {
      const phone = cleanIndianPhone(body.phone);
      if (!isValidIndianPhone(phone)) return res.status(400).json({ success: false, error: 'Invalid Indian phone number.' });
      patch.phone = phone;
    }
    if (body.category !== undefined && VALID_CATEGORIES.has(body.category)) patch.category = body.category;
    if (body.email !== undefined) patch.email = sanitizeText(body.email, 160);
    if (body.company !== undefined) patch.company = sanitizeText(body.company, 120);
    if (body.city_area !== undefined) patch.city_area = sanitizeText(body.city_area, 120);
    if (body.designation !== undefined) patch.designation = sanitizeText(body.designation, 100);
    if (body.notes !== undefined) patch.notes = sanitizeText(body.notes, 1000);

    const updated = await updateWorkspaceRecord('contacts', id, patch);
    return res.status(200).json({ success: true, contact: updated });
  }

  if (req.method === 'DELETE') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can delete contacts.' });
    }
    const id = sanitizeText(req.query.id as string, 100);
    if (!id) return res.status(400).json({ success: false, error: 'Contact id is required.' });
    await deleteWorkspaceRecord('contacts', id);
    await logAuditEvent({
      actor: user.username,
      action: 'delete_contact',
      entityType: 'contact',
      entityId: id,
      summary: `Deleted contact ${id}`
    });
    return res.status(200).json({ success: true, deletedId: id });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
