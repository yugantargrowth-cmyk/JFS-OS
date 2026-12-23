import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  updateWorkspaceRecord,
  isSupabaseConfigured,
  getSupabaseClient,
  getSingleton,
  WORKSPACE_TABLE
} from './_lib/supabase.js';
import { isAuthConfigured, requireAuth } from './_lib/auth.js';
import { isPushConfigured } from './_lib/push.js';
import { logAuditEvent } from './_lib/audit.js';
import {
  setCorsHeaders,
  parseJsonBody,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone,
  isValidDateString,
  toFiniteNumber
} from './_lib/http.js';

const VALID_STAGES = new Set([
  'Lead', 'Contact', 'Qualify', 'Site Visit', 'Requirement',
  'Quotation', 'Follow-up', 'Negotiation', 'WON', 'Installation',
  'Referral', 'Lost'
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const url = req.url || '';
  const resource =
    (typeof req.query.resource === 'string' && req.query.resource) ||
    (url.includes('/health') ? 'health' : url.includes('/audit') ? 'audit' : 'data');

  if (resource === 'health') {
    const authConfigured = isAuthConfigured();
    const dbConfigured = isSupabaseConfigured();
    const pushConfigured = isPushConfigured();
    let dbConnected = false;
    let dbError: string | null = null;

    if (dbConfigured) {
      try {
        const sb = getSupabaseClient();
        const { error } = await sb.from(WORKSPACE_TABLE).select('id').limit(1);
        if (error) dbError = error.message;
        else dbConnected = true;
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

    return res.status(200).json({
      success: true,
      status: authConfigured && dbConfigured && dbConnected ? 'ok' : 'degraded',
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

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  if (resource === 'audit') {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const entityType = typeof req.query.entity_type === 'string' ? req.query.entity_type.trim() : '';
    const logs = await listWorkspaceRecords('activity_log', limit);
    const filtered = entityType
      ? logs.filter((l) => l.entity_type === entityType || l.type === entityType)
      : logs;
    return res.status(200).json({ success: true, logs: filtered });
  }

  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';

  // GET /api/data?action=backup — Full JSON database backup (admin only)
  if (req.method === 'GET' && action === 'backup') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can export full database backups.' });
    }
    try {
      const tables = [
        'leads', 'contacts', 'partners', 'invoices',
        'commissions', 'commission_rules', 'tasks',
        'projects', 'campaigns', 'expenses', 'activity_log'
      ];
      const backup: Record<string, any[]> = {};
      for (const t of tables) {
        backup[t] = await listWorkspaceRecords(t, 1000);
      }

      await logAuditEvent({
        actor: user.username,
        action: 'export_backup',
        entityType: 'system',
        summary: `Exported full JSON database backup (${Object.values(backup).reduce((s, a) => s + a.length, 0)} records)`
      });

      return res.status(200).json({
        success: true,
        exported_at: new Date().toISOString(),
        exported_by: user.username,
        tables: backup
      });
    } catch (err: any) {
      console.error('[API /api/data backup error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to generate backup.' });
    }
  }

  // POST /api/data?action=import_leads
  if (req.method === 'POST' && action === 'import_leads') {
    try {
      const body = parseJsonBody(req);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const duplicateMode = ['skip', 'update', 'create_new'].includes(body.duplicateMode)
        ? body.duplicateMode
        : 'skip';

      if (rows.length === 0) {
        return res.status(400).json({ success: false, error: 'No rows provided for import.' });
      }
      if (rows.length > 500) {
        return res.status(400).json({ success: false, error: 'Maximum 500 rows per import batch.' });
      }

      const existingLeads = await listWorkspaceRecords('leads', 1000);
      const phoneMap = new Map<string, any>();
      for (const l of existingLeads) {
        if (l.phone) phoneMap.set(cleanIndianPhone(l.phone), l);
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      let created = 0;
      let updated = 0;
      let skipped = 0;
      const failed: Array<{ rowNumber: number; customer_name?: string; phone?: string; reason: string }> = [];

      for (let i = 0; i < rows.length; i++) {
        const raw = rows[i] || {};
        const name = sanitizeText(raw.customer_name || raw.name, 120);
        const phone = cleanIndianPhone(raw.phone);

        if (name.length < 2) {
          failed.push({ rowNumber: i + 1, customer_name: name, phone: raw.phone, reason: 'Missing or invalid customer name (min 2 chars).' });
          continue;
        }
        if (!isValidIndianPhone(phone)) {
          failed.push({ rowNumber: i + 1, customer_name: name, phone: raw.phone, reason: 'Invalid 10-digit Indian mobile number.' });
          continue;
        }

        const existing = phoneMap.get(phone);
        if (existing) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          if (duplicateMode === 'update') {
            const patch: Record<string, any> = {
              updated_at: new Date().toISOString(),
              updated_by: user.username
            };
            if (raw.city_area) patch.city_area = sanitizeText(raw.city_area, 120);
            if (raw.service) patch.service = sanitizeText(raw.service, 100);
            if (raw.budget) patch.budget = sanitizeText(raw.budget, 60);
            if (raw.stage && VALID_STAGES.has(raw.stage)) patch.stage = raw.stage;
            if (raw.notes) patch.notes = sanitizeText(raw.notes, 2000);
            await updateWorkspaceRecord('leads', existing.id, patch);
            updated++;
            continue;
          }
        }

        const now = new Date().toISOString();
        const stage = VALID_STAGES.has(raw.stage) ? raw.stage : 'Lead';
        const followUp = isValidDateString(raw.next_follow_up_date) ? raw.next_follow_up_date : todayStr;
        const quoteAmt = raw.quote_amount !== undefined && raw.quote_amount !== '' ? toFiniteNumber(raw.quote_amount, 0) : undefined;

        const newLead = await insertWorkspaceRecord('leads', {
          id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          customer_name: name,
          phone,
          email: sanitizeText(raw.email, 160),
          city_area: sanitizeText(raw.city_area, 120) || 'Ahmedabad',
          service: sanitizeText(raw.service, 100) || 'Modular Kitchen',
          budget: sanitizeText(raw.budget, 60),
          source: sanitizeText(raw.source, 80) || 'CSV Import',
          stage,
          next_action: sanitizeText(raw.next_action, 300) || 'Initial follow-up call',
          next_follow_up_date: followUp,
          quote_amount: quoteAmt,
          notes: sanitizeText(raw.notes, 2000),
          created_by: user.username,
          created_at: now,
          updated_at: now
        });

        phoneMap.set(phone, newLead);
        created++;
      }

      await logAuditEvent({
        actor: user.username,
        action: 'bulk_import_leads',
        entityType: 'lead',
        summary: `Bulk imported leads: ${created} created, ${updated} updated, ${skipped} skipped, ${failed.length} failed.`
      });

      return res.status(200).json({
        success: true,
        summary: { total: rows.length, created, updated, skipped, failedCount: failed.length },
        failed
      });
    } catch (err: any) {
      console.error('[API /api/data import_leads error]:', err);
      return res.status(500).json({ success: false, error: 'Bulk lead import failed.' });
    }
  }

  return res.status(400).json({ success: false, error: 'Unsupported action.' });
}
