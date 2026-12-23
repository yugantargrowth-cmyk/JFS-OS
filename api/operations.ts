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
import { setCorsHeaders, parseJsonBody, sanitizeText, isValidDateString, toFiniteNumber } from './_lib/http.js';

const VALID_EXPENSE_CATEGORIES = new Set([
  'Material',
  'Labor',
  'Transport',
  'Marketing',
  'Rent & Utilities',
  'Other'
]);

const VALID_TASK_STATUS = new Set(['todo', 'in_progress', 'done']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const VALID_PRODUCTION_STAGES = new Set([
  'Design',
  'Sourcing',
  'Manufacturing',
  'Finishing',
  'Dispatch',
  'Installation'
]);

const DEFAULT_CHECKLIST = [
  { id: 'qc_1', label: 'Dimensions & finish verified against approved drawing', checked: false },
  { id: 'qc_2', label: 'Hardware, hinges & channels tested', checked: false },
  { id: 'qc_3', label: 'Edge banding & surface polish inspected', checked: false },
  { id: 'qc_4', label: 'Packaging & hardware kit ready for dispatch', checked: false }
];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, PATCH, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  if (!isSupabaseConfigured()) {
    return res.status(503).json({ success: false, error: 'Database not configured.' });
  }

  const url = req.url || '';
  const type =
    (typeof req.query.type === 'string' && req.query.type) ||
    (url.includes('/expenses') ? 'expense' : 'all');

  if (type === 'expense') {
    if (req.method === 'GET') {
      const expenses = await listWorkspaceRecords('expenses', 300);
      return res.status(200).json({ success: true, expenses });
    }
    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      const title = sanitizeText(body.title, 140);
      const amount = toFiniteNumber(body.amount, -1);
      const category = VALID_EXPENSE_CATEGORIES.has(body.category) ? body.category : 'Other';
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
    }
    if (req.method === 'DELETE') {
      if (user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Only admins can delete expense records.' });
      }
      const id = sanitizeText(req.query.id as string, 100);
      if (!id) return res.status(400).json({ success: false, error: 'Expense id is required.' });
      await deleteWorkspaceRecord('expenses', id);
      return res.status(200).json({ success: true, deletedId: id });
    }
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  if (req.method === 'GET') {
    try {
      const tasks = type === 'projects' ? [] : await listWorkspaceRecords('tasks', 300);
      const projects = type === 'tasks' ? [] : await listWorkspaceRecords('projects', 200);
      return res.status(200).json({ success: true, tasks, projects });
    } catch (err: any) {
      console.error('[API /api/operations GET error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to load studio operations.' });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = parseJsonBody(req);
      const now = new Date().toISOString();

      if (type === 'project') {
        const projectName = sanitizeText(body.project_name, 140);
        const customerName = sanitizeText(body.customer_name, 120);
        if (projectName.length < 2 || customerName.length < 2) {
          return res.status(400).json({ success: false, error: 'Project name and customer name are required.' });
        }
        const stage = VALID_PRODUCTION_STAGES.has(body.stage) ? body.stage : 'Design';
        const project = await insertWorkspaceRecord('projects', {
          id: `prj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          project_name: projectName,
          lead_id: sanitizeText(body.lead_id, 100),
          customer_name: customerName,
          customer_phone: sanitizeText(body.customer_phone, 20),
          service: sanitizeText(body.service, 100) || 'Modular Kitchen',
          stage,
          assigned_to: sanitizeText(body.assigned_to, 80),
          target_handover_date: isValidDateString(body.target_handover_date) ? body.target_handover_date : '',
          dispatch_ready: false,
          checklist: DEFAULT_CHECKLIST,
          notes: sanitizeText(body.notes, 1000),
          created_by: user.username,
          created_at: now,
          updated_at: now
        });

        await logAuditEvent({
          actor: user.username,
          action: 'create_project',
          entityType: 'project',
          entityId: project.id,
          summary: `Created production work order: ${projectName} for ${customerName}`
        });

        return res.status(201).json({ success: true, project });
      }

      // Default: create task
      const title = sanitizeText(body.title, 160);
      if (title.length < 2) {
        return res.status(400).json({ success: false, error: 'Task title is required.' });
      }
      const dueDate = isValidDateString(body.due_date)
        ? body.due_date
        : now.slice(0, 10);
      const task = await insertWorkspaceRecord('tasks', {
        id: `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        description: sanitizeText(body.description, 1000),
        assigned_to: sanitizeText(body.assigned_to, 80) || user.displayName,
        due_date: dueDate,
        priority: VALID_PRIORITIES.has(body.priority) ? body.priority : 'medium',
        status: VALID_TASK_STATUS.has(body.status) ? body.status : 'todo',
        lead_id: sanitizeText(body.lead_id, 100),
        customer_name: sanitizeText(body.customer_name, 120),
        project_id: sanitizeText(body.project_id, 100),
        created_by: user.username,
        created_at: now,
        updated_at: now
      });

      await logAuditEvent({
        actor: user.username,
        action: 'create_task',
        entityType: 'task',
        entityId: task.id,
        summary: `Created studio task: ${title}`
      });

      return res.status(201).json({ success: true, task });
    } catch (err: any) {
      console.error('[API /api/operations POST error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to create operation record.' });
    }
  }

  if (req.method === 'PATCH') {
    try {
      const body = parseJsonBody(req);
      const id = sanitizeText(body.id || (req.query.id as string), 100);
      if (!id) return res.status(400).json({ success: false, error: 'Record id is required.' });

      const table = type === 'project' ? 'projects' : 'tasks';
      const existing = await getWorkspaceRecord(table, id);
      if (!existing) return res.status(404).json({ success: false, error: 'Record not found.' });

      const patch: Record<string, any> = { updated_at: new Date().toISOString() };

      if (table === 'projects') {
        if (body.stage !== undefined && VALID_PRODUCTION_STAGES.has(body.stage)) patch.stage = body.stage;
        if (body.assigned_to !== undefined) patch.assigned_to = sanitizeText(body.assigned_to, 80);
        if (body.target_handover_date !== undefined) patch.target_handover_date = sanitizeText(body.target_handover_date, 20);
        if (body.notes !== undefined) patch.notes = sanitizeText(body.notes, 1000);
        if (Array.isArray(body.checklist)) {
          patch.checklist = body.checklist.map((item: any) => ({
            id: sanitizeText(item.id, 40),
            label: sanitizeText(item.label, 200),
            checked: Boolean(item.checked)
          }));
          patch.dispatch_ready = patch.checklist.length > 0 && patch.checklist.every((i: any) => i.checked);
        } else if (body.dispatch_ready !== undefined) {
          patch.dispatch_ready = Boolean(body.dispatch_ready);
        }
      } else {
        if (body.status !== undefined && VALID_TASK_STATUS.has(body.status)) patch.status = body.status;
        if (body.priority !== undefined && VALID_PRIORITIES.has(body.priority)) patch.priority = body.priority;
        if (body.title !== undefined) patch.title = sanitizeText(body.title, 160);
        if (body.assigned_to !== undefined) patch.assigned_to = sanitizeText(body.assigned_to, 80);
        if (body.due_date !== undefined && isValidDateString(body.due_date)) patch.due_date = body.due_date;
        if (body.description !== undefined) patch.description = sanitizeText(body.description, 1000);
      }

      const updated = await updateWorkspaceRecord(table, id, patch);
      return res.status(200).json({ success: true, [table === 'projects' ? 'project' : 'task']: updated });
    } catch (err: any) {
      console.error('[API /api/operations PATCH error]:', err);
      return res.status(500).json({ success: false, error: 'Failed to update operation record.' });
    }
  }

  if (req.method === 'DELETE') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can delete tasks or projects.' });
    }
    const id = sanitizeText(req.query.id as string, 100);
    if (!id) return res.status(400).json({ success: false, error: 'Record id is required.' });
    const table = type === 'project' ? 'projects' : 'tasks';
    await deleteWorkspaceRecord(table, id);
    return res.status(200).json({ success: true, deletedId: id });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
