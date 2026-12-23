import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp, AlertTriangle, FileText, Factory, CheckSquare, Activity, Plus, Trash2
} from 'lucide-react';
import { Lead, Invoice, StudioTask, ProductionProject, ExpenseRecord } from '../lib/types';
import { AuthUser } from '../lib/auth';

interface DashboardModuleProps {
  leads: Lead[];
  user: AuthUser;
  onNavigate: (tab: any) => void;
}

function fmtINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(amount || 0);
}

export default function DashboardModule({ leads, user, onNavigate }: DashboardModuleProps) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [tasks, setTasks] = useState<StudioTask[]>([]);
  const [projects, setProjects] = useState<ProductionProject[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Quick Expense Form
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseRecord['category']>('Material');
  const [expAmount, setExpAmount] = useState('');
  const [expVendor, setExpVendor] = useState('');

  const today = new Date().toISOString().slice(0, 10);

  async function loadAll() {
    setLoading(true);
    try {
      const [invRes, expRes, opsRes, audRes] = await Promise.all([
        fetch('/api/invoices', { credentials: 'include' }),
        fetch('/api/expenses', { credentials: 'include' }),
        fetch('/api/operations?type=all', { credentials: 'include' }),
        fetch('/api/audit?limit=15', { credentials: 'include' })
      ]);
      const [invData, expData, opsData, audData] = await Promise.all([
        invRes.json(),
        expRes.json(),
        opsRes.json(),
        audRes.json()
      ]);
      if (invRes.ok && invData.success) setInvoices(invData.invoices || []);
      if (expRes.ok && expData.success) setExpenses(expData.expenses || []);
      if (opsRes.ok && opsData.success) {
        setTasks(opsData.tasks || []);
        setProjects(opsData.projects || []);
      }
      if (audRes.ok && audData.success) setAuditLogs(audData.logs || []);
    } catch {}
    finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const metrics = useMemo(() => {
    const activeInvoices = invoices.filter((i) => i.status !== 'cancelled');
    const totalBilled = activeInvoices.reduce((s, i) => s + (i.total_amount || 0), 0);
    const totalCollected = activeInvoices.reduce((s, i) => s + (i.paid_amount || 0), 0);
    const totalOutstanding = activeInvoices.reduce((s, i) => s + (i.outstanding_balance || 0), 0);
    const totalExpenses = expenses.reduce((s, e) => s + (e.amount || 0), 0);
    const wonCount = leads.filter((l) => ['WON', 'Installation', 'Referral'].includes(l.stage)).length;
    const conversionRate = leads.length > 0 ? Math.round((wonCount / leads.length) * 100) : 0;
    const overdueFollowups = leads.filter(
      (l) => !['WON', 'Lost', 'Referral'].includes(l.stage) && l.next_follow_up_date && l.next_follow_up_date < today
    ).length;
    const openTasks = tasks.filter((t) => t.status !== 'done').length;

    return {
      totalBilled,
      totalCollected,
      totalOutstanding,
      totalExpenses,
      netCashflow: totalCollected - totalExpenses,
      wonCount,
      conversionRate,
      overdueFollowups,
      openTasks,
      activeProjects: projects.length
    };
  }, [invoices, expenses, leads, tasks, projects, today]);

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!expTitle.trim() || !expAmount) return;
    const res = await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        title: expTitle,
        category: expCategory,
        amount: Number(expAmount),
        vendor_name: expVendor
      })
    });
    if (res.ok) {
      setExpTitle('');
      setExpAmount('');
      setExpVendor('');
      await loadAll();
    }
  }

  async function handleDeleteExpense(id: string) {
    if (!window.confirm('Delete this expense record?')) return;
    const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    if (res.ok) await loadAll();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h2 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <TrendingUp size={18} style={{ color: 'var(--accent-2)' }} /> Executive Business & Operations Overview
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
          Real-time financial, pipeline, production, and audit metrics from the authoritative JFS-OS database.
        </p>
      </div>

      {loading && <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Refreshing live metrics…</div>}

      <div className="kpi-grid">
        <div className="kpi-card" onClick={() => onNavigate('invoices')} style={{ ['--kpi-accent' as any]: '#38a169' }}>
          <div className="kpi-val">{fmtINR(metrics.totalCollected)}</div>
          <div className="kpi-label">Collected Revenue</div>
          <div className="kpi-sub">Billed: {fmtINR(metrics.totalBilled)}</div>
        </div>
        <div className="kpi-card" onClick={() => onNavigate('invoices')} style={{ ['--kpi-accent' as any]: '#d69e2e' }}>
          <div className="kpi-val">{fmtINR(metrics.totalOutstanding)}</div>
          <div className="kpi-label">Outstanding Receivables</div>
          <div className="kpi-sub">Across active invoices</div>
        </div>
        <div className="kpi-card" style={{ ['--kpi-accent' as any]: '#e53e3e' }}>
          <div className="kpi-val">{fmtINR(metrics.totalExpenses)}</div>
          <div className="kpi-label">Recorded Expenses</div>
          <div className="kpi-sub">Net Cashflow: {fmtINR(metrics.netCashflow)}</div>
        </div>
        <div className="kpi-card" onClick={() => onNavigate('crm')} style={{ ['--kpi-accent' as any]: '#3182ce' }}>
          <div className="kpi-val">{metrics.conversionRate}%</div>
          <div className="kpi-label">Lead Conversion</div>
          <div className="kpi-sub">{metrics.wonCount} won of {leads.length} leads</div>
        </div>
        <div className="kpi-card" onClick={() => onNavigate('crm')} style={{ ['--kpi-accent' as any]: '#e53e3e' }}>
          <div className="kpi-val" style={{ color: metrics.overdueFollowups > 0 ? '#fc8181' : undefined }}>
            {metrics.overdueFollowups}
          </div>
          <div className="kpi-label">Overdue Follow-ups</div>
          <div className="kpi-sub">Action required</div>
        </div>
        <div className="kpi-card" onClick={() => onNavigate('operations')} style={{ ['--kpi-accent' as any]: 'var(--accent-2)' }}>
          <div className="kpi-val">{metrics.openTasks} / {metrics.activeProjects}</div>
          <div className="kpi-label">Tasks / Work Orders</div>
          <div className="kpi-sub">Open studio operations</div>
        </div>
      </div>

      {/* Expense Tracker */}
      <div className="guide-box">
        <strong style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
          <FileText size={15} style={{ color: 'var(--accent)' }} /> Studio Expense Log
        </strong>
        <form onSubmit={handleAddExpense} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <input
            className="form-input"
            style={{ flex: '2 1 180px' }}
            placeholder="Expense description (e.g. CenturyPly 18mm)"
            required
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
          />
          <select
            className="form-select"
            style={{ flex: '1 1 130px' }}
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value as any)}
          >
            <option value="Material">Material</option>
            <option value="Labor">Labor</option>
            <option value="Transport">Transport</option>
            <option value="Marketing">Marketing</option>
            <option value="Rent & Utilities">Rent & Utilities</option>
            <option value="Other">Other</option>
          </select>
          <input
            type="number"
            min="1"
            className="form-input"
            style={{ flex: '1 1 110px' }}
            placeholder="Amount (₹)"
            required
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
          />
          <input
            className="form-input"
            style={{ flex: '1 1 130px' }}
            placeholder="Vendor (optional)"
            value={expVendor}
            onChange={(e) => setExpVendor(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            <Plus size={13} /> Record Expense
          </button>
        </form>

        {expenses.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--muted)' }}>No expenses recorded yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
            {expenses.slice(0, 10).map((ex) => (
              <div key={ex.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', padding: '6px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px' }}>
                <div>
                  <strong>{ex.title}</strong> <span className="tag-pill">{ex.category}</span>
                  <span style={{ color: 'var(--muted)', marginLeft: '8px' }}>{ex.expense_date}{ex.vendor_name ? ` · ${ex.vendor_name}` : ''}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <strong>{fmtINR(ex.amount)}</strong>
                  {user.role === 'admin' && (
                    <button className="btn btn-danger btn-sm" onClick={() => handleDeleteExpense(ex.id)}>
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit & Activity Feed */}
      <div className="guide-box">
        <strong style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
          <Activity size={15} style={{ color: 'var(--accent-2)' }} /> Recent System Activity & Audit Feed
        </strong>
        {auditLogs.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--muted)' }}>No audit events recorded yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
            {auditLogs.map((log, i) => (
              <div key={log.id || i} style={{ fontSize: '12px', padding: '6px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.02)', display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                <span>
                  <strong style={{ color: 'var(--accent-2)' }}>{log.actor || 'system'}</strong>: {log.message}
                </span>
                <span style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                  {(log.created_at || '').slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Alerts */}
      {metrics.overdueFollowups > 0 && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.12)', border: '1px solid rgba(229,62,62,0.4)', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={15} style={{ color: '#fc8181' }} />
          You have <strong>{metrics.overdueFollowups}</strong> overdue lead follow-ups. Open the CRM tab to action them today.
        </div>
      )}
    </div>
  );
}
