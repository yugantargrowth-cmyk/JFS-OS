import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon, Database, Sparkles, Globe, MessageSquare,
  Bell, FileSpreadsheet, CheckCircle2, AlertCircle, RefreshCw, Save, BellRing, Download, Volume2
} from 'lucide-react';
import { HubSettings } from '../lib/types';
import { saveHubSettings } from '../lib/leadStore';
import { AuthUser } from '../lib/auth';

interface SettingsHubProps {
  settings: HubSettings;
  onSettingsChange: (s: HubSettings) => void;
  user: AuthUser;
  onEnablePush: () => void;
  pushStatus: string | null;
  onRefreshDatabase: () => void;
  onOpenDataModal: () => void;
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'connected') {
    return (
      <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(56,161,105,0.2)', color: '#68d391', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <CheckCircle2 size={11} /> Connected
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(229,62,62,0.2)', color: '#fc8181', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <AlertCircle size={11} /> Error
      </span>
    );
  }
  return (
    <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(255,255,255,0.08)', color: 'var(--muted)' }}>
      Not configured
    </span>
  );
}

export default function SettingsHub({
  settings,
  onSettingsChange,
  user,
  onEnablePush,
  pushStatus,
  onRefreshDatabase,
  onOpenDataModal
}: SettingsHubProps) {
  const [integrations, setIntegrations] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable Integration Fields
  const [groqKey, setGroqKey] = useState('');
  const [groqModel, setGroqModel] = useState('llama-3.3-70b-versatile');
  const [websiteUrl, setWebsiteUrl] = useState('https://jfs-os.vercel.app/api/leads');
  const [waPhone, setWaPhone] = useState('9714461172');
  const [waGreeting, setWaGreeting] = useState('');
  const [sheetsUrl, setSheetsUrl] = useState('');

  // June Personality & Behavior Prompts
  const [juneTone, setJuneTone] = useState('Professional Operations Partner');
  const [juneLangStyle, setJuneLangStyle] = useState('English (India) with warm, respectful greeting (Namaste)');
  const [junePersonality, setJunePersonality] = useState('');
  const [juneBehavior, setJuneBehavior] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  async function loadIntegrations() {
    setLoading(true);
    try {
      const [res, profRes] = await Promise.all([
        fetch('/api/integrations', { credentials: 'include' }),
        fetch('/api/june/conversations?resource=profile', { credentials: 'include' })
      ]);
      const data = await res.json();
      if (res.ok && data.success) {
        setIntegrations(data.integrations);
        setGroqModel(data.integrations.groq?.model || 'llama-3.3-70b-versatile');
        setWebsiteUrl(data.integrations.website?.endpointUrl || 'https://jfs-os.vercel.app/api/leads');
        setWaPhone(data.integrations.whatsapp?.studioPhone || '9714461172');
        setWaGreeting(data.integrations.whatsapp?.defaultGreeting || '');
        setSheetsUrl(data.integrations.google_sheets?.webhookUrl || '');
      }
      const profData = await profRes.json().catch(() => ({}));
      if (profRes.ok && profData.success && profData.profile) {
        setJuneTone(profData.profile.tone_preset || 'Professional Operations Partner');
        setJuneLangStyle(profData.profile.language_style || '');
        setJunePersonality(profData.profile.personality_prompt || '');
        setJuneBehavior(profData.profile.behavior_instructions || '');
      }
    } catch {
      setError('Failed to load integrations.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveJuneProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/june/conversations?resource=profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          tone_preset: juneTone,
          language_style: juneLangStyle,
          personality_prompt: junePersonality,
          behavior_instructions: juneBehavior
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to save June personality prompts.');
        return;
      }
      setMessage('✓ Saved June personality & behavior prompts. Changes apply immediately to June.');
    } catch {
      setError('Network error saving June personality.');
    } finally {
      setSavingProfile(false);
    }
  }

  useEffect(() => {
    loadIntegrations();
  }, []);

  async function handleSave(id: string, payload: Record<string, any>) {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/integrations?action=save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id, ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to save integration');
        return;
      }
      setIntegrations(data.integrations);
      setGroqKey('');
      setMessage(`Saved ${id} settings. Click "Test Connection" to verify live connectivity.`);
    } catch {
      setError('Network error saving integration.');
    }
  }

  async function handleTest(id: string) {
    setTestingId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/integrations?action=test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Connection test failed.');
      } else {
        setIntegrations(data.integrations);
        const st = data.integrations[id];
        if (st?.status === 'connected') {
          setMessage(`✓ ${id} connection verified!`);
        } else {
          setError(st?.lastError || `${id} is ${st?.status}.`);
        }
      }
    } catch {
      setError('Network error testing connection.');
    } finally {
      setTestingId(null);
    }
  }

  const isAdmin = user.role === 'admin';

  return (
    <div className="settings-section" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="settings-title">
        <SettingsIcon size={18} /> Integration & System Settings Hub
      </div>

      {message && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(79,184,168,0.15)', border: '1px solid var(--accent-2)', color: '#b2f5ea', fontSize: '13px' }}>
          {message}
        </div>
      )}
      {error && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px' }}>
          {error}
        </div>
      )}
      {pushStatus && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(79,184,168,0.15)', border: '1px solid var(--accent-2)', color: '#b2f5ea', fontSize: '13px' }}>
          {pushStatus}
        </div>
      )}

      {/* Business & GST Profile */}
      <div className="guide-box">
        <strong style={{ color: 'var(--text)', fontSize: '14px', display: 'block', marginBottom: '10px' }}>
          Business Profile & GST Configuration (Used on Invoices)
        </strong>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Business Name</label>
            <input
              className="form-input"
              value={settings.businessName}
              onChange={(e) => onSettingsChange(saveHubSettings({ businessName: e.target.value }))}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Business GSTIN</label>
            <input
              className="form-input"
              placeholder="e.g. 24ABCDE1234F1Z5"
              value={settings.gstin || ''}
              onChange={(e) => onSettingsChange(saveHubSettings({ gstin: e.target.value.toUpperCase() }))}
            />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Business Address</label>
            <input
              className="form-input"
              value={settings.businessAddress || ''}
              onChange={(e) => onSettingsChange(saveHubSettings({ businessAddress: e.target.value }))}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Default GST Rate (%)</label>
            <input
              type="number"
              min="0"
              max="28"
              className="form-input"
              value={settings.defaultGstRate ?? 18}
              onChange={(e) => onSettingsChange(saveHubSettings({ defaultGstRate: Number(e.target.value) || 0 }))}
            />
          </div>
        </div>
      </div>

      {/* June AI Voice & Proactive Preferences */}
      <div className="guide-box">
        <strong style={{ color: 'var(--text)', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
          <Sparkles size={15} style={{ color: 'var(--accent)' }} /> June AI — Voice & Proactive Assistant
        </strong>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer', fontSize: '13px' }}>
            <div>
              <strong style={{ display: 'block' }}>Verbal Voice Replies (Text-to-Speech)</strong>
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                June automatically speaks her answers aloud using your device voice when replying.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.juneVoiceEnabled)}
              onChange={(e) => onSettingsChange(saveHubSettings({ juneVoiceEnabled: e.target.checked }))}
              style={{ width: '18px', height: '18px', accentColor: 'var(--accent-2)' }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer', fontSize: '13px' }}>
            <div>
              <strong style={{ display: 'block' }}>Proactive June Mode</strong>
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                June proactively monitors overdue follow-ups, due-today actions, and new leads to alert you with a briefing.
              </span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.juneProactiveEnabled)}
              onChange={(e) => onSettingsChange(saveHubSettings({ juneProactiveEnabled: e.target.checked }))}
              style={{ width: '18px', height: '18px', accentColor: 'var(--accent-2)' }}
            />
          </label>

          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                if ('speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                  const u = new SpeechSynthesisUtterance('Namaste! June voice is active and ready to assist Jangid Furniture Studio.');
                  u.lang = 'en-IN';
                  window.speechSynthesis.speak(u);
                } else {
                  alert('Speech synthesis is not supported in this browser.');
                }
              }}
            >
              <Volume2 size={13} /> Test June Voice
            </button>
          </div>

          {/* Custom Personality & Behavior Prompts */}
          <form onSubmit={handleSaveJuneProfile} style={{ marginTop: '10px', paddingTop: '12px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <strong style={{ fontSize: '13.5px', color: 'var(--text)' }}>
              June Custom Personality & Behavior Prompts
            </strong>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Tone / Persona</label>
                <select className="form-select" value={juneTone} onChange={(e) => setJuneTone(e.target.value)}>
                  <option value="Professional Operations Partner">Professional Operations Partner</option>
                  <option value="Warm & Friendly Family Business Advisor">Warm & Friendly Family Business Advisor</option>
                  <option value="Crisp Executive Brief">Crisp Executive Brief (Short & Direct)</option>
                  <option value="Sales Coach & Closer">Sales Coach & Closer</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Language & Speaking Style</label>
                <input
                  className="form-input"
                  value={juneLangStyle}
                  onChange={(e) => setJuneLangStyle(e.target.value)}
                  placeholder="e.g. Hinglish, Gujarati-English, or crisp Indian English"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Personality & Role Prompt (Who June is & how she behaves)</label>
              <textarea
                rows={3}
                className="form-textarea"
                value={junePersonality}
                onChange={(e) => setJunePersonality(e.target.value)}
                placeholder="Describe June's personality, attitude, and how she should speak to you..."
              />
            </div>

            <div className="form-group">
              <label className="form-label">Custom Instructions (What to do & how to do it)</label>
              <textarea
                rows={4}
                className="form-textarea"
                value={juneBehavior}
                onChange={(e) => setJuneBehavior(e.target.value)}
                placeholder="- Always list overdue follow-ups first&#10;- Mention exact INR amounts and phone numbers&#10;- Ask before changing lead stages..."
              />
            </div>

            {isAdmin && (
              <div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingProfile}>
                  <Save size={13} /> {savingProfile ? 'Saving…' : 'Save June Personality & Prompts'}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Data Management & Backup */}
      <div className="guide-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <strong style={{ color: 'var(--text)', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Database size={15} style={{ color: 'var(--accent-2)' }} /> Data Management, Import, Export & Backup
          </strong>
          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
            Bulk import CSV/Excel/JSON leads, export records, or download a full JSON backup.
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-secondary btn-sm" onClick={onRefreshDatabase}>
            <RefreshCw size={13} /> Sync Database
          </button>
          <button className="btn btn-primary btn-sm" onClick={onOpenDataModal}>
            <Download size={13} /> Open Import / Export
          </button>
        </div>
      </div>

      {loading || !integrations ? (
        <div style={{ padding: '20px', color: 'var(--muted)' }}>Loading integration states…</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '14px' }}>
          {/* 1. Supabase */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Database size={15} style={{ color: 'var(--accent-2)' }} /> Supabase Database
              </strong>
              <StatusBadge status={integrations.supabase.status} />
            </div>
            <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '10px' }}>
              URL: {integrations.supabase.urlConfigured ? 'Configured in server env' : 'Missing'} ·
              Service Key: {integrations.supabase.serviceRoleConfigured ? 'Configured' : 'Missing'}
              {integrations.supabase.lastTestedAt && <div>Last tested: {integrations.supabase.lastTestedAt.slice(0, 19).replace('T', ' ')}</div>}
            </div>
            {isAdmin && (
              <button className="btn btn-secondary btn-sm" disabled={testingId === 'supabase'} onClick={() => handleTest('supabase')}>
                <RefreshCw size={12} /> {testingId === 'supabase' ? 'Testing…' : 'Test Connection'}
              </button>
            )}
          </div>

          {/* 2. Groq AI */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Sparkles size={15} style={{ color: 'var(--accent)' }} /> Groq AI (June Assistant)
              </strong>
              <StatusBadge status={integrations.groq.status} />
            </div>
            <div className="form-group">
              <label className="form-label">API Key ({integrations.groq.hasApiKey ? `Saved: ${integrations.groq.apiKeyMasked}` : 'Not set'})</label>
              <input
                type="password"
                className="form-input"
                placeholder="gsk_... (stored server-side only)"
                value={groqKey}
                onChange={(e) => setGroqKey(e.target.value)}
                disabled={!isAdmin}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Model</label>
              <select className="form-select" value={groqModel} onChange={(e) => setGroqModel(e.target.value)} disabled={!isAdmin}>
                <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile</option>
                <option value="openai/gpt-oss-120b">openai/gpt-oss-120b</option>
                {(integrations.groq.availableModels || []).filter((m: string) => m !== 'llama-3.3-70b-versatile' && m !== 'openai/gpt-oss-120b').map((m: string) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            {integrations.groq.lastError && (
              <div style={{ fontSize: '11.5px', color: '#fc8181', marginBottom: '8px' }}>{integrations.groq.lastError}</div>
            )}
            {isAdmin && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-primary btn-sm" onClick={() => handleSave('groq', { apiKey: groqKey, model: groqModel })}>
                  <Save size={12} /> Save
                </button>
                <button className="btn btn-secondary btn-sm" disabled={testingId === 'groq'} onClick={() => handleTest('groq')}>
                  <RefreshCw size={12} /> {testingId === 'groq' ? 'Testing…' : 'Test Connection'}
                </button>
              </div>
            )}
          </div>

          {/* 3. WhatsApp */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MessageSquare size={15} style={{ color: '#48bb78' }} /> WhatsApp Click-to-Chat
              </strong>
              <StatusBadge status={integrations.whatsapp.status} />
            </div>
            <div className="form-group">
              <label className="form-label">Studio WhatsApp Number (10-digit)</label>
              <input className="form-input" value={waPhone} onChange={(e) => setWaPhone(e.target.value)} disabled={!isAdmin} />
            </div>
            <div className="form-group">
              <label className="form-label">Default Greeting Template</label>
              <input className="form-input" value={waGreeting} onChange={(e) => setWaGreeting(e.target.value)} disabled={!isAdmin} />
            </div>
            {isAdmin && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={() => handleSave('whatsapp', { studioPhone: waPhone, defaultGreeting: waGreeting })}>
                  <Save size={12} /> Save
                </button>
                <button className="btn btn-secondary btn-sm" disabled={testingId === 'whatsapp'} onClick={() => handleTest('whatsapp')}>
                  <RefreshCw size={12} /> Test Phone
                </button>
                <a
                  href={`https://wa.me/91${waPhone.replace(/[^0-9]/g, '').slice(-10)}?text=${encodeURIComponent('JFS-OS WhatsApp test message')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-whatsapp btn-sm"
                >
                  Open Test Link
                </a>
              </div>
            )}
          </div>

          {/* 4. Website Lead Capture */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Globe size={15} style={{ color: 'var(--accent-2)' }} /> Website Lead Capture
              </strong>
              <StatusBadge status={integrations.website.status} />
            </div>
            <div className="form-group">
              <label className="form-label">Lead Webhook Endpoint</label>
              <input className="form-input" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} disabled={!isAdmin} />
            </div>
            {isAdmin && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-primary btn-sm" onClick={() => handleSave('website', { endpointUrl: websiteUrl })}>
                  <Save size={12} /> Save
                </button>
                <button className="btn btn-secondary btn-sm" disabled={testingId === 'website'} onClick={() => handleTest('website')}>
                  <RefreshCw size={12} /> Test Endpoint
                </button>
              </div>
            )}
          </div>

          {/* 5. Notifications (Web Push) */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Bell size={15} style={{ color: 'var(--accent-2)' }} /> Web Push Notifications
              </strong>
              <StatusBadge status={integrations.notifications.status} />
            </div>
            <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '10px' }}>
              Server VAPID Keys: {integrations.notifications.pushConfigured ? 'Configured' : 'Missing in server env'}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" onClick={onEnablePush}>
                <BellRing size={12} /> Enable Browser Push
              </button>
              {isAdmin && (
                <button className="btn btn-secondary btn-sm" disabled={testingId === 'notifications'} onClick={() => handleTest('notifications')}>
                  <RefreshCw size={12} /> Test Server Config
                </button>
              )}
            </div>
          </div>

          {/* 6. Google Sheets Sync */}
          <div className="guide-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileSpreadsheet size={15} style={{ color: '#48bb78' }} /> Google Sheets Sync
              </strong>
              <StatusBadge status={integrations.google_sheets.status} />
            </div>
            <div className="form-group">
              <label className="form-label">Apps Script / Webhook URL</label>
              <input
                className="form-input"
                placeholder="https://script.google.com/macros/s/..."
                value={sheetsUrl}
                onChange={(e) => setSheetsUrl(e.target.value)}
                disabled={!isAdmin}
              />
            </div>
            {integrations.google_sheets.lastError && (
              <div style={{ fontSize: '11.5px', color: '#fc8181', marginBottom: '8px' }}>{integrations.google_sheets.lastError}</div>
            )}
            {isAdmin && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-primary btn-sm" onClick={() => handleSave('google_sheets', { webhookUrl: sheetsUrl })}>
                  <Save size={12} /> Save
                </button>
                <button className="btn btn-secondary btn-sm" disabled={testingId === 'google_sheets'} onClick={() => handleTest('google_sheets')}>
                  <RefreshCw size={12} /> Test Connection
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
