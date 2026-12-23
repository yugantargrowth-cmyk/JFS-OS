import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from './_lib/supabase.js';
import { sendPushToAll } from './_lib/push.js';
import { requireAuth, getAuthenticatedUser } from './_lib/auth.js';
import {
  setCorsHeaders,
  parseJsonBody,
  getClientIp,
  checkRateLimit,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone,
  isValidDateString,
  toFiniteNumber
} from './_lib/http.js';

const VALID_STAGES = new Set([
  'Lead',
  'Contact',
  'Qualify',
  'Site Visit',
  'Requirement',
  'Quotation',
  'Follow-up',
  'Negotiation',
  'WON',
  'Installation',
  'Referral',
  'Lost'
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, {
    methods: 'GET, POST, PATCH, DELETE, OPTIONS',
    allowPublicPost: true
  });

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // GET: Authenticated CRM users only
  if (req.method === 'GET') {
    const user = requireAuth(req, res, ['admin', 'staff']);
    if (!user) return;

    if (!isSupabaseConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'Database not configured. Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      });
    }

    try {
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
      const leads = await listWorkspaceRecords('leads', limit);
      return res.status(200).json({ success: true, leads });
    } catch (err: any) {
      console.error('[API /api/leads GET error]:', err);
      return res.status(500).json({ success: false, error: 'Error fetching leads' });
    }
  }

  // PATCH: Authenticated CRM users only — update lead in database
  if (req.method === 'PATCH') {
    const user = requireAuth(req, res, ['admin', 'staff']);
    if (!user) return;

    if (!isSupabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database not configured.' });
    }

    try {
      const body = parseJsonBody(req);
      const id = sanitizeText(body.id || (req.query.id as string), 100);
      if (!id) {
        return res.status(400).json({ success: false, error: 'Lead id is required.' });
      }

      const existing = await getWorkspaceRecord('leads', id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Lead not found.' });
      }

      // Optional optimistic concurrency guard
      if (body.expected_updated_at && existing.updated_at && body.expected_updated_at !== existing.updated_at) {
        return res.status(409).json({
          success: false,
          error: 'This lead was updated by another user or June AI. Please refresh and try again.',
          serverLead: existing
        });
      }

      const patch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        updated_by: user.username
      };

      if (body.customer_name !== undefined) {
        const name = sanitizeText(body.customer_name, 120);
        if (name.length < 2) return res.status(400).json({ success: false, error: 'Customer name must be at least 2 characters.' });
        patch.customer_name = name;
      }
      if (body.phone !== undefined) {
        const phone = cleanIndianPhone(body.phone);
        if (!isValidIndianPhone(phone)) return res.status(400).json({ success: false, error: 'Invalid 10-digit Indian mobile number.' });
        patch.phone = phone;
      }
      if (body.email !== undefined) patch.email = sanitizeText(body.email, 160);
      if (body.city_area !== undefined) patch.city_area = sanitizeText(body.city_area, 120);
      if (body.service !== undefined) patch.service = sanitizeText(body.service, 100);
      if (body.budget !== undefined) patch.budget = sanitizeText(body.budget, 60);
      if (body.source !== undefined) patch.source = sanitizeText(body.source, 80);
      if (body.stage !== undefined) {
        const stage = sanitizeText(body.stage, 40);
        if (!VALID_STAGES.has(stage)) {
          return res.status(400).json({ success: false, error: `Invalid pipeline stage: ${stage}` });
        }
        patch.stage = stage;
      }
      if (body.next_action !== undefined) patch.next_action = sanitizeText(body.next_action, 300);
      if (body.next_follow_up_date !== undefined) {
        if (body.next_follow_up_date && !isValidDateString(body.next_follow_up_date)) {
          return res.status(400).json({ success: false, error: 'Invalid next_follow_up_date format (YYYY-MM-DD).' });
        }
        patch.next_follow_up_date = body.next_follow_up_date || '';
      }
      if (body.site_visit_date !== undefined) {
        if (body.site_visit_date && !isValidDateString(body.site_visit_date)) {
          return res.status(400).json({ success: false, error: 'Invalid site_visit_date format (YYYY-MM-DD).' });
        }
        patch.site_visit_date = body.site_visit_date || '';
      }
      if (body.quote_amount !== undefined) {
        if (body.quote_amount === null || body.quote_amount === '') {
          patch.quote_amount = undefined;
        } else {
          const amt = toFiniteNumber(body.quote_amount, -1);
          if (amt < 0) return res.status(400).json({ success: false, error: 'quote_amount must be non-negative.' });
          patch.quote_amount = amt;
        }
      }
      if (body.notes !== undefined) patch.notes = sanitizeText(body.notes, 2000);
      if (body.assigned_to !== undefined) patch.assigned_to = sanitizeText(body.assigned_to, 80);
      if (body.partner_id !== undefined) patch.partner_id = sanitizeText(body.partner_id, 100);
      if (body.partner_name !== undefined) patch.partner_name = sanitizeText(body.partner_name, 120);
      if (body.billing_address !== undefined) patch.billing_address = sanitizeText(body.billing_address, 300);
      if (body.gstin !== undefined) patch.gstin = sanitizeText(body.gstin, 20).toUpperCase();

      const updated = await updateWorkspaceRecord('leads', id, patch);

      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'lead_updated',
          message: `${user.displayName} updated ${updated?.customer_name || id} (stage: ${updated?.stage}).`,
          lead_id: id,
          actor: user.username,
          created_at: new Date().toISOString()
        });
      } catch {}

      return res.status(200).json({ success: true, lead: updated });
    } catch (err: any) {
      console.error('[API /api/leads PATCH error]:', err);
      return res.status(500).json({ success: false, error: 'Error updating lead' });
    }
  }

  // DELETE: Admin role only
  if (req.method === 'DELETE') {
    const user = requireAuth(req, res, ['admin']);
    if (!user) return;

    if (!isSupabaseConfigured()) {
      return res.status(503).json({ success: false, error: 'Database not configured.' });
    }

    try {
      const body = parseJsonBody(req);
      const id = sanitizeText((req.query.id as string) || body.id, 100);
      if (!id) {
        return res.status(400).json({ success: false, error: 'Lead id is required.' });
      }

      const existing = await getWorkspaceRecord('leads', id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Lead not found.' });
      }

      await deleteWorkspaceRecord('leads', id);

      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'lead_deleted',
          message: `${user.displayName} deleted lead ${existing.customer_name} (${existing.phone}).`,
          lead_id: id,
          actor: user.username,
          created_at: new Date().toISOString()
        });
      } catch {}

      return res.status(200).json({ success: true, deletedId: id });
    } catch (err: any) {
      console.error('[API /api/leads DELETE error]:', err);
      return res.status(500).json({ success: false, error: 'Error deleting lead' });
    }
  }

  // POST: Public website lead capture OR authenticated CRM lead creation
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const authUser = getAuthenticatedUser(req);
    const ip = getClientIp(req);

    // Rate limit unauthenticated public submissions
    if (!authUser) {
      const rate = checkRateLimit(`leads:post:${ip}`, 10, 10 * 60 * 1000);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({
          success: false,
          error: 'Too many requests. Please wait a few minutes or call +91 97144 61172 directly.'
        });
      }
    }

    const body = parseJsonBody(req);

    const rawName = sanitizeText(body.customer_name || body.name, 120);
    const rawPhone = cleanIndianPhone(body.phone || body.phone_number);
    const rawEmail = sanitizeText(body.email, 160);
    const rawCity = sanitizeText(body.city_area || body.city || 'Ahmedabad', 120);
    const rawService = sanitizeText(body.service || 'Modular Kitchen', 100);
    const rawBudget = sanitizeText(body.budget, 60);
    const rawDate = sanitizeText(body.site_visit_date || body.date || body.preferred_date, 20);
    const rawNotes = sanitizeText(body.notes || body.requirements || body.message, 2000);
    const rawSource = sanitizeText(body.source || (body.type === 'visit' ? 'Website - Free Site Visit' : 'Website Lead'), 80);

    if (rawName.length < 2) {
      return res.status(400).json({ success: false, error: 'Please enter a valid full name (minimum 2 characters).' });
    }

    if (!rawPhone || !isValidIndianPhone(rawPhone)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid 10-digit Indian mobile number.' });
    }

    const todayStr = new Date().toISOString().slice(0, 10);

    // Only authenticated users can set arbitrary stages/quotes/partners; public website leads start at Lead or Site Visit
    let initialStage = rawSource.toLowerCase().includes('visit') || rawDate ? 'Site Visit' : 'Lead';
    if (authUser && body.stage && VALID_STAGES.has(body.stage)) {
      initialStage = body.stage;
    }

    const nextAction = authUser && body.next_action
      ? sanitizeText(body.next_action, 300)
      : initialStage === 'Site Visit'
        ? 'Call customer to confirm site visit measurement appointment'
        : 'Initial phone call to qualify requirement and discuss design';

    // 5-Minute Idempotency / Accidental Duplicate Prevention
    if (isSupabaseConfigured()) {
      try {
        const recentLeads = await listWorkspaceRecords('leads', 50);
        const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
        const duplicate = recentLeads.find((l) => {
          if (!l || !l.phone) return false;
          const phoneMatch = cleanIndianPhone(l.phone) === rawPhone;
          const createdTime = new Date(l.created_at || l.timestamp || 0).getTime();
          return phoneMatch && createdTime > fiveMinutesAgo;
        });

        if (duplicate) {
          // Do not expose existing lead PII to unauthenticated callers
          return res.status(200).json({
            success: true,
            deduplicated: true,
            message: 'Inquiry already received! Our workshop team is reviewing your details and will call you shortly.',
            ...(authUser ? { lead: duplicate } : { leadId: duplicate.id })
          });
        }
      } catch (dedupErr) {
        console.warn('[API /api/leads] Deduplication check warning:', dedupErr);
      }
    }

    const leadId = sanitizeText(authUser && body.id ? body.id : '', 80) || `lead-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    const newLead: Record<string, any> = {
      id: leadId,
      customer_name: rawName,
      phone: rawPhone,
      email: rawEmail,
      city_area: rawCity || 'Ahmedabad',
      service: rawService || 'Modular Kitchen',
      budget: rawBudget,
      source: rawSource,
      stage: initialStage,
      next_action: nextAction,
      next_follow_up_date: authUser && isValidDateString(body.next_follow_up_date) ? body.next_follow_up_date : todayStr,
      site_visit_date: isValidDateString(rawDate) ? rawDate : '',
      notes: rawNotes,
      created_at: nowIso,
      updated_at: nowIso,
      created_by: authUser ? authUser.username : 'website'
    };

    if (authUser) {
      if (body.quote_amount !== undefined && body.quote_amount !== '') {
        const qAmt = toFiniteNumber(body.quote_amount, -1);
        if (qAmt >= 0) newLead.quote_amount = qAmt;
      }
      if (body.assigned_to) newLead.assigned_to = sanitizeText(body.assigned_to, 80);
      if (body.partner_id) newLead.partner_id = sanitizeText(body.partner_id, 100);
      if (body.partner_name) newLead.partner_name = sanitizeText(body.partner_name, 120);
      if (body.billing_address) newLead.billing_address = sanitizeText(body.billing_address, 300);
      if (body.gstin) newLead.gstin = sanitizeText(body.gstin, 20).toUpperCase();
    }

    if (isSupabaseConfigured()) {
      await insertWorkspaceRecord('leads', newLead);
      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'lead_captured',
          message: `New lead from ${rawName} (${rawPhone}) for ${rawService} [${rawSource}].`,
          lead_id: leadId,
          actor: authUser ? authUser.username : 'website',
          created_at: nowIso
        });
      } catch {}
    } else {
      return res.status(503).json({ success: false, error: 'Database not configured.' });
    }

    // Trigger Web Push phone notification to all JFS-OS users
    if (!authUser) {
      try {
        await sendPushToAll({
          title: `New JFS Lead: ${rawName}`,
          body: `${rawService} · ${rawCity} (+91 ${rawPhone})`,
          url: `/?leadId=${leadId}`,
          leadId
        });
      } catch (pushErr) {
        console.warn('[API /api/leads] Push notification delivery notice:', pushErr);
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Inquiry recorded successfully in JFS-OS.',
      ...(authUser ? { lead: newLead } : { leadId })
    });
  } catch (err: any) {
    console.error('[API /api/leads POST error]:', err);
    return res.status(500).json({
      success: false,
      error: 'Internal server error recording lead'
    });
  }
}
