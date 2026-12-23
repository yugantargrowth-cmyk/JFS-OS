import React, { useState, useEffect, useMemo } from 'react';
import {
  Send, MessageSquare, Plus, Download, CheckCircle2, ExternalLink
} from 'lucide-react';
import {
  OutreachCampaign, OutreachAudience, Lead, BusinessContact, Partner
} from '../lib/types';

interface OutreachModuleProps {
  leads: Lead[];
  partners: Partner[];
}

const AUDIENCE_LABELS: Record<OutreachAudience, string> = {
  customer_leads: 'Customer Leads',
  referral_partners: 'Referral Partners',
  builders_designers: 'Builders & Interior Designers',
  business_contacts: 'Other Business Contacts'
};

export default function OutreachModule({ leads, partners }: OutreachModuleProps) {
  const [campaigns, setCampaigns] = useState<OutreachCampaign[]>([]);
  const [contacts, setContacts] = useState<BusinessContact[]>([]);
  const [activeCampaign, setActiveCampaign] = useState<OutreachCampaign | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Campaign Builder
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<OutreachAudience>('customer_leads');
  const [templateBody, setTemplateBody] = useState(
    'Namaste {{name}} ji, this is Jangid Furniture Studio (Ahmedabad). We are sharing our latest {{service}} designs and festive studio offers. Reply here to schedule a free consultation!'
  );
  const [attachmentNote, setAttachmentNote] = useState('');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  async function loadData() {
    setLoading(true);
    try {
      const [cmpRes, cntRes] = await Promise.all([
        fetch('/api/campaigns', { credentials: 'include' }),
        fetch('/api/contacts', { credentials: 'include' })
      ]);
      const cmpData = await cmpRes.json();
      const cntData = await cntRes.json();
      if (cmpRes.ok && cmpData.success) {
        setCampaigns(cmpData.campaigns || []);
        if (!activeCampaign && cmpData.campaigns?.length > 0) {
          setActiveCampaign(cmpData.campaigns[0]);
        }
      }
      if (cntRes.ok && cntData.success) {
        setContacts(cntData.contacts || []);
      }
    } catch {
      setError('Failed to load outreach campaigns.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const audiencePool = useMemo(() => {
    if (audience === 'customer_leads') {
      return leads.map((l) => ({
        id: l.id,
        name: l.customer_name,
        phone: l.phone,
        service: l.service,
        city_area: l.city_area
      }));
    }
    if (audience === 'referral_partners') {
      const fromPartners = partners.map((p) => ({
        id: p.id,
        name: p.name,
        phone: p.phone,
        service: p.partner_type,
        city_area: p.city_area || 'Ahmedabad'
      }));
      const fromContacts = contacts
        .filter((c) => c.category === 'referral_partner')
        .map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          service: c.designation || 'Partner',
          city_area: c.city_area || 'Ahmedabad'
        }));
      return [...fromPartners, ...fromContacts];
    }
    if (audience === 'builders_designers') {
      return contacts
        .filter((c) => c.category === 'builder_designer')
        .map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          service: c.designation || 'Builder / Designer',
          city_area: c.city_area || 'Ahmedabad'
        }));
    }
    return contacts
      .filter((c) => c.category === 'business_contact')
      .map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        service: c.company || 'Business Contact',
        city_area: c.city_area || 'Ahmedabad'
      }));
  }, [audience, leads, partners, contacts]);

  function renderPersonalized(template: string, r: { name: string; service?: string; city_area?: string }) {
    return template
      .replace(/\{\{name\}\}/g, r.name || 'Sir/Madam')
      .replace(/\{\{service\}\}/g, r.service || 'Furniture & Interior')
      .replace(/\{\{city\}\}/g, r.city_area || 'Ahmedabad');
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const chosen = audiencePool.filter((r) => selectedIds[r.id]);
    if (chosen.length === 0) {
      setError('Select at least one recipient from the audience list.');
      return;
    }

    const res = await fetch('/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        audience,
        template_body: templateBody,
        attachment_note: attachmentNote,
        recipients: chosen
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setError(data.error || 'Failed to create campaign');
      return;
    }
    setName('');
    setSelectedIds({});
    setActiveCampaign(data.campaign);
    await loadData();
  }

  async function updateRecipientStatus(campaignId: string, recipientId: string, status: 'pending' | 'opened' | 'contacted' | 'completed') {
    const res = await fetch('/api/campaigns', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ campaign_id: campaignId, recipient_id: recipientId, status })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      setActiveCampaign(data.campaign);
      setCampaigns((prev) => prev.map((c) => (c.id === campaignId ? data.campaign : c)));
    }
  }

  function exportCampaignCsv(c: OutreachCampaign) {
    const csv = [
      ['Campaign', 'Name', 'Phone', 'Status', 'Last Action'],
      ...c.recipients.map((r) => [c.name, r.name, r.phone, r.status, r.last_action_at || ''])
    ]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JFS_Campaign_${c.name.replace(/\s+/g, '_')}.csv`;
    a.click();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h2 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Send size={18} style={{ color: '#48bb78' }} /> WhatsApp Outreach & Campaigns (Click-to-Chat Level 1)
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
          Separate audiences for Customers, Partners, Builders/Designers & Business Contacts. Opens pre-filled <code>wa.me</code> chats per contact (manual send & tracking; automated Meta API requires approved Meta WABA credentials).
        </p>
      </div>

      {error && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Campaign Builder */}
      <form onSubmit={handleCreateCampaign} className="guide-box" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <strong style={{ fontSize: '14px' }}>Create New Outreach Campaign</strong>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Campaign Name *</label>
            <input className="form-input" required placeholder="e.g. Q4 Modular Kitchen Follow-up" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Target Audience (Strictly Separated)</label>
            <select
              className="form-select"
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value as OutreachAudience);
                setSelectedIds({});
              }}
            >
              {(Object.keys(AUDIENCE_LABELS) as OutreachAudience[]).map((k) => (
                <option key={k} value={k}>{AUDIENCE_LABELS[k]}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Message Template (Variables: <code>{'{{name}}'}</code>, <code>{'{{service}}'}</code>, <code>{'{{city}}'}</code>)</label>
          <textarea rows={3} className="form-textarea" required value={templateBody} onChange={(e) => setTemplateBody(e.target.value)} />
        </div>

        <div className="form-group">
          <label className="form-label">Flyer / Brochure Attachment Reminder (Optional)</label>
          <input className="form-input" placeholder="e.g. Attach JFS_2026_Kitchen_Brochure.pdf in WhatsApp" value={attachmentNote} onChange={(e) => setAttachmentNote(e.target.value)} />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span className="form-label" style={{ margin: 0 }}>Select Recipients ({audiencePool.length} available)</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const all: Record<string, boolean> = {};
                  audiencePool.forEach((r) => { all[r.id] = true; });
                  setSelectedIds(all);
                }}
              >
                Select All
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedIds({})}>
                Clear
              </button>
            </div>
          </div>
          <div style={{ maxHeight: '150px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '6px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {audiencePool.length === 0 ? (
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>No contacts in this audience yet.</span>
            ) : (
              audiencePool.map((r) => (
                <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedIds[r.id])}
                    onChange={(e) => setSelectedIds({ ...selectedIds, [r.id]: e.target.checked })}
                  />
                  <span><strong>{r.name}</strong> ({r.phone}) — {r.service}</span>
                </label>
              ))
            )}
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
          <Plus size={13} /> Launch Campaign Tracker
        </button>
      </form>

      {/* Active Campaign Execution */}
      {loading ? (
        <div style={{ color: 'var(--muted)' }}>Loading campaigns…</div>
      ) : campaigns.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="filter-tabs">
            {campaigns.map((c) => (
              <button
                key={c.id}
                className={`filter-tab ${activeCampaign?.id === c.id ? 'active' : ''}`}
                onClick={() => setActiveCampaign(c)}
              >
                {c.name} ({c.recipients.length})
              </button>
            ))}
          </div>

          {activeCampaign && (
            <div className="guide-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <strong style={{ fontSize: '15px' }}>{activeCampaign.name}</strong>
                  <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                    Audience: {AUDIENCE_LABELS[activeCampaign.audience]} ·
                    Completed: {activeCampaign.recipients.filter((r) => r.status === 'completed' || r.status === 'contacted').length}/{activeCampaign.recipients.length}
                  </div>
                  {activeCampaign.attachment_note && (
                    <div style={{ fontSize: '12px', color: 'var(--accent-light)' }}>Attachment note: {activeCampaign.attachment_note}</div>
                  )}
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => exportCampaignCsv(activeCampaign)}>
                  <Download size={13} /> Export Progress CSV
                </button>
              </div>

              <div className="leads-container">
                {activeCampaign.recipients.map((r) => {
                  const personalized = renderPersonalized(activeCampaign.template_body, r);
                  const clean = r.phone.replace(/[^0-9]/g, '').slice(-10);
                  const waUrl = `https://wa.me/91${clean}?text=${encodeURIComponent(personalized)}`;
                  return (
                    <div key={r.id} className="lead-card">
                      <div className="lead-header-row">
                        <div>
                          <div className="lead-cust-name">
                            {r.name}
                            <span className="tag-pill">{r.status}</span>
                          </div>
                          <div className="lead-meta">
                            <span>{r.phone}</span>
                            {r.service && <span>{r.service}</span>}
                          </div>
                        </div>
                        <div className="lead-btns">
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-whatsapp btn-sm"
                            onClick={() => updateRecipientStatus(activeCampaign.id, r.id, 'opened')}
                          >
                            <MessageSquare size={12} /> Open WhatsApp <ExternalLink size={11} />
                          </a>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => updateRecipientStatus(activeCampaign.id, r.id, 'contacted')}
                          >
                            Mark Contacted
                          </button>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => updateRecipientStatus(activeCampaign.id, r.id, 'completed')}
                          >
                            <CheckCircle2 size={12} /> Done
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
