import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  insertWorkspaceRecord,
  listWorkspaceRecords,
  deleteWorkspaceRecord,
  isSupabaseConfigured
} from './lib/supabase';
import { requireAuth } from './lib/auth';
import { logAuditEvent } from './lib/audit';
import { setCorsHeaders, parseJsonBody, sanitizeText, isValidDateString, toFiniteNumber } from './lib/http';

const VALID_CATEGORIES = new Set([
  'Material',
  'Labor',
  'Transport',
  'Marketing',
  'Rent & Utilities',
  'Other'
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  if (req.method === 'GET') {
    try {
      const expenses = await listWorkspaceRecords('expenses', 300);
      return res.status(200).json({ success: true, expenses });
    } catch (err: any) {
      console.error('[API /api/expenses GET error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to load expenses.' });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = parseJsonBody(req);
      const title = sanitizeText(body.title, 140);
      const amount = toFiniteNumber(body.amount, -1);
      const category = VALID_CATEGORIES.has(body.category) ? body.category : 'Other';
      const expenseDate = isValidDateString(body.expense_date)
        ? body.expense_date
        : new Date().toISOString().slice(0, 10);

      if (title.length < 2) {
        return res.status(400).json({ success: false, error: 'Expense title is required.' });
      }
      if (amount <= 0) {
        return res.status(400).json({ success: false, error: 'Expense amount must be greater than 0.' });
      }

      const now = new Date().toISOString();
      const expense = await insertWorkspaceRecord('expenses', {
        id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        category,
        amount,
        expense_date: expenseDate,
        vendor_name: sanitizeText(body.vendor_name, 120),
        lead_id: sanitizeText(body.lead_id, 100),
        notes: sanitizeText(body.notes, 500),
        created_by: user.username,
        created_at: now,
        updated_at: now
      });

      await logAuditEvent({
        actor: user.username,
        action: 'create_expense',
        entityType: 'expense',
        entityId: expense.id,
        summary: `Recorded ${category} expense: ${title} (₹${amount})`
      });

      return res.status(201).json({ success: true, expense });
    } catch (err: any) {
      console.error('[API /api/expenses POST error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to record expense.' });
    }
  }

  if (req.method === 'DELETE') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can delete expense records.' });
    }
    const id = sanitizeText(req.query.id as string, 100);
    if (!id) return res.status(400).json({ success: false, error: 'Expense id is required.' });
    await deleteWorkspaceRecord('expenses', id);
    await logAuditEvent({
      actor: user.username,
      action: 'delete_expense',
      entityType: 'expense',
      entityId: id,
      summary: `Deleted expense ${id}`
    });
    return res.status(200).json({ success: true, deletedId: id });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
