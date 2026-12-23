import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  isSupabaseConfigured
} from './_lib/supabase.js';
import { requireAuth } from './_lib/auth.js';
import {
  setCorsHeaders,
  parseJsonBody,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone,
  toFiniteNumber
} from './_lib/http.js';

const VALID_PARTNER_TYPES = new Set([
  'Builder',
  'Real Estate Agent',
  'Property Consultant',
  'Interior Designer / Architect',
  'Contractor',
  'Other'
]);

const VALID_COMMISSION_BASIS = new Set(['fixed', 'percent_sale', 'percent_profit']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  try {
    if (req.method === 'GET') {
      const [partners, leads, commissions] = await Promise.all([
        listWorkspaceRecords('partners', 300),
        listWorkspaceRecords('leads', 500),
        listWorkspaceRecords('commissions', 500)
      ]);

      const enriched = partners.map((p) => {
        const referredLeads = leads.filter((l) => l.partner_id === p.id || (l.partner_name && l.partner_name === p.name));
        const convertedLeads = referredLeads.filter((l) => ['WON', 'Installation', 'Referral'].includes(l.stage));
        const partnerComms = commissions.filter((c) => c.partner_id === p.id);
        const totalCommission = partnerComms
          .filter((c) => c.status !== 'cancelled')
          .reduce((sum, c) => sum + Number(c.final_amount || 0), 0);
        const paidCommission = partnerComms
          .filter((c) => c.status === 'paid')
          .reduce((sum, c) => sum + Number(c.paid_amount || c.final_amount || 0), 0);

        return {
          ...p,
          stats: {
            referred_count: referredLeads.length,
            converted_count: convertedLeads.length,
            total_sales_value: convertedLeads.reduce((sum, l) => sum + Number(l.quote_amount || 0), 0),
            total_commission: totalCommission,
            paid_commission: paidCommission
          }
        };
      });

      return res.status(200).json({ success: true, partners: enriched });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      const name = sanitizeText(body.name, 120);
      const phone = cleanIndianPhone(body.phone);
      const email = sanitizeText(body.email, 160);
      const company = sanitizeText(body.company, 120);
      const partnerType = VALID_PARTNER_TYPES.has(body.partner_type) ? body.partner_type : 'Other';
      const cityArea = sanitizeText(body.city_area || 'Ahmedabad', 120);
      const agreementNotes = sanitizeText(body.agreement_notes, 1000);
      const commissionType = VALID_COMMISSION_BASIS.has(body.commission_type) ? body.commission_type : 'percent_sale';
      const commissionValue = toFiniteNumber(body.commission_value, -1);

      if (name.length < 2) {
        return res.status(400).json({ success: false, error: 'Partner name is required.' });
      }
      if (!isValidIndianPhone(phone)) {
        return res.status(400).json({ success: false, error: 'Valid 10-digit Indian mobile number is required.' });
      }
      if (commissionValue < 0) {
        return res.status(400).json({ success: false, error: 'Commission value cannot be negative.' });
      }
      if ((commissionType === 'percent_sale' || commissionType === 'percent_profit') && commissionValue > 100) {
        return res.status(400).json({ success: false, error: 'Commission percentage cannot exceed 100%.' });
      }

      const existing = await listWorkspaceRecords('partners', 300);
      const duplicate = existing.find((p) => cleanIndianPhone(p.phone) === phone);
      if (duplicate) {
        return res.status(409).json({
          success: false,
          error: `Partner "${duplicate.name}" with phone ${phone} already exists.`
        });
      }

      const nowIso = new Date().toISOString();
      const partnerId = `prt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const referralCode =
        sanitizeText(body.referral_code, 20).toUpperCase() ||
        `JFS-${name.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase()}-${phone.slice(-4)}`;

      const newPartner = {
        id: partnerId,
        name,
        phone,
        email,
        company,
        partner_type: partnerType,
        city_area: cityArea,
        agreement_notes: agreementNotes,
        commission_type: commissionType,
        commission_value: commissionValue,
        status: 'active',
        referral_code: referralCode,
        created_by: user.username,
        created_at: nowIso,
        updated_at: nowIso
      };

      await insertWorkspaceRecord('partners', newPartner);

      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'partner_created',
          message: `${user.displayName} added partner ${name} (${partnerType}).`,
          partner_id: partnerId,
          actor: user.username,
          created_at: nowIso
        });
      } catch {}

      return res.status(201).json({ success: true, partner: newPartner });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody(req);
      const action = sanitizeText(body.action, 40);

      // Assign referral to a lead with duplicate/disputed attribution protection
      if (action === 'assign_referral') {
        const partnerId = sanitizeText(body.partner_id, 100);
        const leadId = sanitizeText(body.lead_id, 100);
        const forceOverride = Boolean(body.force_override);

        if (!partnerId || !leadId) {
          return res.status(400).json({ success: false, error: 'partner_id and lead_id are required.' });
        }

        const [partner, lead] = await Promise.all([
          getWorkspaceRecord('partners', partnerId),
          getWorkspaceRecord('leads', leadId)
        ]);

        if (!partner) return res.status(404).json({ success: false, error: 'Partner not found.' });
        if (partner.status !== 'active') {
          return res.status(400).json({ success: false, error: 'Cannot assign referral to an inactive partner.' });
        }
        if (!lead) return res.status(404).json({ success: false, error: 'Lead not found.' });

        if (lead.partner_id && lead.partner_id !== partnerId && !forceOverride) {
          return res.status(409).json({
            success: false,
            error: `Lead is already attributed to partner "${lead.partner_name}". Admin override required to reassign.`
          });
        }
        if (lead.partner_id && lead.partner_id !== partnerId && forceOverride && user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can reassign an existing referral attribution.' });
        }

        const nowIso = new Date().toISOString();
        const updatedLead = await updateWorkspaceRecord('leads', leadId, {
          partner_id: partner.id,
          partner_name: partner.name,
          referral_attributed_at: nowIso,
          referral_attributed_by: user.username,
          updated_at: nowIso
        });

        try {
          await insertWorkspaceRecord('activity_log', {
            type: 'referral_assigned',
            message: `${user.displayName} attributed lead ${lead.customer_name} to partner ${partner.name}.`,
            lead_id: leadId,
            partner_id: partner.id,
            actor: user.username,
            created_at: nowIso
          });
        } catch {}

        return res.status(200).json({ success: true, lead: updatedLead });
      }

      const id = sanitizeText(body.id || (req.query.id as string), 100);
      if (!id) return res.status(400).json({ success: false, error: 'Partner id is required.' });

      const existing = await getWorkspaceRecord('partners', id);
      if (!existing) return res.status(404).json({ success: false, error: 'Partner not found.' });

      const patch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        updated_by: user.username
      };

      if (body.name !== undefined) patch.name = sanitizeText(body.name, 120);
      if (body.phone !== undefined) {
        const phone = cleanIndianPhone(body.phone);
        if (!isValidIndianPhone(phone)) return res.status(400).json({ success: false, error: 'Invalid 10-digit Indian phone.' });
        patch.phone = phone;
      }
      if (body.email !== undefined) patch.email = sanitizeText(body.email, 160);
      if (body.company !== undefined) patch.company = sanitizeText(body.company, 120);
      if (body.partner_type !== undefined && VALID_PARTNER_TYPES.has(body.partner_type)) {
        patch.partner_type = body.partner_type;
      }
      if (body.city_area !== undefined) patch.city_area = sanitizeText(body.city_area, 120);
      if (body.agreement_notes !== undefined) patch.agreement_notes = sanitizeText(body.agreement_notes, 1000);
      if (body.commission_type !== undefined && VALID_COMMISSION_BASIS.has(body.commission_type)) {
        patch.commission_type = body.commission_type;
      }
      if (body.commission_value !== undefined) {
        const val = toFiniteNumber(body.commission_value, -1);
        if (val < 0) return res.status(400).json({ success: false, error: 'Commission value cannot be negative.' });
        patch.commission_value = val;
      }
      if (body.status === 'active' || body.status === 'inactive') {
        patch.status = body.status;
      }

      const updated = await updateWorkspaceRecord('partners', id, patch);
      return res.status(200).json({ success: true, partner: updated });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[API /api/partners error]:', err);
    return res.status(500).json({ success: false, error: 'Internal server error processing partner request' });
  }
}
