import React, { useState, useMemo, useEffect } from 'react';
import {
  Phone, MessageSquare, Calendar, Plus, Search,
  AlertCircle, FileText, ArrowRight, X, Download, RefreshCw,
  MapPin, Settings as SettingsIcon, LayoutGrid,
  Sparkles, Users, LogOut, ShieldCheck, TrendingUp, Factory, Send, Upload, BookUser
} from 'lucide-react';
import { Lead, LeadStage, LEAD_STAGES, HubSettings, Partner } from './lib/types';
import {
  getLeads, saveLead, deleteLead, getHubSettings, saveHubSettings,
  calculateSummary, exportLeadsToCsv, fetchLiveLeads, registerPushNotifications,
  getTodayDateString, getOffsetDateString
} from './lib/leadStore';
import { AuthUser, fetchAuthStatus, logoutSession } from './lib/auth';
import JuneWorkspace, { JuneNavigationAction } from './components/JuneWorkspace';
import LoginScreen from './components/LoginScreen';
import InvoicesModule from './components/InvoicesModule';
import PartnersModule from './components/PartnersModule';
import DashboardModule from './components/DashboardModule';
import ContactsModule from './components/ContactsModule';
import OperationsModule from './components/OperationsModule';
import OutreachModule from './components/OutreachModule';
import SettingsHub from './components/SettingsHub';
import DataManagementModal from './components/DataManagementModal';

