import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText, Plus, Printer, CreditCard, X, CheckCircle2,
  AlertCircle, Ban, Trash2
} from 'lucide-react';
import {
  Invoice, InvoiceLineItem, GstTreatment, Lead, HubSettings
} from '../lib/types';
import { AuthUser } from '../lib/auth';
import { getTodayDateString, getOffsetDateString } from '../lib/leadStore';

interface InvoicesModuleProps {
  leads: Lead[];
  settings: HubSettings;
  user: AuthUser;
  preselectedLeadId?: string;
}

function fmtINR(amount?: number): string {
  if (!amount || isNaN(amount)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(amount);
}

export default function InvoicesModule({ leads, settings, user, preselectedLeadId }: InvoicesModuleProps) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create Invoice Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState(preselectedLeadId || '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [billingAddress, setBillingAddress] = useState('Ahmedabad, Gujarat');
  const [customerGstin, setCustomerGstin] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(getTodayDateString());
  const [dueDate, setDueDate] = useState(getOffsetDateString(7));
  const [discountAmount, setDiscountAmount] = useState('0');
  const [gstTreatment, setGstTreatment] = useState<GstTreatment>('intra_state_cgst_sgst');
  const [taxRate, setTaxRate] = useState(String(settings.defaultGstRate ?? 18));
  const [paymentTerms, setPaymentTerms] = useState('40% advance on confirmation, 50% on factory dispatch, 10% on handover.');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<InvoiceLineItem[]>([
    { id: 'item_1', description: 'Modular Furniture Work', quantity: 1, unit_price: 0, line_total: 0 }
  ]);

  // Payment Modal
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayDateString());
  const [payMethod, setPayMethod] = useState<'UPI' | 'Bank Transfer' | 'Cash' | 'Cheque' | 'Card' | 'Other'>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Preview / Print Modal
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);

  async function loadInvoices() {
    setLoading(true);
    try {
      const res = await fetch('/api/invoices', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && data.success) {
        setInvoices(data.invoices || []);
      } else {
        setErrorMsg(data.error || 'Failed to load invoices.');
      }
    } catch {
      setErrorMsg('Network error loading invoices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInvoices();
  }, []);

  useEffect(() => {
    if (!selectedLeadId) return;
    const match = leads.find((l) => l.id === selectedLeadId);
    if (match) {
      setCustomerName(match.customer_name || '');
      setCustomerPhone(match.phone || '');
      setCustomerEmail(match.email || '');
      setBillingAddress(match.billing_address || match.city_area || 'Ahmedabad, Gujarat');
      setCustomerGstin(match.gstin || '');
      if (match.quote_amount && items.length === 1 && items[0].unit_price === 0) {
        setItems([{
          id: 'item_1',
          description: `${match.service || 'Modular Furniture'} — Project Execution`,
          quantity: 1,
          unit_price: Number(match.quote_amount),
          line_total: Number(match.quote_amount)
        }]);
      }
    }
  }, [selectedLeadId, leads]);

  const draftTotals = useMemo(() => {
    const subtotal = items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0);
    const discount = Math.max(0, Number(discountAmount) || 0);
    const taxable = Math.max(0, subtotal - discount);
    const rate = gstTreatment === 'none' ? 0 : Math.max(0, Number(taxRate) || 0);
    const tax = (taxable * rate) / 100;
    const total = taxable + tax;
    return { subtotal, discount, taxable, rate, tax, total };
  }, [items, discountAmount, gstTreatment, taxRate]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => statusFilter === 'all' || inv.status === statusFilter);
  }, [invoices, statusFilter]);

  const summary = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let outstanding = 0;
    let overdueCount = 0;
    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue;
      billed += Number(inv.total_amount || 0);
      collected += Number(inv.paid_amount || 0);
      outstanding += Number(inv.outstanding_balance || 0);
      if (inv.status === 'overdue') overdueCount++;
    }
    return { billed, collected, outstanding, overdueCount };
  }, [invoices]);

  function updateItem(idx: number, patch: Partial<InvoiceLineItem>) {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        next.line_total = (Number(next.quantity) || 0) * (Number(next.unit_price) || 0);
        return next;
      })
    );
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          invoice_number: invoiceNumber.trim() || undefined,
          lead_id: selectedLeadId || undefined,
          customer_name: customerName,
          customer_phone: customerPhone,
          customer_email: customerEmail,
          billing_address: billingAddress,
          customer_gstin: customerGstin,
          invoice_date: invoiceDate,
          due_date: dueDate,
          items,
          discount_amount: Number(discountAmount) || 0,
          gst_treatment: gstTreatment,
          tax_rate: Number(taxRate) || 0,
          payment_terms: paymentTerms,
          notes
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to create invoice.');
        return;
      }

      setSuccessMsg(`Invoice ${data.invoice.invoice_number} created successfully.`);
      setIsCreateOpen(false);
      setInvoiceNumber('');
      await loadInvoices();
    } catch {
      setErrorMsg('Network error creating invoice.');
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInvoice) return;
    setErrorMsg(null);

    try {
      const res = await fetch('/api/invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id: payingInvoice.id,
          action: 'record_payment',
          amount: Number(payAmount),
          payment_date: payDate,
          method: payMethod,
          reference: payRef,
          notes: payNotes
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to record payment.');
        return;
      }
      setSuccessMsg(`Payment of ${fmtINR(Number(payAmount))} recorded on ${payingInvoice.invoice_number}.`);
      setPayingInvoice(null);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      await loadInvoices();
    } catch {
      setErrorMsg('Network error recording payment.');
    }
  }

  async function handleCancelInvoice(inv: Invoice) {
    const reason = window.prompt(`Enter cancellation / credit-note reason for ${inv.invoice_number}:`);
    if (!reason || reason.trim().length < 3) return;
    setErrorMsg(null);

    try {
      const res = await fetch('/api/invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id: inv.id,
          action: 'cancel',
          reason: reason.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to cancel invoice.');
        return;
      }
      setSuccessMsg(`Invoice ${inv.invoice_number} cancelled (Credit Note: ${data.invoice.credit_note_number}).`);
      await loadInvoices();
    } catch {
      setErrorMsg('Network error cancelling invoice.');
    }
  }

  function openPrintPdf(inv: Invoice) {
    const win = window.open('', '_blank', 'width=900,height=750');
    if (!win) {
      alert('Please allow popups to print or download PDF.');
      return;
    }

    const rowsHtml = inv.items
      .map(
        (it, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${it.description}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">${it.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">${fmtINR(it.unit_price)}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">${fmtINR(it.line_total)}</td>
      </tr>`
      )
      .join('');

    const taxBreakdownHtml =
      inv.gst_treatment === 'intra_state_cgst_sgst'
        ? `<div>CGST (${inv.tax_rate / 2}%): ${fmtINR(inv.cgst_amount)}</div><div>SGST (${inv.tax_rate / 2}%): ${fmtINR(inv.sgst_amount)}</div>`
        : inv.gst_treatment === 'inter_state_igst'
          ? `<div>IGST (${inv.tax_rate}%): ${fmtINR(inv.igst_amount)}</div>`
          : `<div>Tax: Exempt / None</div>`;

    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Invoice ${inv.invoice_number} — Jangid Furniture Studio</title>
  <style>
    body { font-family: Arial, sans-serif; color: #1a202c; margin: 32px; font-size: 13px; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f1d1c; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-size: 20px; font-weight: bold; color: #0f1d1c; }
    .meta { text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th { background: #f7fafc; text-align: left; padding: 8px; border-bottom: 2px solid #cbd5e0; font-size: 12px; }
    .totals { margin-top: 20px; width: 320px; margin-left: auto; }
    .totals-row { display: flex; justify-content: space-between; padding: 4px 0; }
    .grand { font-size: 16px; font-weight: bold; border-top: 2px solid #0f1d1c; padding-top: 8px; margin-top: 6px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: bold; text-transform: uppercase; background: #edf2f7; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;text-align:right;">
    <button onclick="window.print()" style="padding:8px 16px;background:#0f1d1c;color:#fff;border:none;border-radius:6px;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div class="header">
    <div>
      <div class="brand">${settings.businessName || 'Jangid Furniture Studio'}</div>
      <div>${settings.businessAddress || 'Ahmedabad, Gujarat, India'}</div>
      <div>Phone: ${settings.ownerPhone || '+91 97144 61172'} · Email: ${settings.businessEmail || 'jangidfurniturestudio@gmail.com'}</div>
      ${settings.gstin ? `<div>GSTIN: ${settings.gstin}</div>` : ''}
    </div>
    <div class="meta">
      <div style="font-size:18px;font-weight:bold;">TAX INVOICE</div>
      <div><strong>Invoice #:</strong> ${inv.invoice_number}</div>
      <div><strong>Date:</strong> ${inv.invoice_date}</div>
      <div><strong>Due Date:</strong> ${inv.due_date}</div>
      <div><span class="badge">${inv.status}</span></div>
      ${inv.credit_note_number ? `<div style="color:#c53030;">Credit Note: ${inv.credit_note_number}</div>` : ''}
    </div>
  </div>

  <div style="margin-bottom:16px;">
    <strong>Bill To:</strong><br/>
    ${inv.customer_name}<br/>
    ${inv.billing_address}<br/>
    Phone: ${inv.customer_phone}${inv.customer_email ? ` · ${inv.customer_email}` : ''}<br/>
    ${inv.customer_gstin ? `Customer GSTIN: ${inv.customer_gstin}` : ''}
  </div>

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Description</th>
        <th style="text-align:right;">Qty</th>
        <th style="text-align:right;">Unit Price</th>
        <th style="text-align:right;">Line Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Subtotal:</span><span>${fmtINR(inv.subtotal)}</span></div>
    ${inv.discount_amount > 0 ? `<div class="totals-row"><span>Discount:</span><span>-${fmtINR(inv.discount_amount)}</span></div>` : ''}
    <div class="totals-row"><span>Taxable Value:</span><span>${fmtINR(inv.taxable_value)}</span></div>
    <div style="font-size:12px;color:#4a5568;text-align:right;margin:4px 0;">${taxBreakdownHtml}</div>
    <div class="totals-row grand"><span>Total Amount:</span><span>${fmtINR(inv.total_amount)}</span></div>
    <div class="totals-row"><span>Paid:</span><span>${fmtINR(inv.paid_amount)}</span></div>
    <div class="totals-row" style="font-weight:bold;"><span>Outstanding Balance:</span><span>${fmtINR(inv.outstanding_balance)}</span></div>
  </div>

  <div style="margin-top:24px;border-top:1px solid #e2e8f0;padding-top:12px;font-size:12px;">
    <strong>Payment Terms:</strong> ${inv.payment_terms || ''}<br/>
    ${inv.notes ? `<strong>Notes:</strong> ${inv.notes}` : ''}
  </div>
</body>
</html>`);
    win.document.close();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Summary KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-val">{fmtINR(summary.billed)}</div>
          <div className="kpi-label">Total Billed</div>
          <div className="kpi-sub">{invoices.filter((i) => i.status !== 'cancelled').length} active invoices</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-val" style={{ color: '#68d391' }}>{fmtINR(summary.collected)}</div>
          <div className="kpi-label">Collected</div>
          <div className="kpi-sub">Verified payments</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-val" style={{ color: '#fbd38d' }}>{fmtINR(summary.outstanding)}</div>
          <div className="kpi-label">Outstanding</div>
          <div className="kpi-sub">{summary.overdueCount} overdue</div>
        </div>
      </div>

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

      {/* Action Bar */}
      <div className="filter-bar">
        <div className="filter-tabs">
          {['all', 'unpaid', 'partial', 'paid', 'overdue', 'cancelled'].map((st) => (
            <button
              key={st}
              className={`filter-tab ${statusFilter === st ? 'active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setIsCreateOpen(true)}>
          <Plus size={14} /> Create Invoice
        </button>
      </div>

      {/* Invoices List */}
      {loading ? (
        <div className="empty-leads">Loading invoices…</div>
      ) : filteredInvoices.length === 0 ? (
        <div className="empty-leads">
          <FileText size={32} style={{ margin: '0 auto 8px', opacity: 0.4 }} />
          <h3>No invoices found</h3>
          <p style={{ fontSize: '13px' }}>Create an invoice linked to a customer or won deal.</p>
        </div>
      ) : (
        <div className="leads-container">
          {filteredInvoices.map((inv) => (
            <div key={inv.id} className="lead-card">
              <div className="lead-header-row">
                <div className="lead-cust-info">
                  <div className="lead-cust-name">
                    {inv.invoice_number} — {inv.customer_name}
                    <span className="stage-badge" style={{
                      background: inv.status === 'paid' ? 'rgba(56,161,105,0.2)' : inv.status === 'overdue' ? 'rgba(229,62,62,0.2)' : 'rgba(214,158,46,0.2)',
                      color: inv.status === 'paid' ? '#68d391' : inv.status === 'overdue' ? '#fc8181' : '#fbd38d'
                    }}>
                      {inv.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="lead-meta">
                    <span>Date: {inv.invoice_date}</span>
                    <span>Due: {inv.due_date}</span>
                    <span>Phone: {inv.customer_phone || 'N/A'}</span>
                    {inv.customer_gstin && <span>GSTIN: {inv.customer_gstin}</span>}
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div className="tag-amount">{fmtINR(inv.total_amount)}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                    Paid: {fmtINR(inv.paid_amount)} · Bal: <strong>{fmtINR(inv.outstanding_balance)}</strong>
                  </div>
                </div>
              </div>

              {inv.payments && inv.payments.length > 0 && (
                <div style={{ fontSize: '12px', color: 'var(--muted)', background: 'rgba(255,255,255,0.02)', padding: '6px 10px', borderRadius: '6px' }}>
                  <strong>Payments:</strong>{' '}
                  {inv.payments.map((p) => `${fmtINR(p.amount)} (${p.method} on ${p.payment_date}${p.reference ? `, Ref: ${p.reference}` : ''})`).join(' · ')}
                </div>
              )}

              {inv.credit_note_number && (
                <div style={{ fontSize: '12px', color: '#fc8181' }}>
                  Cancelled · Credit Note: {inv.credit_note_number} ({inv.cancellation_reason})
                </div>
              )}

              <div className="lead-bottom-row">
                <div className="lead-tags">
                  <span className="tag-pill">{inv.items.length} item(s)</span>
                  <span className="tag-pill">Tax: {inv.gst_treatment === 'none' ? 'None' : `${inv.tax_rate}% GST`}</span>
                  {inv.partner_name && <span className="tag-pill">Partner: {inv.partner_name}</span>}
                </div>
                <div className="lead-btns">
                  <button className="btn btn-secondary btn-sm" onClick={() => setPreviewInvoice(inv)}>
                    <FileText size={13} /> Details
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => openPrintPdf(inv)}>
                    <Printer size={13} /> Print / PDF
                  </button>
                  {inv.status !== 'paid' && inv.status !== 'cancelled' && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setPayingInvoice(inv);
                        setPayAmount(String(inv.outstanding_balance));
                      }}
                    >
                      <CreditCard size={13} /> Record Payment
                    </button>
                  )}
                  {user.role === 'admin' && inv.status !== 'cancelled' && (
                    <button className="btn btn-danger btn-sm" onClick={() => handleCancelInvoice(inv)}>
                      <Ban size={13} /> Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* CREATE INVOICE MODAL */}
      {isCreateOpen && (
        <div className="modal-overlay" onClick={() => setIsCreateOpen(false)}>
          <div className="modal-card" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleCreateInvoice}>
              <div className="modal-header">
                <div className="modal-title">Create New Tax Invoice</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsCreateOpen(false)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Link to CRM Lead / Customer</label>
                    <select className="form-select" value={selectedLeadId} onChange={(e) => setSelectedLeadId(e.target.value)}>
                      <option value="">-- Select Lead (Optional) --</option>
                      {leads.map((l) => (
                        <option key={l.id} value={l.id}>{l.customer_name} ({l.phone}) — {l.stage}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Invoice Number (blank = auto)</label>
                    <input className="form-input" placeholder="e.g. JFS-2026-0001" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Customer Name *</label>
                    <input required className="form-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Customer Phone</label>
                    <input className="form-input" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Billing Address *</label>
                    <input required className="form-input" value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Customer GSTIN (if applicable)</label>
                    <input className="form-input" placeholder="24ABCDE1234F1Z5" value={customerGstin} onChange={(e) => setCustomerGstin(e.target.value)} />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Invoice Date *</label>
                    <input type="date" required className="form-input" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Due Date *</label>
                    <input type="date" required className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                  </div>
                </div>

                {/* Line Items */}
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label">Line Items *</label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setItems([...items, { id: `item_${Date.now()}`, description: '', quantity: 1, unit_price: 0, line_total: 0 }])}
                    >
                      <Plus size={12} /> Add Item
                    </button>
                  </div>
                  {items.map((it, idx) => (
                    <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '2fr 80px 120px 36px', gap: '8px', marginBottom: '6px' }}>
                      <input
                        required
                        placeholder="Description"
                        className="form-input"
                        value={it.description}
                        onChange={(e) => updateItem(idx, { description: e.target.value })}
                      />
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        placeholder="Qty"
                        className="form-input"
                        value={it.quantity}
                        onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) })}
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        placeholder="Unit ₹"
                        className="form-input"
                        value={it.unit_price}
                        onChange={(e) => updateItem(idx, { unit_price: Number(e.target.value) })}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={items.length === 1}
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Discount (₹)</label>
                    <input type="number" min="0" step="0.01" className="form-input" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">GST Treatment</label>
                    <select className="form-select" value={gstTreatment} onChange={(e) => setGstTreatment(e.target.value as GstTreatment)}>
                      <option value="intra_state_cgst_sgst">Intra-State (CGST + SGST)</option>
                      <option value="inter_state_igst">Inter-State (IGST)</option>
                      <option value="none">No GST / Exempt</option>
                    </select>
                  </div>
                  {gstTreatment !== 'none' && (
                    <div className="form-group">
                      <label className="form-label">GST Rate (%)</label>
                      <input type="number" min="0" max="28" step="0.5" className="form-input" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
                    </div>
                  )}
                </div>

                <div style={{ background: 'var(--panel-2)', padding: '10px 14px', borderRadius: '8px', fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Subtotal: {fmtINR(draftTotals.subtotal)} · Taxable: {fmtINR(draftTotals.taxable)} · Tax: {fmtINR(draftTotals.tax)}</span>
                  <strong style={{ color: 'var(--accent-2)' }}>Final Total: {fmtINR(draftTotals.total)}</strong>
                </div>

                <div className="form-group">
                  <label className="form-label">Payment Terms</label>
                  <input className="form-input" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea rows={2} className="form-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsCreateOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Invoice</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD PAYMENT MODAL */}
      {payingInvoice && (
        <div className="modal-overlay" onClick={() => setPayingInvoice(null)}>
          <div className="modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleRecordPayment}>
              <div className="modal-header">
                <div className="modal-title">Record Payment — {payingInvoice.invoice_number}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPayingInvoice(null)}><X size={16} /></button>
              </div>
              <div className="modal-body">
                <div style={{ fontSize: '13px', color: 'var(--muted)' }}>
                  Outstanding Balance: <strong style={{ color: 'var(--text)' }}>{fmtINR(payingInvoice.outstanding_balance)}</strong>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Amount (₹) *</label>
                    <input type="number" step="0.01" min="1" max={payingInvoice.outstanding_balance} required className="form-input" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Payment Date *</label>
                    <input type="date" required className="form-input" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Method</label>
                    <select className="form-select" value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}>
                      <option>UPI</option>
                      <option>Bank Transfer</option>
                      <option>Cash</option>
                      <option>Cheque</option>
                      <option>Card</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Reference / UTR</label>
                    <input className="form-input" placeholder="e.g. UTR123456" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <input className="form-input" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setPayingInvoice(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INVOICE DETAILS MODAL */}
      {previewInvoice && (
        <div className="modal-overlay" onClick={() => setPreviewInvoice(null)}>
          <div className="modal-card" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">{previewInvoice.invoice_number} — {previewInvoice.customer_name}</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPreviewInvoice(null)}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ fontSize: '13px' }}>
              <div><strong>Billing Address:</strong> {previewInvoice.billing_address}</div>
              <div><strong>Dates:</strong> Issued {previewInvoice.invoice_date} · Due {previewInvoice.due_date}</div>
              <div style={{ marginTop: '8px' }}>
                <strong>Items:</strong>
                {previewInvoice.items.map((it) => (
                  <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>{it.description} ({it.quantity} × {fmtINR(it.unit_price)})</span>
                    <strong>{fmtINR(it.line_total)}</strong>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between' }}>
                <span>Subtotal: {fmtINR(previewInvoice.subtotal)} | Tax: {fmtINR(previewInvoice.tax_amount)}</span>
                <strong>Total: {fmtINR(previewInvoice.total_amount)} (Bal: {fmtINR(previewInvoice.outstanding_balance)})</strong>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => openPrintPdf(previewInvoice)}>
                <Printer size={14} /> Print / Save PDF
              </button>
              <button className="btn btn-primary" onClick={() => setPreviewInvoice(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
