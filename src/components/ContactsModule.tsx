import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, Plus, Search, Phone, MessageSquare, Trash2, Edit3, X, Download, Building2
} from 'lucide-react';
import { BusinessContact, ContactCategory, Lead } from '../lib/types';
import { AuthUser } from '../lib/auth';

interface ContactsModuleProps {
  leads: Lead[];
  user: AuthUser;
}

const CATEGORY_LABELS: Record<ContactCategory, string> = {
  customer: 'Customers (from Leads)',
  referral_partner: 'Referral Partners',
  builder_designer: 'Builders & Interior Designers',
  business_contact: 'Other Business Contacts'
};

export default function ContactsModule({ leads, user }: ContactsModuleProps) {
  const [activeCategory, setActiveCategory] = useState<ContactCategory>('builder_designer');
  const [contacts, setContacts] = useState<BusinessContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessContact | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [cityArea, setCityArea] = useState('Ahmedabad');
  const [designation, setDesignation] = useState('');
  const [notes, setNotes] = useState('');
  const [formCategory, setFormCategory] = useState<ContactCategory>('builder_designer');

  async function loadContacts() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/contacts', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to load contacts');
      } else {
        setContacts(data.contacts || []);
      }
    } catch {
      setError('Network error loading contacts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadContacts();
  }, []);

  const displayedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (activeCategory === 'customer') {
      return leads.filter((l) => {
        if (!q) return true;
        return (
          l.customer_name.toLowerCase().includes(q) ||
          l.phone.includes(q) ||
          (l.city_area || '').toLowerCase().includes(q)
        );
      });
    }

    return contacts
      .filter((c) => c.category === activeCategory)
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.company || '').toLowerCase().includes(q) ||
          (c.city_area || '').toLowerCase().includes(q)
        );
      });
  }, [activeCategory, contacts, leads, search]);

  function openCreateModal() {
    setEditing(null);
    setFormCategory(activeCategory === 'customer' ? 'business_contact' : activeCategory);
    setName('');
    setPhone('');
    setEmail('');
    setCompany('');
    setCityArea('Ahmedabad');
    setDesignation('');
    setNotes('');
    setIsModalOpen(true);
  }

  function openEditModal(c: BusinessContact) {
    setEditing(c);
    setFormCategory(c.category);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email || '');
    setCompany(c.company || '');
    setCityArea(c.city_area || '');
    setDesignation(c.designation || '');
    setNotes(c.notes || '');
    setIsModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload = {
      id: editing?.id,
      category: formCategory,
      name,
      phone,
      email,
      company,
      city_area: cityArea,
      designation,
      notes
    };

    try {
      const res = await fetch('/api/contacts', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to save contact');
        return;
      }
      setIsModalOpen(false);
      await loadContacts();
    } catch {
      setError('Network error saving contact.');
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this contact permanently?')) return;
    try {
      const res = await fetch(`/api/contacts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to delete contact');
        return;
      }
      await loadContacts();
    } catch {
      setError('Network error deleting contact.');
    }
  }

  function exportCategoryCsv() {
    const rows =
      activeCategory === 'customer'
        ? leads.map((l) => [l.customer_name, l.phone, l.email || '', l.city_area, l.service, l.stage])
        : contacts
            .filter((c) => c.category === activeCategory)
            .map((c) => [c.name, c.phone, c.email || '', c.company || '', c.designation || '', c.city_area || '', c.notes || '']);

    const headers =
      activeCategory === 'customer'
        ? ['Name', 'Phone', 'Email', 'Area', 'Service', 'Stage']
        : ['Name', 'Phone', 'Email', 'Company', 'Designation', 'City/Area', 'Notes'];

    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JFS_Contacts_${activeCategory}.csv`;
    a.click();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} style={{ color: 'var(--accent-2)' }} /> Contacts Directory
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
            Strictly separated from Customer Leads so partner, builder, and vendor records stay clean.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" onClick={exportCategoryCsv}>
            <Download size={13} /> Export CSV
          </button>
          {activeCategory !== 'customer' && (
            <button className="btn btn-primary btn-sm" onClick={openCreateModal}>
              <Plus size={14} /> Add Contact
            </button>
          )}
        </div>
      </div>

      <div className="filter-tabs">
        {(Object.keys(CATEGORY_LABELS) as ContactCategory[]).map((cat) => {
          const count =
            cat === 'customer'
              ? leads.length
              : contacts.filter((c) => c.category === cat).length;
          return (
            <button
              key={cat}
              className={`filter-tab ${activeCategory === cat ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat)}
            >
              {CATEGORY_LABELS[cat]} <span className="tab-count">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="search-wrapper" style={{ maxWidth: '360px' }}>
        <Search className="search-icon" size={14} />
        <input
          className="search-input"
          placeholder="Search name, phone, company, area…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)' }}>Loading contacts…</div>
      ) : displayedItems.length === 0 ? (
        <div className="empty-leads">
          <Building2 size={32} style={{ margin: '0 auto 8px', opacity: 0.4 }} />
          <div>No contacts in {CATEGORY_LABELS[activeCategory]}.</div>
        </div>
      ) : (
        <div className="leads-container">
          {activeCategory === 'customer'
            ? (displayedItems as Lead[]).map((l) => {
                const clean = l.phone.replace(/[^0-9]/g, '').slice(-10);
                return (
                  <div key={l.id} className="lead-card">
                    <div className="lead-header-row">
                      <div>
                        <div className="lead-cust-name">
                          {l.customer_name}
                          <span className="tag-pill">{l.stage}</span>
                        </div>
                        <div className="lead-meta">
                          <span><Phone size={12} /> {l.phone}</span>
                          <span>{l.city_area}</span>
                          <span>{l.service}</span>
                        </div>
                      </div>
                      <div className="lead-btns">
                        <a href={`https://wa.me/91${clean}`} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                          <MessageSquare size={13} /> WhatsApp
                        </a>
                        <a href={`tel:${clean}`} className="btn btn-secondary btn-sm">
                          <Phone size={13} /> Call
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })
            : (displayedItems as BusinessContact[]).map((c) => {
                const clean = c.phone.replace(/[^0-9]/g, '').slice(-10);
                return (
                  <div key={c.id} className="lead-card">
                    <div className="lead-header-row">
                      <div>
                        <div className="lead-cust-name">
                          {c.name}
                          {c.designation && <span className="tag-pill">{c.designation}</span>}
                        </div>
                        <div className="lead-meta">
                          <span><Phone size={12} /> {c.phone}</span>
                          {c.company && <span>{c.company}</span>}
                          {c.city_area && <span>{c.city_area}</span>}
                          {c.email && <span>{c.email}</span>}
                        </div>
                        {c.notes && <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px' }}>{c.notes}</div>}
                      </div>
                      <div className="lead-btns">
                        <a href={`https://wa.me/91${clean}`} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                          <MessageSquare size={13} /> WhatsApp
                        </a>
                        <a href={`tel:${clean}`} className="btn btn-secondary btn-sm">
                          <Phone size={13} /> Call
                        </a>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEditModal(c)}>
                          <Edit3 size={13} /> Edit
                        </button>
                        {user.role === 'admin' && (
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(c.id)}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
        </div>
      )}

      {isModalOpen && (
        <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSave}>
              <div className="modal-header">
                <div className="modal-title">{editing ? 'Edit Contact' : 'Add Business Contact'}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Category *</label>
                    <select
                      className="form-select"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value as ContactCategory)}
                    >
                      <option value="referral_partner">Referral Partner</option>
                      <option value="builder_designer">Builder / Interior Designer</option>
                      <option value="business_contact">Other Business Contact</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Full Name *</label>
                    <input className="form-input" required value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Phone (10-digit Indian) *</label>
                    <input className="form-input" required value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Email</label>
                    <input className="form-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Company / Firm</label>
                    <input className="form-input" value={company} onChange={(e) => setCompany(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Designation / Specialty</label>
                    <input className="form-input" value={designation} onChange={(e) => setDesignation(e.target.value)} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">City / Area</label>
                  <input className="form-input" value={cityArea} onChange={(e) => setCityArea(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea rows={2} className="form-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Contact</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
