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
  isValidDateString,
  toFiniteNumber
} from './_lib/http.js';
import { calculateInvoiceTotals, deriveInvoiceStatus, roundCurrency } from './_lib/accounting.js';

const VALID_PAYMENT_METHODS = new Set(['UPI', 'Bank Transfer', 'Cash', 'Cheque', 'Card', 'Other']);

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
      const id = sanitizeText(req.query.id as string, 100);
      if (id) {
        const inv = await getWorkspaceRecord('invoices', id);
        if (!inv) return res.status(404).json({ success: false, error: 'Invoice not found.' });
        return res.status(200).json({ success: true, invoice: inv });
      }

      const rawInvoices = await listWorkspaceRecords('invoices', 300);
      const todayStr = new Date().toISOString().slice(0, 10);
      const invoices = rawInvoices.map((inv) => ({
        ...inv,
        status: deriveInvoiceStatus({
          total_amount: Number(inv.total_amount || 0),
          paid_amount: Number(inv.paid_amount || 0),
          due_date: inv.due_date || '',
          current_status: inv.status,
          todayStr
        })
      }));

      return res.status(200).json({ success: true, invoices });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      const leadId = sanitizeText(body.lead_id, 100);
      const customerName = sanitizeText(body.customer_name, 120);
      const customerPhone = cleanIndianPhone(body.customer_phone);
      const customerEmail = sanitizeText(body.customer_email, 160);
      const billingAddress = sanitizeText(body.billing_address, 300);
      const customerGstin = sanitizeText(body.customer_gstin, 20).toUpperCase();
      const invoiceDate = isValidDateString(body.invoice_date)
        ? body.invoice_date
        : new Date().toISOString().slice(0, 10);
      const dueDate = isValidDateString(body.due_date) ? body.due_date : invoiceDate;

      if (!customerName || customerName.length < 2) {
        return res.status(400).json({ success: false, error: 'Customer name is required.' });
      }
      if (!billingAddress || billingAddress.length < 4) {
        return res.status(400).json({ success: false, error: 'Billing address is required.' });
      }

      const calc = calculateInvoiceTotals({
        items: body.items,
        discount_amount: body.discount_amount,
        gst_treatment: body.gst_treatment,
        tax_rate: body.tax_rate
      });

      if (calc.ok === false) {
        return res.status(400).json({ success: false, error: 'error' in calc ? calc.error : 'Invalid invoice calculation.' });
      }

      const existingInvoices = await listWorkspaceRecords('invoices', 500);
      let invoiceNumber = sanitizeText(body.invoice_number, 40).toUpperCase();

      if (!invoiceNumber) {
        const year = invoiceDate.slice(0, 4);
        const seq = existingInvoices.length + 1;
        invoiceNumber = `JFS-${year}-${String(seq).padStart(4, '0')}`;
      }

      // Prevent duplicate invoice numbers
      const duplicateNum = existingInvoices.find(
        (inv) => String(inv.invoice_number || '').toUpperCase() === invoiceNumber
      );
      if (duplicateNum) {
        return res.status(409).json({
          success: false,
          error: `Invoice number ${invoiceNumber} already exists.`
        });
      }

      // Link partner from lead if lead_id is provided
      let partnerId = sanitizeText(body.partner_id, 100);
      let partnerName = sanitizeText(body.partner_name, 120);
      if (leadId) {
        const lead = await getWorkspaceRecord('leads', leadId);
        if (lead) {
          partnerId = partnerId || lead.partner_id || '';
          partnerName = partnerName || lead.partner_name || '';
        }
      }

      const nowIso = new Date().toISOString();
      const invoiceId = `inv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const totalAmount = calc.totals.total_amount;
      const status = deriveInvoiceStatus({
        total_amount: totalAmount,
        paid_amount: 0,
        due_date: dueDate
      });

      const newInvoice = {
        id: invoiceId,
        invoice_number: invoiceNumber,
        lead_id: leadId,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        billing_address: billingAddress,
        customer_gstin: customerGstin,
        invoice_date: invoiceDate,
        due_date: dueDate,
        ...calc.totals,
        paid_amount: 0,
        outstanding_balance: totalAmount,
        status,
        payments: [],
        notes: sanitizeText(body.notes, 1000),
        payment_terms: sanitizeText(
          body.payment_terms || '40% advance on confirmation, 50% on factory dispatch, 10% on handover.',
          500
        ),
        partner_id: partnerId,
        partner_name: partnerName,
        created_by: user.username,
        created_at: nowIso,
        updated_at: nowIso
      };

      await insertWorkspaceRecord('invoices', newInvoice);

      try {
        await insertWorkspaceRecord('activity_log', {
          type: 'invoice_created',
          message: `${user.displayName} created invoice ${invoiceNumber} for ${customerName} (₹${totalAmount}).`,
          invoice_id: invoiceId,
          lead_id: leadId,
          actor: user.username,
          created_at: nowIso
        });
      } catch {}

      return res.status(201).json({ success: true, invoice: newInvoice });
    }

    if (req.method === 'PATCH') {
      const body = parseJsonBody(req);
      const id = sanitizeText(body.id || (req.query.id as string), 100);
      const action = sanitizeText(body.action, 40);

      if (!id) return res.status(400).json({ success: false, error: 'Invoice id is required.' });
      const existing = await getWorkspaceRecord('invoices', id);
      if (!existing) return res.status(404).json({ success: false, error: 'Invoice not found.' });

      if (action === 'record_payment') {
        if (existing.status === 'cancelled') {
          return res.status(400).json({ success: false, error: 'Cannot record payment on a cancelled invoice.' });
        }

        const amount = roundCurrency(toFiniteNumber(body.amount, -1));
        if (amount <= 0) {
          return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero.' });
        }

        const currentBalance = roundCurrency(Number(existing.total_amount || 0) - Number(existing.paid_amount || 0));
        if (amount > currentBalance + 0.01) {
          return res.status(400).json({
            success: false,
            error: `Payment ₹${amount} exceeds outstanding balance ₹${currentBalance}.`
          });
        }

        const paymentDate = isValidDateString(body.payment_date)
          ? body.payment_date
          : new Date().toISOString().slice(0, 10);
        const method = VALID_PAYMENT_METHODS.has(body.method) ? body.method : 'UPI';
        const nowIso = new Date().toISOString();

        const newPayment = {
          id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
          amount,
          payment_date: paymentDate,
          method,
          reference: sanitizeText(body.reference, 100),
          notes: sanitizeText(body.notes, 300),
          recorded_by: user.username,
          recorded_at: nowIso
        };

        const updatedPayments = [...(Array.isArray(existing.payments) ? existing.payments : []), newPayment];
        const newPaidAmount = roundCurrency(Number(existing.paid_amount || 0) + amount);
        const newBalance = roundCurrency(Math.max(0, Number(existing.total_amount || 0) - newPaidAmount));
        const newStatus = deriveInvoiceStatus({
          total_amount: Number(existing.total_amount || 0),
          paid_amount: newPaidAmount,
          due_date: existing.due_date || ''
        });

        const updated = await updateWorkspaceRecord('invoices', id, {
          payments: updatedPayments,
          paid_amount: newPaidAmount,
          outstanding_balance: newBalance,
          status: newStatus,
          updated_at: nowIso
        });

        try {
          await insertWorkspaceRecord('activity_log', {
            type: 'invoice_payment',
            message: `${user.displayName} recorded ₹${amount} (${method}) on ${existing.invoice_number}. Balance: ₹${newBalance}.`,
            invoice_id: id,
            actor: user.username,
            created_at: nowIso
          });
        } catch {}

        return res.status(200).json({ success: true, invoice: updated });
      }

      if (action === 'cancel') {
        if (user.role !== 'admin') {
          return res.status(403).json({ success: false, error: 'Only admins can cancel issued invoices.' });
        }
        if (existing.status === 'cancelled') {
          return res.status(400).json({ success: false, error: 'Invoice is already cancelled.' });
        }

        const reason = sanitizeText(body.reason || body.cancellation_reason, 300);
        if (reason.length < 3) {
          return res.status(400).json({ success: false, error: 'Cancellation reason is required.' });
        }

        const nowIso = new Date().toISOString();
        const creditNoteNumber = `CN-${existing.invoice_number}`;

        const updated = await updateWorkspaceRecord('invoices', id, {
          status: 'cancelled',
          cancellation_reason: reason,
          credit_note_number: creditNoteNumber,
          cancelled_by: user.username,
          cancelled_at: nowIso,
          updated_at: nowIso
        });

        try {
          await insertWorkspaceRecord('activity_log', {
            type: 'invoice_cancelled',
            message: `${user.displayName} cancelled ${existing.invoice_number} (Credit Note ${creditNoteNumber}): ${reason}`,
            invoice_id: id,
            actor: user.username,
            created_at: nowIso
          });
        } catch {}

        return res.status(200).json({ success: true, invoice: updated });
      }

      return res.status(400).json({ success: false, error: 'Unsupported PATCH action.' });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[API /api/invoices error]:', err);
    return res.status(500).json({ success: false, error: 'Internal server error processing invoice request' });
  }
}
