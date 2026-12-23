import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from './lib/supabase';
import { requireAuth } from './lib/auth';
import { logAuditEvent } from './lib/audit';
import {
  setCorsHeaders,
  parseJsonBody,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone
} from './lib/http';

const VALID_CATEGORIES = new Set([
  'customer',
  'referral_partner',
  'builder_designer',
  'business_contact'
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  if (req.method === 'GET') {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const contacts = await listWorkspaceRecords('contacts', 500);
      const filtered = category && VALID_CATEGORIES.has(category)
        ? contacts.filter((c) => c.category === category)
        : contacts;
      return res.status(200).json({ success: true, contacts: filtered });
    } catch (err: any) {
      console.error('[API /api/contacts GET error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to load contacts.' });
    }
  }

  if (req.method === 'POST') {
    try {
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
    } catch (err: any) {
      console.error('[API /api/contacts POST error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to create contact.' });
    }
  }

  if (req.method === 'PATCH') {
    try {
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
    } catch (err: any) {
      console.error('[API /api/contacts PATCH error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to update contact.' });
    }
  }

  if (req.method === 'DELETE') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can delete contacts.' });
    }
    try {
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
    } catch (err: any) {
      console.error('[API /api/contacts DELETE error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to delete contact.' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
