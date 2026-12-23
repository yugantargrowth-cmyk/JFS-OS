import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, Plus, CheckCircle2, AlertCircle, X, Award,
  IndianRupee, ShieldCheck, Edit2, Power
} from 'lucide-react';
import {
  Partner, PartnerType, CommissionBasis, CommissionRule, CommissionRecord, Lead, Invoice
} from '../lib/types';
import { AuthUser } from '../lib/auth';
import { getTodayDateString } from '../lib/leadStore';

interface PartnersModuleProps {
  leads: Lead[];
  user: AuthUser;
  onLeadModified: () => void;
}

interface EnrichedPartner extends Partner {
  stats?: {
    referred_count: number;
    converted_count: number;
    total_sales_value: number;
    total_commission: number;
    paid_commission: number;
  };
}

function fmtINR(amount?: number): string {
  if (!amount || isNaN(amount)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(amount);
}

export default function PartnersModule({ leads, user, onLeadModified }: PartnersModuleProps) {
  const [subTab, setSubTab] = useState<'partners' | 'commissions' | 'rules'>('partners');
  const [partners, setPartners] = useState<EnrichedPartner[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Add/Edit Partner Modal
  const [isPartnerModalOpen, setIsPartnerModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pCompany, setPCompany] = useState('');
  const [pType, setPType] = useState<PartnerType>('Builder');
  const [pArea, setPArea] = useState('Ahmedabad');
  const [pCommType, setPCommType] = useState<CommissionBasis>('percent_sale');
  const [pCommValue, setPCommValue] = useState('2');
  const [pNotes, setPNotes] = useState('');

  // Assign Referral Modal
  const [assignPartner, setAssignPartner] = useState<EnrichedPartner | null>(null);
  const [assignLeadId, setAssignLeadId] = useState('');
  const [forceOverride, setForceOverride] = useState(false);

  // Calculate Commission Modal
  const [isCalcOpen, setIsCalcOpen] = useState(false);
  const [cPartnerId, setCPartnerId] = useState('');
  const [cLeadId, setCLeadId] = useState('');
  const [cInvoiceId, setCInvoiceId] = useState('');
  const [cRuleId, setCRuleId] = useState('');
  const [cType, setCType] = useState<CommissionBasis>('percent_sale');
  const [cValue, setCValue] = useState('2');
  const [cSaleValue, setCSaleValue] = useState('0');
  const [cCostItems, setCCostItems] = useState<Array<{ category: string; amount: number }>>([
    { category: 'Raw Materials / Plywood & Laminates', amount: 0 },
    { category: 'Hardware & Fittings', amount: 0 },
    { category: 'Factory Labour & Installation', amount: 0 }
  ]);
  const [cAdjustment, setCAdjustment] = useState('0');
  const [cAdjReason, setCAdjReason] = useState('');

  // Add Rule Modal
  const [isRuleOpen, setIsRuleOpen] = useState(false);
  const [rName, setRName] = useState('');
  const [rPartnerId, setRPartnerId] = useState('');
  const [rType, setRType] = useState<CommissionBasis>('percent_sale');
  const [rValue, setRValue] = useState('2');
  const [rEffectiveDate, setREffectiveDate] = useState(getTodayDateString());
  const [rNotes, setRNotes] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [pRes, cRes, iRes] = await Promise.all([
        fetch('/api/partners', { credentials: 'include' }),
        fetch('/api/commissions', { credentials: 'include' }),
        fetch('/api/invoices', { credentials: 'include' })
      ]);
      const pData = await pRes.json();
      const cData = await cRes.json();
      const iData = await iRes.json();
      if (pRes.ok && pData.success) setPartners(pData.partners || []);
      if (cRes.ok && cData.success) {
        setCommissions(cData.commissions || []);
        setRules(cData.rules || []);
      }
      if (iRes.ok && iData.success) setInvoices(iData.invoices || []);
    } catch {
      setErrorMsg('Error loading partners and commissions.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewPartner() {
    setEditingPartner(null);
    setPName('');
    setPPhone('');
    setPEmail('');
    setPCompany('');
    setPType('Builder');
    setPArea('Ahmedabad');
    setPCommType('percent_sale');
    setPCommValue('2');
    setPNotes('');
    setIsPartnerModalOpen(true);
  }

  function openEditPartner(p: Partner) {
    setEditingPartner(p);
    setPName(p.name);
    setPPhone(p.phone);
    setPEmail(p.email || '');
    setPCompany(p.company || '');
    setPType(p.partner_type);
    setPArea(p.city_area || 'Ahmedabad');
    setPCommType(p.commission_type);
    setPCommValue(String(p.commission_value));
    setPNotes(p.agreement_notes || '');
    setIsPartnerModalOpen(true);
  }

  async function handleSavePartner(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const method = editingPartner ? 'PATCH' : 'POST';
    const payload: any = {
      name: pName,
      phone: pPhone,
      email: pEmail,
      company: pCompany,
      partner_type: pType,
      city_area: pArea,
      commission_type: pCommType,
      commission_value: Number(pCommValue) || 0,
      agreement_notes: pNotes
    };
    if (editingPartner) payload.id = editingPartner.id;

    try {
      const res = await fetch('/api/partners', {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to save partner.');
        return;
      }
      setSuccessMsg(editingPartner ? `Updated partner ${pName}.` : `Added partner ${pName}.`);
      setIsPartnerModalOpen(false);
      await loadAll();
    } catch {
      setErrorMsg('Network error saving partner.');
    }
  }

  async function handleTogglePartnerStatus(p: Partner) {
    const nextStatus = p.status === 'active' ? 'inactive' : 'active';
    const res = await fetch('/api/partners', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id: p.id, status: nextStatus })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      setSuccessMsg(`${p.name} marked as ${nextStatus}.`);
      await loadAll();
    } else {
      setErrorMsg(data.error || 'Failed to update partner status.');
    }
  }

  async function handleAssignReferral(e: React.FormEvent) {
    e.preventDefault();
    if (!assignPartner || !assignLeadId) return;
    setErrorMsg(null);
    const res = await fetch('/api/partners', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        action: 'assign_referral',
        partner_id: assignPartner.id,
        lead_id: assignLeadId,
        force_override: forceOverride
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to assign referral.');
      return;
    }
    setSuccessMsg(`Lead attributed to partner ${assignPartner.name}.`);
    setAssignPartner(null);
    setAssignLeadId('');
    setForceOverride(false);
    onLeadModified();
    await loadAll();
  }

  const eligibleCostTotal = useMemo(
    () => cCostItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
    [cCostItems]
  );

  const previewCommission = useMemo(() => {
    const sale = Math.max(0, Number(cSaleValue) || 0);
    const val = Math.max(0, Number(cValue) || 0);
    const profit = Math.max(0, sale - eligibleCostTotal);
    let calc = 0;
    if (cType === 'fixed') calc = val;
    else if (cType === 'percent_sale') calc = (sale * val) / 100;
    else calc = (profit * val) / 100;
    const adj = Number(cAdjustment) || 0;
    return { profit, calc, final: Math.max(0, calc + adj) };
  }, [cType, cValue, cSaleValue, eligibleCostTotal, cAdjustment]);

  async function handleCalculateCommission(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const res = await fetch('/api/commissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        partner_id: cPartnerId,
        lead_id: cLeadId,
        invoice_id: cInvoiceId || undefined,
        rule_id: cRuleId || undefined,
        commission_type: cType,
        commission_value: Number(cValue) || 0,
        sale_value: Number(cSaleValue) || 0,
        eligible_cost_breakdown: cType === 'percent_profit' ? cCostItems : undefined,
        manual_adjustment: Number(cAdjustment) || 0,
        adjustment_reason: cAdjReason
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to create commission record.');
      return;
    }
    setSuccessMsg(`Commission of ${fmtINR(data.commission.final_amount)} created (${data.commission.status}).`);
    setIsCalcOpen(false);
    await loadAll();
  }

  async function handleCommissionAction(id: string, action: 'approve' | 'pay' | 'dispute') {
    setErrorMsg(null);
    const payload: any = { id, action };
    if (action === 'pay') {
      const ref = window.prompt('Enter payment reference / UTR / Cheque No:');
      if (!ref) return;
      payload.payment_reference = ref;
      payload.paid_date = getTodayDateString();
    } else if (action === 'dispute') {
      const reason = window.prompt('Enter dispute reason:');
      if (!reason) return;
      payload.dispute_reason = reason;
    }

    const res = await fetch('/api/commissions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || `Failed to ${action} commission.`);
      return;
    }
    setSuccessMsg(`Commission ${action}d successfully.`);
    await loadAll();
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const partner = partners.find((p) => p.id === rPartnerId);
    const res = await fetch('/api/commissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        resource: 'rule',
        name: rName,
        partner_id: rPartnerId || '',
        partner_name: partner?.name || 'All Partners',
        commission_type: rType,
        commission_value: Number(rValue) || 0,
        effective_date: rEffectiveDate,
        notes: rNotes
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setErrorMsg(data.error || 'Failed to create rule.');
      return;
    }
    setSuccessMsg(`Rule "${rName}" saved.`);
    setIsRuleOpen(false);
    await loadAll();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {errorMsg && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <AlertCircle size={15} /> {errorMsg}
        </div>
      )}
      {successMsg && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(56,161,105,0.15)', border: '1px solid #68d391', color: '#9ae6b4', fontSize: '13px', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <CheckCircle2 size={15} /> {successMsg}
        </div>
      )}

      <div className="filter-bar">
        <div className="filter-tabs">
          <button className={`filter-tab ${subTab === 'partners' ? 'active' : ''}`} onClick={() => setSubTab('partners')}>
            <Users size={14} /> Partners & Referrals ({partners.length})
          </button>
          <button className={`filter-tab ${subTab === 'commissions' ? 'active' : ''}`} onClick={() => setSubTab('commissions')}>
            <IndianRupee size={14} /> Commissions ({commissions.length})
          </button>
          <button className={`filter-tab ${subTab === 'rules' ? 'active' : ''}`} onClick={() => setSubTab('rules')}>
            <Award size={14} /> Commission Rules ({rules.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          {subTab === 'partners' && (
            <button className="btn btn-primary btn-sm" onClick={openNewPartner}>
              <Plus size={14} /> Add Partner
            </button>
          )}
          {subTab === 'commissions' && (
            <button className="btn btn-primary btn-sm" onClick={() => setIsCalcOpen(true)}>
              <Plus size={14} /> Calculate Commission
            </button>
          )}
          {subTab === 'rules' && user.role === 'admin' && (
            <button className="btn btn-primary btn-sm" onClick={() => setIsRuleOpen(true)}>
              <Plus size={14} /> New Rule
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="empty-leads">Loading partner & commission records…</div>
      ) : subTab === 'partners' ? (
        <div className="leads-container">
          {partners.length === 0 ? (
            <div className="empty-leads">No referral partners added yet. Click "+ Add Partner" to register one.</div>
          ) : (
            partners.map((p) => (
              <div key={p.id} className="lead-card">
                <div className="lead-header-row">
                  <div className="lead-cust-info">
                    <div className="lead-cust-name">
                      {p.name}
                      <span className="stage-badge" style={{ background: p.status === 'active' ? 'rgba(56,161,105,0.2)' : 'rgba(160,174,192,0.2)', color: p.status === 'active' ? '#68d391' : '#cbd5e0' }}>
                        {p.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="lead-meta">
                      <span>{p.partner_type}</span>
                      <span>Phone: {p.phone}</span>
                      {p.company && <span>{p.company}</span>}
                      {p.referral_code && <span>Code: {p.referral_code}</span>}
                    </div>
                  </div>
                  <div className="tag-amount">
                    {p.commission_type === 'fixed'
                      ? `${fmtINR(p.commission_value)} / deal`
                      : `${p.commission_value}% (${p.commission_type === 'percent_profit' ? 'Profit' : 'Sale'})`}
                  </div>
                </div>

                <div className="lead-bottom-row">
                  <div className="lead-tags">
                    <span className="tag-pill">Referred: {p.stats?.referred_count ?? 0}</span>
                    <span className="tag-pill">Converted: {p.stats?.converted_count ?? 0}</span>
                    <span className="tag-pill">Sales: {fmtINR(p.stats?.total_sales_value ?? 0)}</span>
                    <span className="tag-pill">Comm Earned: {fmtINR(p.stats?.total_commission ?? 0)} (Paid: {fmtINR(p.stats?.paid_commission ?? 0)})</span>
                  </div>
                  <div className="lead-btns">
                    <button className="btn btn-secondary btn-sm" onClick={() => setAssignPartner(p)}>
                      Assign Referral
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => openEditPartner(p)}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => handleTogglePartnerStatus(p)}>
                      <Power size={12} /> {p.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'commissions' ? (
        <div className="leads-container">
          {commissions.length === 0 ? (
            <div className="empty-leads">No commission records yet. Click "+ Calculate Commission" on a converted sale.</div>
          ) : (
            commissions.map((c) => (
              <div key={c.id} className="lead-card">
                <div className="lead-header-row">
                  <div className="lead-cust-info">
                    <div className="lead-cust-name">
                      {c.partner_name} → {c.customer_name}
                      <span className="stage-badge">{c.status.toUpperCase()}</span>
                    </div>
                    <div className="lead-meta">
                      <span>Basis: {c.commission_type} ({c.commission_type === 'fixed' ? fmtINR(c.commission_rate_or_fixed) : `${c.commission_rate_or_fixed}%`})</span>
                      <span>Sale: {fmtINR(c.sale_value)}</span>
                      {c.commission_type === 'percent_profit' && (
                        <span>Cost: {fmtINR(c.eligible_cost)} · Profit: {fmtINR(c.eligible_profit)}</span>
                      )}
                      {c.invoice_number && <span>Invoice: {c.invoice_number}</span>}
                    </div>
                  </div>
                  <div className="tag-amount">{fmtINR(c.final_amount)}</div>
                </div>

                {c.adjustment_reason && (
                  <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                    Manual Adjustment: {fmtINR(c.manual_adjustment)} ({c.adjustment_reason})
                  </div>
                )}
                {c.payment_reference && (
                  <div style={{ fontSize: '12px', color: '#68d391' }}>
                    Paid on {c.paid_date} · Ref: {c.payment_reference}
                  </div>
                )}

                <div className="lead-bottom-row">
                  <div className="lead-tags">
                    <span className="tag-pill">Rule: {c.rule_name || 'Default'}</span>
                  </div>
                  <div className="lead-btns">
                    {user.role === 'admin' && (c.status === 'pending' || c.status === 'disputed') && (
                      <button className="btn btn-primary btn-sm" onClick={() => handleCommissionAction(c.id, 'approve')}>
                        <ShieldCheck size={13} /> Approve
                      </button>
                    )}
                    {user.role === 'admin' && c.status === 'approved' && (
                      <button className="btn btn-primary btn-sm" onClick={() => handleCommissionAction(c.id, 'pay')}>
                        <IndianRupee size={13} /> Mark Paid
                      </button>
                    )}
                    {c.status !== 'paid' && c.status !== 'cancelled' && (
                      <button className="btn btn-secondary btn-sm" onClick={() => handleCommissionAction(c.id, 'dispute')}>
                        Dispute
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="leads-container">
          {rules.length === 0 ? (
            <div className="empty-leads">No custom commission rules defined yet.</div>
          ) : (
            rules.map((r) => (
              <div key={r.id} className="lead-card">
                <div className="lead-header-row">
                  <div className="lead-cust-info">
                    <div className="lead-cust-name">
                      {r.name}
                      <span className="stage-badge">{r.active ? 'ACTIVE' : 'INACTIVE'}</span>
                    </div>
                    <div className="lead-meta">
                      <span>Partner: {r.partner_name || 'All Partners'}</span>
                      <span>Effective: {r.effective_date}</span>
                      <span>Type: {r.commission_type}</span>
                    </div>
                  </div>
                  <div className="tag-amount">
                    {r.commission_type === 'fixed' ? fmtINR(r.commission_value) : `${r.commission_value}%`}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ADD / EDIT PARTNER MODAL */}
      {isPartnerModalOpen && (
        <div className="modal-overlay" onClick={() => setIsPartnerModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSavePartner}>
              <div className="modal-header">
                <div className="modal-title">{editingPartner ? 'Edit Partner' : 'Register Referral Partner'}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsPartnerModalOpen(false)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Partner Name *</label>
                    <input required className="form-input" value={pName} onChange={(e) => setPName(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Phone *</label>
                    <input required className="form-input" value={pPhone} onChange={(e) => setPPhone(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Partner Type</label>
                    <select className="form-select" value={pType} onChange={(e) => setPType(e.target.value as PartnerType)}>
                      <option>Builder</option>
                      <option>Real Estate Agent</option>
                      <option>Property Consultant</option>
                      <option>Interior Designer / Architect</option>
                      <option>Contractor</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Company / Firm</label>
                    <input className="form-input" value={pCompany} onChange={(e) => setPCompany(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Commission Basis</label>
                    <select className="form-select" value={pCommType} onChange={(e) => setPCommType(e.target.value as CommissionBasis)}>
                      <option value="fixed">Fixed Amount (₹)</option>
                      <option value="percent_sale">% of Sale Value</option>
                      <option value="percent_profit">% of Eligible Profit</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{pCommType === 'fixed' ? 'Fixed Amount (₹)' : 'Percentage (%)'}</label>
                    <input type="number" step="0.01" min="0" required className="form-input" value={pCommValue} onChange={(e) => setPCommValue(e.target.value)} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Agreement Details</label>
                  <textarea rows={2} className="form-textarea" value={pNotes} onChange={(e) => setPNotes(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsPartnerModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Partner</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN REFERRAL MODAL */}
      {assignPartner && (
        <div className="modal-overlay" onClick={() => setAssignPartner(null)}>
          <div className="modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleAssignReferral}>
              <div className="modal-header">
                <div className="modal-title">Assign Referral to {assignPartner.name}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAssignPartner(null)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Select Lead *</label>
                  <select required className="form-select" value={assignLeadId} onChange={(e) => setAssignLeadId(e.target.value)}>
                    <option value="">-- Choose Lead --</option>
                    {leads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.customer_name} ({l.phone}) — {l.stage}{l.partner_name ? ` [Current: ${l.partner_name}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                {user.role === 'admin' && (
                  <label style={{ fontSize: '12.5px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input type="checkbox" checked={forceOverride} onChange={(e) => setForceOverride(e.target.checked)} />
                    Admin Override (allow reassigning if already attributed)
                  </label>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setAssignPartner(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Assign Referral</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CALCULATE COMMISSION MODAL */}
      {isCalcOpen && (
        <div className="modal-overlay" onClick={() => setIsCalcOpen(false)}>
          <div className="modal-card" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleCalculateCommission}>
              <div className="modal-header">
                <div className="modal-title">Calculate Partner Commission</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsCalcOpen(false)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Partner *</label>
                    <select
                      required
                      className="form-select"
                      value={cPartnerId}
                      onChange={(e) => {
                        const pid = e.target.value;
                        setCPartnerId(pid);
                        const p = partners.find((x) => x.id === pid);
                        if (p) {
                          setCType(p.commission_type);
                          setCValue(String(p.commission_value));
                        }
                      }}
                    >
                      <option value="">-- Select Partner --</option>
                      {partners.filter((p) => p.status === 'active').map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.partner_type})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Converted Lead *</label>
                    <select
                      required
                      className="form-select"
                      value={cLeadId}
                      onChange={(e) => {
                        const lid = e.target.value;
                        setCLeadId(lid);
                        const l = leads.find((x) => x.id === lid);
                        if (l?.quote_amount) setCSaleValue(String(l.quote_amount));
                      }}
                    >
                      <option value="">-- Select Won/Converted Lead --</option>
                      {leads.map((l) => (
                        <option key={l.id} value={l.id}>{l.customer_name} ({l.stage}) — {fmtINR(l.quote_amount)}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Linked Invoice (Optional)</label>
                    <select
                      className="form-select"
                      value={cInvoiceId}
                      onChange={(e) => {
                        const iid = e.target.value;
                        setCInvoiceId(iid);
                        const inv = invoices.find((x) => x.id === iid);
                        if (inv) setCSaleValue(String(inv.taxable_value));
                      }}
                    >
                      <option value="">-- None --</option>
                      {invoices.filter((i) => i.status !== 'cancelled').map((i) => (
                        <option key={i.id} value={i.id}>{i.invoice_number} — {i.customer_name} ({fmtINR(i.taxable_value)})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Rule (Optional)</label>
                    <select
                      className="form-select"
                      value={cRuleId}
                      onChange={(e) => {
                        const rid = e.target.value;
                        setCRuleId(rid);
                        const r = rules.find((x) => x.id === rid);
                        if (r) {
                          setCType(r.commission_type);
                          setCValue(String(r.commission_value));
                        }
                      }}
                    >
                      <option value="">-- Partner Default --</option>
                      {rules.filter((r) => r.active).map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Commission Type</label>
                    <select className="form-select" value={cType} onChange={(e) => setCType(e.target.value as CommissionBasis)}>
                      <option value="fixed">Fixed (₹)</option>
                      <option value="percent_sale">% of Sale Value</option>
                      <option value="percent_profit">% of Eligible Profit</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{cType === 'fixed' ? 'Fixed Amount (₹)' : 'Rate (%)'}</label>
                    <input type="number" step="0.01" min="0" required className="form-input" value={cValue} onChange={(e) => setCValue(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Sale Value (₹)</label>
                    <input type="number" step="0.01" min="0" required className="form-input" value={cSaleValue} onChange={(e) => setCSaleValue(e.target.value)} />
                  </div>
                </div>

                {cType === 'percent_profit' && (
                  <div className="form-group" style={{ background: 'var(--panel-2)', padding: '10px', borderRadius: '8px' }}>
                    <label className="form-label">Defined Eligible Cost Breakdown (₹)</label>
                    {cCostItems.map((ci, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 140px', gap: '8px', marginBottom: '6px' }}>
                        <input
                          className="form-input"
                          value={ci.category}
                          onChange={(e) => setCCostItems(cCostItems.map((x, i) => (i === idx ? { ...x, category: e.target.value } : x)))}
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className="form-input"
                          value={ci.amount}
                          onChange={(e) => setCCostItems(cCostItems.map((x, i) => (i === idx ? { ...x, amount: Number(e.target.value) } : x)))}
                        />
                      </div>
                    ))}
                    <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      Total Eligible Cost: {fmtINR(eligibleCostTotal)} · Eligible Profit: <strong>{fmtINR(previewCommission.profit)}</strong>
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Manual Adjustment (₹)</label>
                    <input type="number" step="0.01" className="form-input" value={cAdjustment} onChange={(e) => setCAdjustment(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Adjustment Reason</label>
                    <input className="form-input" value={cAdjReason} onChange={(e) => setCAdjReason(e.target.value)} />
                  </div>
                </div>

                <div style={{ background: 'rgba(79,184,168,0.12)', padding: '10px 14px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span>Calculated: {fmtINR(previewCommission.calc)}</span>
                  <strong>Final Payable Commission: {fmtINR(previewCommission.final)}</strong>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsCalcOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Commission</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW RULE MODAL */}
      {isRuleOpen && (
        <div className="modal-overlay" onClick={() => setIsRuleOpen(false)}>
          <div className="modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleCreateRule}>
              <div className="modal-header">
                <div className="modal-title">Create Commission Rule</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsRuleOpen(false)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Rule Name *</label>
                  <input required className="form-input" placeholder="e.g. Builder Standard 2% Sale" value={rName} onChange={(e) => setRName(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Applicable Partner (blank = Global)</label>
                  <select className="form-select" value={rPartnerId} onChange={(e) => setRPartnerId(e.target.value)}>
                    <option value="">All Partners (Global Default)</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Type</label>
                    <select className="form-select" value={rType} onChange={(e) => setRType(e.target.value as CommissionBasis)}>
                      <option value="fixed">Fixed (₹)</option>
                      <option value="percent_sale">% of Sale Value</option>
                      <option value="percent_profit">% of Profit</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Value *</label>
                    <input type="number" step="0.01" min="0" required className="form-input" value={rValue} onChange={(e) => setRValue(e.target.value)} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Effective Date</label>
                  <input type="date" className="form-input" value={rEffectiveDate} onChange={(e) => setREffectiveDate(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea rows={2} className="form-textarea" value={rNotes} onChange={(e) => setRNotes(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsRuleOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Rule</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
