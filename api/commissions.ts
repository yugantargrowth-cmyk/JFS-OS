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
  isValidDateString,
  toFiniteNumber
} from './_lib/http.js';
import { calculateCommission } from './_lib/commission.js';
import { roundCurrency } from './_lib/accounting.js';

const QUALIFYING_STAGES = new Set(['WON', 'Installation', 'Referral']);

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
      const [rules, commissions] = await Promise.all([
        listWorkspaceRecords('commission_rules', 200),
        listWorkspaceRecords('commissions', 500)
      ]);
      return res.status(200).json({ success: true, rules, commissions });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      const resource = sanitizeText(body.resource, 40);

      // Create configurable commission rule (Admin only)
      if (resource === 'rule') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can create commission rules.' });
        }

        const name = sanitizeText(body.name, 120);
        const partnerId = sanitizeText(body.partner_id, 100);
        const partnerName = sanitizeText(body.partner_name, 120);
        const commissionType = body.commission_type;
        const commissionValue = toFiniteNumber(body.commission_value, -1);
        const effectiveDate = isValidDateString(body.effective_date)
          ? body.effective_date
          : new Date().toISOString().slice(0, 10);

        if (!name || name.length < 2) {
          return res.status(400).json({ success: false, error: 'Rule name is required.' });
        }
        if (!['fixed', 'percent_sale', 'percent_profit'].includes(commissionType)) {
          return res.status(400).json({ success: false, error: 'Invalid commission_type.' });
        }
        if (commissionValue < 0) {
          return res.status(400).json({ success: false, error: 'Commission value cannot be negative.' });
        }
        if ((commissionType === 'percent_sale' || commissionType === 'percent_profit') && commissionValue > 100) {
          return res.status(400).json({ success: false, error: 'Percentage cannot exceed 100%.' });
        }

        const categories = Array.isArray(body.eligible_cost_categories)
          ? body.eligible_cost_categories.map((c: any) => sanitizeText(c, 80)).filter(Boolean)
          : ['Raw Materials / Plywood & Laminates', 'Hardware & Fittings', 'Factory Labour', 'Transport & Installation'];

        const nowIso = new Date().toISOString();
        const ruleId = `rule-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

        const newRule = {
          id: ruleId,
          name,
          partner_id: partnerId,
          partner_name: partnerName,
          commission_type: commissionType,
          commission_value: commissionValue,
          eligible_cost_categories: categories,
          effective_date: effectiveDate,
          requires_full_payment: Boolean(body.requires_full_payment),
          requires_admin_approval: body.requires_admin_approval !== false,
          active: body.active !== false,
          notes: sanitizeText(body.notes, 500),
          created_by: user.username,
          created_at: nowIso,
          updated_at: nowIso
        };

        await insertWorkspaceRecord('commission_rules', newRule);
        return res.status(201).json({ success: true, rule: newRule });
      }

      // Calculate & create commission record for a qualifying converted deal
      const partnerId = sanitizeText(body.partner_id, 100);
      const leadId = sanitizeText(body.lead_id, 100);
      const invoiceId = sanitizeText(body.invoice_id, 100);
      const ruleId = sanitizeText(body.rule_id, 100);

      if (!partnerId || !leadId) {
        return res.status(400).json({ success: false, error: 'partner_id and lead_id are required.' });
      }

      const [partner, lead, existingComms] = await Promise.all([
        getWorkspaceRecord('partners', partnerId),
        getWorkspaceRecord('leads', leadId),
        listWorkspaceRecords('commissions', 500)
      ]);

      if (!partner) return res.status(404).json({ success: false, error: 'Partner not found.' });
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found.' });

      if (!QUALIFYING_STAGES.has(lead.stage) && !body.allow_unconverted_override) {
        return res.status(400).json({
          success: false,
          error: `Lead "${lead.customer_name}" is in stage "${lead.stage}". Commission requires a converted sale (WON, Installation, or Referral).`
        });
      }

      // Prevent duplicate commission records for the same partner + lead (+ invoice)
      const duplicate = existingComms.find(
        (c) =>
          c.status !== 'cancelled' &&
          c.partner_id === partnerId &&
          c.lead_id === leadId &&
          (invoiceId ? c.invoice_id === invoiceId : true)
      );
      if (duplicate) {
        return res.status(409).json({
          success: false,
          error: `Commission record ${duplicate.id} already exists for this partner and deal.`
        });
      }

      let invoice: any = null;
      if (invoiceId) {
        invoice = await getWorkspaceRecord('invoices', invoiceId);
        if (!invoice) return res.status(404).json({ success: false, error: 'Linked invoice not found.' });
        if (invoice.status === 'cancelled') {
          return res.status(400).json({ success: false, error: 'Cannot create commission for a cancelled invoice.' });
        }
      }

      let rule: any = null;
      if (ruleId) {
        rule = await getWorkspaceRecord('commission_rules', ruleId);
      }

      const commissionType = body.commission_type || rule?.commission_type || partner.commission_type || 'percent_sale';
      const commissionValue =
        body.commission_value !== undefined
          ? toFiniteNumber(body.commission_value, 0)
          : (rule?.commission_value ?? partner.commission_value ?? 0);

      const saleValue =
        body.sale_value !== undefined
          ? toFiniteNumber(body.sale_value, 0)
          : Number(invoice?.taxable_value ?? invoice?.total_amount ?? lead.quote_amount ?? 0);

      const calc = calculateCommission({
        commission_type: commissionType,
        commission_value: commissionValue,
        sale_value: saleValue,
        eligible_cost_breakdown: body.eligible_cost_breakdown,
        eligible_cost: body.eligible_cost,
        manual_adjustment: body.manual_adjustment
      });

      if (calc.ok === false) {
        return res.status(400).json({ success: false, error: 'error' in calc ? calc.error : 'Invalid commission calculation.' });
      }

      const nowIso = new Date().toISOString();
      const commId = `comm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

      const newCommission = {
        id: commId,
        partner_id: partner.id,
        partner_name: partner.name,
        lead_id: lead.id,
        customer_name: lead.customer_name,
        invoice_id: invoice?.id || '',
        invoice_number: invoice?.invoice_number || '',
        rule_id: rule?.id || '',
        rule_name: rule?.name || 'Partner Default Agreement',
        ...calc.result,
        adjustment_reason: sanitizeText(body.adjustment_reason, 300),
        status: 'pending',
        created_by: user.username,
        created_at: nowIso,
        updated_at: nowIso
      };

      await insertWorkspaceRecord('commissions', newCommission);

      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'commission_calculated',
          message: `${user.displayName} calculated ₹${calc.result.final_amount} commission for ${partner.name} on ${lead.customer_name}.`,
          commission_id: commId,
          partner_id: partner.id,
          lead_id: lead.id,
          actor: user.username,
          created_at: nowIso
        });
      } catch {}

      return res.status(201).json({ success: true, commission: newCommission });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody(req);
      const id = sanitizeText(body.id || (req.query.id as string), 100);
      const action = sanitizeText(body.action, 40);

      if (!id) return res.status(400).json({ success: false, error: 'Commission id is required.' });

      if (action === 'toggle_rule') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can modify commission rules.' });
        }
        const rule = await getWorkspaceRecord('commission_rules', id);
        if (!rule) return res.status(404).json({ success: false, error: 'Commission rule not found.' });
        const updatedRule = await updateWorkspaceRecord('commission_rules', id, {
          active: !rule.active,
          updated_at: new Date().toISOString()
        });
        return res.status(200).json({ success: true, rule: updatedRule });
      }

      const existing = await getWorkspaceRecord('commissions', id);
      if (!existing) return res.status(404).json({ success: false, error: 'Commission record not found.' });

      const nowIso = new Date().toISOString();

      if (action === 'approve') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can approve commissions.' });
        }
        if (existing.status !== 'pending' && existing.status !== 'disputed') {
          return res.status(400).json({ success: false, error: `Cannot approve commission in status "${existing.status}".` });
        }
        const updated = await updateWorkspaceRecord('commissions', id, {
          status: 'approved',
          approved_by: user.username,
          approved_at: nowIso,
          updated_at: nowIso
        });
        return res.status(200).json({ success: true, commission: updated });
      }

      if (action === 'pay') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can record commission payouts.' });
        }
        if (existing.status === 'paid') {
          return res.status(409).json({ success: false, error: 'Commission is already marked as paid (double-payment prevented).' });
        }
        if (existing.status !== 'approved') {
          return res.status(400).json({ success: false, error: 'Commission must be approved before payment.' });
        }

        const paidDate = isValidDateString(body.paid_date) ? body.paid_date : new Date().toISOString().slice(0, 10);
        const ref = sanitizeText(body.payment_reference, 100);
        if (!ref) {
          return res.status(400).json({ success: false, error: 'Payment reference is required.' });
        }

        const updated = await updateWorkspaceRecord('commissions', id, {
          status: 'paid',
          paid_amount: roundCurrency(Number(existing.final_amount || 0)),
          paid_date: paidDate,
          payment_reference: ref,
          paid_by: user.username,
          updated_at: nowIso
        });

        try {
          await insertWorkspaceRecord('activity_log', {
            type: 'commission_paid',
            message: `${user.displayName} paid ₹${existing.final_amount} commission to ${existing.partner_name} (Ref: ${ref}).`,
            commission_id: id,
            actor: user.username,
            created_at: nowIso
          });
        } catch {}

        return res.status(200).json({ success: true, commission: updated });
      }

      if (action === 'adjust') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can manually adjust commissions.' });
        }
        if (existing.status === 'paid') {
          return res.status(400).json({ success: false, error: 'Cannot adjust an already paid commission.' });
        }
        const adjustment = roundCurrency(toFiniteNumber(body.manual_adjustment, 0));
        const reason = sanitizeText(body.adjustment_reason, 300);
        if (!reason || reason.length < 3) {
          return res.status(400).json({ success: false, error: 'Adjustment reason is required.' });
        }
        const finalAmount = roundCurrency(Math.max(0, Number(existing.calculated_amount || 0) + adjustment));
        const updated = await updateWorkspaceRecord('commissions', id, {
          manual_adjustment: adjustment,
          adjustment_reason: reason,
          final_amount: finalAmount,
          updated_at: nowIso
        });
        return res.status(200).json({ success: true, commission: updated });
      }

      if (action === 'dispute') {
        if (existing.status === 'paid') {
          return res.status(400).json({ success: false, error: 'Cannot dispute a paid commission.' });
        }
        const reason = sanitizeText(body.dispute_reason, 300);
        if (!reason) return res.status(400).json({ success: false, error: 'Dispute reason is required.' });
        const updated = await updateWorkspaceRecord('commissions', id, {
          status: 'disputed',
          dispute_reason: reason,
          updated_at: nowIso
        });
        return res.status(200).json({ success: true, commission: updated });
      }

      return res.status(400).json({ success: false, error: 'Unsupported PATCH action.' });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[API /api/commissions error]:', err);
    return res.status(500).json({ success: false, error: 'Internal server error processing commission request' });
  }
}