function fmtINR(amount?: number): string {
  if (!amount || isNaN(amount)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(amount);
}

export default function App() {
  // Authentication state
  const [authChecked, setAuthChecked] = useState(false);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  // Module & Filter navigation
  const [activeModule, setActiveModule] = useState<'dashboard' | 'crm' | 'contacts' | 'operations' | 'outreach' | 'invoices' | 'partners' | 'settings'>('crm');
  const [filterTab, setFilterTab] = useState<'today' | 'all' | 'new' | 'visits' | 'quotes' | 'won'>('today');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'follow_up' | 'recent' | 'quote_desc' | 'name'>('follow_up');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const [isDataModalOpen, setIsDataModalOpen] = useState(false);

  // Core data
  const [leads, setLeads] = useState<Lead[]>(() => getLeads());
  const [partners, setPartners] = useState<Partner[]>([]);
  const [settings, setSettings] = useState<HubSettings>(() => getHubSettings());
  const [invoiceLeadId, setInvoiceLeadId] = useState<string | undefined>(undefined);

  // June AI workspace state
  const [isJuneOpen, setIsJuneOpen] = useState(false);
  const [juneBriefingPrompt, setJuneBriefingPrompt] = useState<string | null>(null);
  const [proactiveDismissed, setProactiveDismissed] = useState(false);
  const [proactiveSpoken, setProactiveSpoken] = useState(false);

  // Modals state
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);

  // Add Lead Form State
  const [newCustName, setNewCustName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCityArea, setNewCityArea] = useState('Ahmedabad');
  const [newService, setNewService] = useState('Modular Kitchen');
  const [newBudget, setNewBudget] = useState('');
  const [newSource, setNewSource] = useState('Phone Call');
  const [newStage, setNewStage] = useState<LeadStage>('Lead');
  const [newNextAction, setNewNextAction] = useState('Initial phone call to qualify requirement');
  const [newFollowUpDate, setNewFollowUpDate] = useState(getTodayDateString());
  const [newAssignedTo, setNewAssignedTo] = useState('');
  const [newPartnerId, setNewPartnerId] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Sync & Action status
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const summary = useMemo(() => calculateSummary(leads), [leads]);
  const today = getTodayDateString();

  // Proactive June voice alert (once per session when both Proactive & Voice are enabled)
  useEffect(() => {
    if (!currentUser || !settings.juneProactiveEnabled || !settings.juneVoiceEnabled || proactiveSpoken || proactiveDismissed) {
      return;
    }
    const urgentCount = summary.overdueFollowUps + summary.todayFollowUps;
    if (urgentCount > 0 || summary.newLeads > 0) {
      setProactiveSpoken(true);
      if ('speechSynthesis' in window) {
        const msg = `Namaste ${currentUser.displayName.split(' ')[0]}! June here. You have ${summary.overdueFollowUps} overdue follow-ups, ${summary.todayFollowUps} due today, and ${summary.newLeads} new enquiries.`;
        const utterance = new SpeechSynthesisUtterance(msg);
        utterance.lang = 'en-IN';
        window.speechSynthesis.speak(utterance);
      }
    }
  }, [currentUser, settings.juneProactiveEnabled, settings.juneVoiceEnabled, summary.overdueFollowUps, summary.todayFollowUps, summary.newLeads, proactiveSpoken, proactiveDismissed]);

  // Check authentication on mount
  useEffect(() => {
    fetchAuthStatus()
      .then((status) => {
        setAuthConfigured(status.configured);
        setCurrentUser(status.authenticated ? status.user : null);
      })
      .catch(() => {
        setAuthConfigured(false);
        setCurrentUser(null);
      })
      .finally(() => {
        setAuthChecked(true);
      });
  }, []);

  async function refreshLeadsFromServer() {
    const res = await fetchLiveLeads();
    setLeads(getLeads());
    if (!res.success && res.error) {
      setSyncStatus(`Notice: ${res.error}`);
    }
  }

  async function loadPartnersList() {
    try {
      const res = await fetch('/api/partners', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && data.success) {
        setPartners(data.partners || []);
      }
    } catch {}
  }

  // Live data sync & deep linking once authenticated
  useEffect(() => {
    if (!currentUser) return;

    refreshLeadsFromServer();
    loadPartnersList();

    const timer = setInterval(() => {
      fetchLiveLeads().then((res) => {
        if (res.success) {
          setLeads(getLeads());
        }
      });
    }, 15000);

    const urlParams = new URLSearchParams(window.location.search);
    const targetLeadId = urlParams.get('leadId');
    if (targetLeadId) {
      const match = getLeads().find((l) => l.id === targetLeadId);
      if (match) setEditingLead(match);
    }

    return () => clearInterval(timer);
  }, [currentUser]);

  const filteredLeads = useMemo(() => {
    const list = leads.filter((lead) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = lead.customer_name.toLowerCase().includes(q);
        const matchesPhone = lead.phone.includes(q);
        const matchesArea = (lead.city_area || '').toLowerCase().includes(q);
        const matchesService = (lead.service || '').toLowerCase().includes(q);
        const matchesPartner = (lead.partner_name || '').toLowerCase().includes(q);
        if (!matchesName && !matchesPhone && !matchesArea && !matchesService && !matchesPartner) return false;
      }

      if (filterTab === 'today') {
        if (lead.stage === 'WON' || lead.stage === 'Lost' || lead.stage === 'Referral') return false;
        return Boolean(lead.next_follow_up_date && lead.next_follow_up_date <= today);
      }
      if (filterTab === 'new') return lead.stage === 'Lead' || lead.stage === 'Contact';
      if (filterTab === 'visits') return lead.stage === 'Site Visit';
      if (filterTab === 'quotes') return lead.stage === 'Quotation' || lead.stage === 'Follow-up' || lead.stage === 'Negotiation';
      if (filterTab === 'won') return lead.stage === 'WON' || lead.stage === 'Installation' || lead.stage === 'Referral';
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'quote_desc') return (b.quote_amount || 0) - (a.quote_amount || 0);
      if (sortBy === 'name') return a.customer_name.localeCompare(b.customer_name);
      if (sortBy === 'recent') return (b.updated_at || '').localeCompare(a.updated_at || '');
      return (a.next_follow_up_date || '9999-12-31').localeCompare(b.next_follow_up_date || '9999-12-31');
    });
  }, [leads, filterTab, searchQuery, today, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / PAGE_SIZE));
  const paginatedLeads = useMemo(
    () => filteredLeads.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredLeads, page]
  );

  useEffect(() => {
    setPage(1);
  }, [filterTab, searchQuery, sortBy]);

  async function handleAddLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newCustName.trim() || !newPhone.trim()) return;
    setActionError(null);

    const partner = partners.find((p) => p.id === newPartnerId);
    const res = await saveLead({
      customer_name: newCustName,
      phone: newPhone,
      city_area: newCityArea,
      service: newService,
      budget: newBudget,
      source: newSource,
      stage: newStage,
      next_action: newNextAction || 'Initial phone call',
      next_follow_up_date: newFollowUpDate || today,
      assigned_to: newAssignedTo.trim() || undefined,
      partner_id: partner?.id || undefined,
      partner_name: partner?.name || undefined,
      notes: newNotes
    });

    if (!res.synced) {
      setActionError(res.error || 'Failed to save lead to server.');
      return;
    }

    setNewCustName('');
    setNewPhone('');
    setNewCityArea('Ahmedabad');
    setNewService('Modular Kitchen');
    setNewBudget('');
    setNewAssignedTo('');
    setNewPartnerId('');
    setNewNotes('');
    setNewNextAction('Initial phone call to qualify requirement');
    setNewFollowUpDate(today);
    setIsAddOpen(false);
    setLeads(getLeads());
  }

  async function handleEditLeadSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLead) return;
    setActionError(null);

    const res = await saveLead(editingLead);
    if (!res.synced) {
      setActionError(res.error || 'Failed to update lead on server.');
      setLeads(getLeads());
      return;
    }

    setEditingLead(null);
    setLeads(getLeads());
  }

  async function handleDeleteLead(id: string) {
    if (!window.confirm('Are you sure you want to permanently delete this lead?')) return;
    setActionError(null);
    const res = await deleteLead(id);
    if (!res.success) {
      setActionError(res.error || 'Unable to delete lead.');
      return;
    }
    setEditingLead(null);
    setLeads(getLeads());
  }

  function handleExportCsv() {
    const csvContent = exportLeadsToCsv(leads);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `JFS_Leads_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleRefreshLive() {
    setSyncLoading(true);
    setSyncStatus('Synchronizing with JFS-OS database…');
    const result = await fetchLiveLeads();
    setSyncLoading(false);
    if (result.success) {
      setSyncStatus(`✓ Synchronized ${result.count} leads from server.`);
      setSettings(getHubSettings());
      setLeads(getLeads());
    } else {
      setSyncStatus(`Notice: ${result.error || 'Sync failed'}`);
    }
    setTimeout(() => setSyncStatus(null), 5000);
  }

  async function handleEnablePush() {
    setPushStatus('Requesting notification permission…');
    const res = await registerPushNotifications();
    setPushStatus(res.message);
    setSettings(getHubSettings());
    setTimeout(() => setPushStatus(null), 6000);
  }

  async function handleLogout() {
    await logoutSession();
    setCurrentUser(null);
  }

  if (!authChecked) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}>
        Verifying JFS-OS session…
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginScreen
        configured={authConfigured}
        onLoginSuccess={(user) => setCurrentUser(user)}
      />
    );
  }

  return (
    <div className="app-container">
      {/* Top Header */}
      <header className="hub-header">
        <div className="hub-header-inner">
          <div className="brand-group">
            <div className="brand-badge">JFS</div>
            <div>
              <div className="brand-title">
                Jangid Furniture Studio
                <span style={{ fontSize: '11px', background: 'rgba(79,184,168,0.2)', color: 'var(--accent-2)', padding: '2px 8px', borderRadius: '10px' }}>
                  JFS-OS
                </span>
              </div>
              <div className="brand-sub" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span><ShieldCheck size={11} style={{ display: 'inline', marginRight: '3px' }} />{currentUser.displayName} ({currentUser.role})</span>
              </div>
            </div>
          </div>

          <div className="header-actions">
            {activeModule === 'crm' && (
              <div className="search-wrapper">
                <Search className="search-icon" size={14} />
                <input
                  type="text"
                  placeholder="Search name, phone, area, partner…"
                  className="search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer' }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}

            <button className="june-dock-btn" onClick={() => setIsJuneOpen(true)}>
              <Sparkles size={15} /> Ask June
            </button>

            {activeModule === 'crm' && (
              <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>
                <Plus size={16} /> Add Lead
              </button>
            )}

            <button className="btn btn-secondary btn-sm" onClick={handleLogout} title="Sign Out">
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Hub Stage */}
      <main className="hub-main">
        {/* Top-Level Module Switcher */}
        <div className="filter-tabs" style={{ marginBottom: '12px', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}>
          <button
            className={`filter-tab ${activeModule === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveModule('dashboard')}
          >
            <TrendingUp size={14} /> Overview
          </button>
          <button
            className={`filter-tab ${activeModule === 'crm' ? 'active' : ''}`}
            onClick={() => setActiveModule('crm')}
          >
            <LayoutGrid size={14} /> CRM ({leads.length})
          </button>
          <button
            className={`filter-tab ${activeModule === 'contacts' ? 'active' : ''}`}
            onClick={() => setActiveModule('contacts')}
          >
            <BookUser size={14} /> Contacts
          </button>
          <button
            className={`filter-tab ${activeModule === 'operations' ? 'active' : ''}`}
            onClick={() => setActiveModule('operations')}
          >
            <Factory size={14} /> Studio Ops
          </button>
          <button
            className={`filter-tab ${activeModule === 'outreach' ? 'active' : ''}`}
            onClick={() => setActiveModule('outreach')}
          >
            <Send size={14} /> Outreach
          </button>
          <button
            className={`filter-tab ${activeModule === 'invoices' ? 'active' : ''}`}
            onClick={() => setActiveModule('invoices')}
          >
            <FileText size={14} /> Invoices
          </button>
          <button
            className={`filter-tab ${activeModule === 'partners' ? 'active' : ''}`}
            onClick={() => setActiveModule('partners')}
          >
            <Users size={14} /> Partners
          </button>
          <button
            className={`filter-tab ${activeModule === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveModule('settings')}
          >
            <SettingsIcon size={14} /> Settings
          </button>
        </div>

        {actionError && (
          <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px', marginBottom: '10px' }}>
            {actionError}
          </div>
        )}

        {syncStatus && (
          <div style={{ padding: '8px 14px', borderRadius: '8px', background: 'var(--panel-2)', border: '1px solid var(--accent-2)', fontSize: '13px', color: 'var(--accent-2)', marginBottom: '10px' }}>
            {syncStatus}
          </div>
        )}

        {pushStatus && (
          <div style={{ padding: '8px 14px', borderRadius: '8px', background: 'rgba(79, 184, 168, 0.15)', border: '1px solid var(--accent-2)', fontSize: '13px', color: '#b2f5ea', marginBottom: '10px' }}>
            {pushStatus}
          </div>
        )}

        {settings.juneProactiveEnabled && !proactiveDismissed && (summary.overdueFollowUps + summary.todayFollowUps + summary.newLeads > 0) && (
          <div style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'rgba(224, 123, 57, 0.12)',
            border: '1px solid rgba(224, 123, 57, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            marginBottom: '12px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
              <Sparkles size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              <span>
                <strong>June Proactive Alert:</strong> {summary.overdueFollowUps} overdue, {summary.todayFollowUps} due today, {summary.newLeads} new enquiries.
              </span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setJuneBriefingPrompt('Give me a concise priority briefing of today’s follow-ups, overdue leads, and new enquiries.');
                  setIsJuneOpen(true);
                }}
              >
                <Sparkles size={13} /> Open June Briefing
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setProactiveDismissed(true)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {activeModule === 'dashboard' ? (
          <DashboardModule leads={leads} user={currentUser} onNavigate={setActiveModule} />
        ) : activeModule === 'contacts' ? (
          <ContactsModule leads={leads} user={currentUser} />
        ) : activeModule === 'operations' ? (
          <OperationsModule leads={leads} user={currentUser} />
        ) : activeModule === 'outreach' ? (
          <OutreachModule leads={leads} partners={partners} />
        ) : activeModule === 'invoices' ? (
          <InvoicesModule
            leads={leads}
            settings={settings}
            user={currentUser}
            preselectedLeadId={invoiceLeadId}
          />
        ) : activeModule === 'partners' ? (
          <PartnersModule
            leads={leads}
            user={currentUser}
            onLeadModified={refreshLeadsFromServer}
          />
        ) : activeModule === 'settings' ? (
          <SettingsHub
            settings={settings}
            onSettingsChange={setSettings}
            user={currentUser}
            onEnablePush={handleEnablePush}
            pushStatus={pushStatus}
            onRefreshDatabase={handleRefreshLive}
            onOpenDataModal={() => setIsDataModalOpen(true)}
          />
        ) : (
          <>
            {/* KPI Stat Row */}
            <div className="kpi-grid">
              <div
                className={`kpi-card ${filterTab === 'today' ? 'active' : ''}`}
                onClick={() => setFilterTab('today')}
                style={{ ['--kpi-accent' as any]: '#e53e3e' }}
              >
                <div className="kpi-val" style={{ color: summary.overdueFollowUps > 0 ? '#fc8181' : undefined }}>
                  {summary.todayFollowUps + summary.overdueFollowUps}
                </div>
                <div className="kpi-label">Today's Focus</div>
                <div className="kpi-sub">
                  {summary.overdueFollowUps > 0 ? `${summary.overdueFollowUps} overdue!` : 'Due today'}
                </div>
              </div>

              <div
                className={`kpi-card ${filterTab === 'new' ? 'active' : ''}`}
                onClick={() => setFilterTab('new')}
                style={{ ['--kpi-accent' as any]: '#3182ce' }}
              >
                <div className="kpi-val">{summary.newLeads}</div>
                <div className="kpi-label">New Enquiries</div>
                <div className="kpi-sub">Needs qualification</div>
              </div>

              <div
                className={`kpi-card ${filterTab === 'visits' ? 'active' : ''}`}
                onClick={() => setFilterTab('visits')}
                style={{ ['--kpi-accent' as any]: '#805ad5' }}
              >
                <div className="kpi-val">{summary.siteVisits}</div>
                <div className="kpi-label">Site Visits</div>
                <div className="kpi-sub">Measurements & Layout</div>
              </div>

              <div
                className={`kpi-card ${filterTab === 'quotes' ? 'active' : ''}`}
                onClick={() => setFilterTab('quotes')}
                style={{ ['--kpi-accent' as any]: '#d69e2e' }}
              >
                <div className="kpi-val">{summary.quotations}</div>
                <div className="kpi-label">Active Quotes</div>
                <div className="kpi-sub">{fmtINR(summary.quotationPipelineValue)}</div>
              </div>

              <div
                className={`kpi-card ${filterTab === 'won' ? 'active' : ''}`}
                onClick={() => setFilterTab('won')}
                style={{ ['--kpi-accent' as any]: '#38a169' }}
              >
                <div className="kpi-val">{summary.wonLeads}</div>
                <div className="kpi-label">Orders Won</div>
                <div className="kpi-sub">{fmtINR(summary.wonRevenue)}</div>
              </div>

              <div
                className={`kpi-card ${filterTab === 'all' ? 'active' : ''}`}
                onClick={() => setFilterTab('all')}
                style={{ ['--kpi-accent' as any]: 'var(--accent-2)' }}
              >
                <div className="kpi-val">{summary.totalLeads}</div>
                <div className="kpi-label">Total Leads</div>
                <div className="kpi-sub">All time</div>
              </div>
            </div>

            {/* Filter Navigation Tabs */}
            <div className="filter-bar">
              <div className="filter-tabs">
                <button
                  className={`filter-tab ${filterTab === 'today' ? 'active' : ''}`}
                  onClick={() => setFilterTab('today')}
                >
                  <AlertCircle size={14} style={{ color: summary.overdueFollowUps > 0 ? '#fc8181' : undefined }} />
                  Today's Action
                  <span className="tab-count">{summary.todayFollowUps + summary.overdueFollowUps}</span>
                </button>
                <button
                  className={`filter-tab ${filterTab === 'all' ? 'active' : ''}`}
                  onClick={() => setFilterTab('all')}
                >
                  All Leads
                  <span className="tab-count">{leads.length}</span>
                </button>
                <button
                  className={`filter-tab ${filterTab === 'new' ? 'active' : ''}`}
                  onClick={() => setFilterTab('new')}
                >
                  New Leads
                  <span className="tab-count">{summary.newLeads}</span>
                </button>
                <button
                  className={`filter-tab ${filterTab === 'visits' ? 'active' : ''}`}
                  onClick={() => setFilterTab('visits')}
                >
                  Site Visits
                  <span className="tab-count">{summary.siteVisits}</span>
                </button>
                <button
                  className={`filter-tab ${filterTab === 'quotes' ? 'active' : ''}`}
                  onClick={() => setFilterTab('quotes')}
                >
                  Quotations
                  <span className="tab-count">{summary.quotations}</span>
                </button>
                <button
                  className={`filter-tab ${filterTab === 'won' ? 'active' : ''}`}
                  onClick={() => setFilterTab('won')}
                >
                  Won Orders
                  <span className="tab-count">{summary.wonLeads}</span>
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  className="form-select"
                  style={{ width: 'auto', padding: '5px 8px', fontSize: '12px' }}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  title="Sort leads"
                >
                  <option value="follow_up">Sort: Follow-up Date</option>
                  <option value="recent">Sort: Recently Updated</option>
                  <option value="quote_desc">Sort: Quote Value</option>
                  <option value="name">Sort: Customer Name</option>
                </select>
                <button className="btn btn-secondary btn-sm" onClick={handleRefreshLive} title="Sync latest leads">
                  <RefreshCw size={13} className={syncLoading ? 'spin' : ''} /> Refresh
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setIsDataModalOpen(true)} title="Bulk import, export & backup">
                  <Upload size={13} /> Import / Export
                </button>
                <button className="btn btn-secondary btn-sm" onClick={handleExportCsv} title="Export leads to CSV file">
                  <Download size={13} /> CSV
                </button>
              </div>
            </div>

            {/* Leads List / Cards Grid */}
            <div className="leads-container">
              {filteredLeads.length === 0 ? (
                <div className="empty-leads">
                  <LayoutGrid size={36} style={{ margin: '0 auto 10px', opacity: 0.4 }} />
                  <h3>No leads found in this view</h3>
                  <p style={{ fontSize: '13px', marginTop: '4px' }}>
                    {searchQuery ? 'Try clearing your search query.' : 'Click "+ Add Lead" above to record a new enquiry.'}
                  </p>
                </div>
              ) : (
                paginatedLeads.map((lead) => {
                  const isOverdue = lead.next_follow_up_date && lead.next_follow_up_date < today && lead.stage !== 'WON' && lead.stage !== 'Lost' && lead.stage !== 'Referral';
                  const isToday = lead.next_follow_up_date && lead.next_follow_up_date === today && lead.stage !== 'WON' && lead.stage !== 'Lost' && lead.stage !== 'Referral';
                  const isWon = lead.stage === 'WON' || lead.stage === 'Installation' || lead.stage === 'Referral';

                  const cleanPhone = lead.phone.replace(/[^0-9]/g, '').slice(-10);
                  const waMessage = encodeURIComponent(
                    `Namaste ${lead.customer_name} ji, this is from Jangid Furniture Studio, Ahmedabad regarding your ${lead.service} inquiry. We are following up regarding your project.`
                  );
                  const waUrl = `https://wa.me/91${cleanPhone}?text=${waMessage}`;

                  return (
                    <div
                      key={lead.id}
                      className={`lead-card ${isOverdue ? 'is-overdue' : ''} ${isToday ? 'is-today' : ''} ${isWon ? 'is-won' : ''}`}
                    >
                      <div className="lead-header-row">
                        <div className="lead-cust-info">
                          <div className="lead-cust-name">
                            {lead.customer_name}
                            <span className={`stage-badge stage-${lead.stage.replace(/[\s-]/g, '_')}`}>
                              {lead.stage}
                            </span>
                          </div>
                          <div className="lead-meta">
                            <span><Phone size={12} /> {lead.phone}</span>
                            <span><MapPin size={12} /> {lead.city_area || 'Ahmedabad'}</span>
                            <span>Source: {lead.source}</span>
                            {lead.assigned_to && <span>Owner: {lead.assigned_to}</span>}
                          </div>
                        </div>

                        {lead.quote_amount ? (
                          <div className="tag-amount">{fmtINR(lead.quote_amount)}</div>
                        ) : null}
                      </div>

                      <div className="lead-action-box">
                        <div className="lead-action-text">
                          <ArrowRight size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span><strong>Next Action:</strong> {lead.next_action}</span>
                        </div>
                        <div>
                          {isOverdue && (
                            <span className="lead-followup-badge badge-overdue">
                              Overdue ({lead.next_follow_up_date})
                            </span>
                          )}
                          {isToday && (
                            <span className="lead-followup-badge badge-today">Due Today</span>
                          )}
                          {!isOverdue && !isToday && lead.next_follow_up_date && (
                            <span className="lead-followup-badge badge-upcoming">
                              Follow-up: {lead.next_follow_up_date}
                            </span>
                          )}
                        </div>
                      </div>

                      {lead.notes && (
                        <div style={{ fontSize: '12.5px', color: 'var(--muted)', background: 'rgba(255,255,255,0.02)', padding: '6px 10px', borderRadius: '6px' }}>
                          {lead.notes}
                        </div>
                      )}

                      <div className="lead-bottom-row">
                        <div className="lead-tags">
                          <span className="tag-pill">{lead.service}</span>
                          {lead.budget && <span className="tag-pill">Budget: {lead.budget}</span>}
                          {lead.partner_name && <span className="tag-pill">Partner: {lead.partner_name}</span>}
                          {lead.site_visit_date && (
                            <span className="tag-pill" style={{ color: 'var(--accent-2)', borderColor: 'rgba(79,184,168,0.3)' }}>
                              <Calendar size={11} style={{ display: 'inline', marginRight: '3px' }} />
                              Visit: {lead.site_visit_date}
                            </span>
                          )}
                        </div>

                        <div className="lead-btns">
                          <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                            <MessageSquare size={13} /> WhatsApp
                          </a>
                          <a href={`tel:${cleanPhone}`} className="btn btn-secondary btn-sm">
                            <Phone size={13} /> Call
                          </a>
                          {isWon && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setInvoiceLeadId(lead.id);
                                setActiveModule('invoices');
                              }}
                            >
                              <FileText size={13} /> Invoice
                            </button>
                          )}
                          <button className="btn btn-secondary btn-sm" onClick={() => setEditingLead(lead)}>
                            Update / Move
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px', marginTop: '14px' }}>
                <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </button>
                <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
                  Page {page} of {totalPages} ({filteredLeads.length} leads)
                </span>
                <button className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* DATA MANAGEMENT MODAL */}
      <DataManagementModal
        isOpen={isDataModalOpen}
        onClose={() => setIsDataModalOpen(false)}
        leads={leads}
        user={currentUser}
        onImportComplete={refreshLeadsFromServer}
      />

      {/* JUNE AI FLOATING WORKSPACE */}
      <JuneWorkspace
        isOpen={isJuneOpen}
        onClose={() => setIsJuneOpen(false)}
        onLeadModified={refreshLeadsFromServer}
        voiceEnabled={Boolean(settings.juneVoiceEnabled)}
        onToggleVoice={(enabled) => setSettings(saveHubSettings({ juneVoiceEnabled: enabled }))}
        initialPrompt={juneBriefingPrompt}
        onInitialPromptConsumed={() => setJuneBriefingPrompt(null)}
        uiContext={{
          active_module: activeModule,
          crm_filter_tab: filterTab,
          search_query: searchQuery,
          sort_by: sortBy,
          visible_leads_count: filteredLeads.length,
          open_modals: {
            add_lead: isAddOpen,
            data_import_export: isDataModalOpen,
            editing_lead: editingLead ? { id: editingLead.id, customer_name: editingLead.customer_name, stage: editingLead.stage } : null
          },
          kpi_summary: summary,
          settings_status: {
            voice_enabled: Boolean(settings.juneVoiceEnabled),
            proactive_enabled: Boolean(settings.juneProactiveEnabled),
            push_notifications_enabled: Boolean(settings.pushNotificationsEnabled),
            gstin_configured: Boolean(settings.gstin)
          }
        }}
        onNavigateAction={(nav: JuneNavigationAction) => {
          if (nav.module) setActiveModule(nav.module);
          if (nav.filter_tab) setFilterTab(nav.filter_tab);
          if (nav.search_query !== undefined && nav.search_query !== null) setSearchQuery(nav.search_query);
          if (nav.open_add_lead) {
            setActiveModule('crm');
            setIsAddOpen(true);
          }
          if (nav.open_data_modal) {
            setIsDataModalOpen(true);
          }
          if (nav.open_lead_id) {
            const target = leads.find((l) => l.id === nav.open_lead_id);
            if (target) {
              setActiveModule('crm');
              setEditingLead(target);
            }
          }
        }}
      />

      {/* ADD LEAD MODAL */}
      {isAddOpen && (
        <div className="modal-overlay" onClick={() => setIsAddOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleAddLeadSubmit}>
              <div className="modal-header">
                <div className="modal-title">Record New Customer Lead</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsAddOpen(false)}>
                  <X size={16} />
                </button>
              </div>

              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Customer Name *</label>
                    <input type="text" required className="form-input" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Phone Number *</label>
                    <input type="tel" required className="form-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">City / Area</label>
                    <input type="text" className="form-input" value={newCityArea} onChange={(e) => setNewCityArea(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Service Required</label>
                    <select className="form-select" value={newService} onChange={(e) => setNewService(e.target.value)}>
                      <option>Modular Kitchen</option>
                      <option>Wardrobes & Storage</option>
                      <option>Aluminium & Glass Partitions</option>
                      <option>Office & Showroom Furniture</option>
                      <option>PVC Cabinets & Panels</option>
                      <option>Full Home Interior</option>
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Initial Stage</label>
                    <select className="form-select" value={newStage} onChange={(e) => setNewStage(e.target.value as LeadStage)}>
                      {LEAD_STAGES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Lead Source</label>
                    <select className="form-select" value={newSource} onChange={(e) => setNewSource(e.target.value)}>
                      <option>Phone Call</option>
                      <option>WhatsApp</option>
                      <option>Website Lead</option>
                      <option>Walk-in</option>
                      <option>Referral</option>
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Assigned To (Staff)</label>
                    <input type="text" placeholder="e.g. Ashutosh" className="form-input" value={newAssignedTo} onChange={(e) => setNewAssignedTo(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Referral Partner</label>
                    <select className="form-select" value={newPartnerId} onChange={(e) => setNewPartnerId(e.target.value)}>
                      <option value="">-- None --</option>
                      {partners.filter((p) => p.status === 'active').map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.partner_type})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ color: 'var(--accent-light)' }}>Next Action *</label>
                  <input type="text" required className="form-input" value={newNextAction} onChange={(e) => setNewNextAction(e.target.value)} />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Next Follow-up Date *</label>
                    <input type="date" required className="form-input" value={newFollowUpDate} onChange={(e) => setNewFollowUpDate(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Estimated Budget</label>
                    <input type="text" className="form-input" value={newBudget} onChange={(e) => setNewBudget(e.target.value)} />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Notes & Requirements</label>
                  <textarea rows={2} className="form-textarea" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsAddOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save New Lead</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT / DETAIL LEAD MODAL */}
      {editingLead && (
        <div className="modal-overlay" onClick={() => setEditingLead(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleEditLeadSave}>
              <div className="modal-header">
                <div>
                  <div className="modal-title">Update Lead: {editingLead.customer_name}</div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                    Phone: {editingLead.phone} · Created: {editingLead.created_at.slice(0, 10)}
                  </div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingLead(null)}>
                  <X size={16} />
                </button>
              </div>

              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" style={{ color: 'var(--accent)' }}>Current Pipeline Stage</label>
                    <select
                      className="form-select"
                      style={{ fontWeight: 700, fontSize: '14px', background: 'var(--panel-2)' }}
                      value={editingLead.stage}
                      onChange={(e) => setEditingLead({ ...editingLead, stage: e.target.value as LeadStage })}
                    >
                      {LEAD_STAGES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Assigned To</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editingLead.assigned_to || ''}
                      onChange={(e) => setEditingLead({ ...editingLead, assigned_to: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group" style={{ background: 'rgba(224,123,57,0.1)', padding: '10px', borderRadius: '8px', border: '1px solid rgba(224,123,57,0.3)' }}>
                  <label className="form-label" style={{ color: 'var(--accent-light)' }}>Next Action *</label>
                  <input
                    type="text"
                    required
                    className="form-input"
                    value={editingLead.next_action || ''}
                    onChange={(e) => setEditingLead({ ...editingLead, next_action: e.target.value })}
                  />

                  <div style={{ marginTop: '8px' }}>
                    <label className="form-label">Next Follow-up Date *</label>
                    <input
                      type="date"
                      required
                      className="form-input"
                      value={editingLead.next_follow_up_date || ''}
                      onChange={(e) => setEditingLead({ ...editingLead, next_follow_up_date: e.target.value })}
                    />
                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingLead({ ...editingLead, next_follow_up_date: today })}>Today</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingLead({ ...editingLead, next_follow_up_date: getOffsetDateString(1) })}>Tomorrow</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingLead({ ...editingLead, next_follow_up_date: getOffsetDateString(3) })}>+3 Days</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingLead({ ...editingLead, next_follow_up_date: getOffsetDateString(7) })}>+1 Week</button>
                    </div>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Quotation Amount (₹)</label>
                    <input
                      type="number"
                      className="form-input"
                      value={editingLead.quote_amount || ''}
                      onChange={(e) => setEditingLead({ ...editingLead, quote_amount: e.target.value ? Number(e.target.value) : undefined })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Site Visit Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={editingLead.site_visit_date || ''}
                      onChange={(e) => setEditingLead({ ...editingLead, site_visit_date: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Area / Location</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editingLead.city_area || ''}
                      onChange={(e) => setEditingLead({ ...editingLead, city_area: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Referral Partner</label>
                    <select
                      className="form-select"
                      value={editingLead.partner_id || ''}
                      onChange={(e) => {
                        const pid = e.target.value;
                        const p = partners.find((x) => x.id === pid);
                        setEditingLead({
                          ...editingLead,
                          partner_id: pid || '',
                          partner_name: p?.name || ''
                        });
                      }}
                    >
                      <option value="">-- None --</option>
                      {partners.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.partner_type})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Work Notes & Discussion Log</label>
                  <textarea
                    rows={3}
                    className="form-textarea"
                    value={editingLead.notes || ''}
                    onChange={(e) => setEditingLead({ ...editingLead, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                {currentUser.role === 'admin' ? (
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteLead(editingLead.id)}>
                    Delete Lead
                  </button>
                ) : <div />}

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditingLead(null)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">Save Changes</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
