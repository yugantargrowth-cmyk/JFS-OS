import { Lead, HubSettings } from './types';

const LEADS_STORAGE_KEY = 'jfs_leads_v2';
const SETTINGS_STORAGE_KEY = 'jfs_hub_settings_v2';

export function getTodayDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getOffsetDateString(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const DEFAULT_SETTINGS: HubSettings = {
  businessName: 'Jangid Furniture Studio',
  ownerPhone: '+919714461172',
  businessAddress: 'Ahmedabad, Gujarat, India',
  businessEmail: 'jangidfurniturestudio@gmail.com',
  defaultGstRate: 18,
  pushNotificationsEnabled: false
};

export function getLeads(): Lead[] {
  try {
    const raw = localStorage.getItem(LEADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Error reading leads from storage:', e);
    return [];
  }
}

export function setLeadsCache(leads: Lead[]): void {
  try {
    localStorage.setItem(LEADS_STORAGE_KEY, JSON.stringify(leads));
  } catch (e) {
    console.error('Error writing leads cache:', e);
  }
}

/**
 * Pure merge helper: server records are authoritative.
 * Only keeps a local record over a server record if it has never been synced
 * (i.e. absent from server) or if local `updated_at` is strictly newer than server `updated_at`.
 */
export function mergeServerAndLocalLeads(serverLeads: Lead[], localLeads: Lead[]): Lead[] {
  const localMap = new Map<string, Lead>();
  for (const l of localLeads) {
    localMap.set(l.id, l);
  }

  const mergedList: Lead[] = [];
  const seenIds = new Set<string>();

  for (const serverLead of serverLeads) {
    const cleanP = (serverLead.phone || '').replace(/[^0-9]/g, '').slice(-10);
    const localMatch = localMap.get(serverLead.id);
    const serverTime = new Date(serverLead.updated_at || serverLead.created_at || 0).getTime();
    const localTime = localMatch ? new Date(localMatch.updated_at || localMatch.created_at || 0).getTime() : 0;

    // Server is authoritative whenever server timestamp >= local timestamp
    const useLocal = Boolean(localMatch && localTime > serverTime);
    const chosen = useLocal && localMatch ? localMatch : serverLead;

    mergedList.push({
      ...chosen,
      id: serverLead.id,
      customer_name: chosen.customer_name || 'Customer',
      phone: cleanP || chosen.phone || '',
      city_area: chosen.city_area || 'Ahmedabad',
      service: chosen.service || 'Modular Kitchen',
      source: chosen.source || 'Website Lead',
      stage: chosen.stage || 'Lead',
      next_action: chosen.next_action || 'Review lead',
      next_follow_up_date: chosen.next_follow_up_date || getTodayDateString(),
      created_at: serverLead.created_at || chosen.created_at || new Date().toISOString(),
      updated_at: chosen.updated_at || serverLead.updated_at || new Date().toISOString()
    });
    seenIds.add(serverLead.id);
  }

  // Preserve purely local unsynced leads (e.g. created offline)
  for (const localLead of localLeads) {
    if (!seenIds.has(localLead.id)) {
      mergedList.push(localLead);
    }
  }

  return mergedList.sort(
    (a, b) => new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime()
  );
}

export async function saveLead(
  leadData: Partial<Lead> & { customer_name: string; phone: string }
): Promise<{ lead: Lead; synced: boolean; error?: string }> {
  const currentLeads = getLeads();
  const now = new Date().toISOString();
  const isUpdate = Boolean(leadData.id && currentLeads.some((l) => l.id === leadData.id));

  if (isUpdate && leadData.id) {
    const existing = currentLeads.find((l) => l.id === leadData.id)!;
    const updatedLocal: Lead = {
      ...existing,
      ...leadData,
      updated_at: now
    };

    try {
      const res = await fetch('/api/leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...leadData,
          id: existing.id,
          expected_updated_at: existing.updated_at
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (res.status === 409 && data.serverLead) {
          // Server has a newer version (e.g. updated by June AI); refresh cache with serverLead
          const refreshed = currentLeads.map((l) => (l.id === existing.id ? data.serverLead : l));
          setLeadsCache(refreshed);
          return { lead: data.serverLead, synced: false, error: data.error };
        }
        return { lead: existing, synced: false, error: data.error || `Server error (${res.status})` };
      }

      const savedLead: Lead = data.lead || updatedLocal;
      const nextList = currentLeads.map((l) => (l.id === savedLead.id ? savedLead : l));
      setLeadsCache(nextList);
      return { lead: savedLead, synced: true };
    } catch (err: any) {
      return { lead: existing, synced: false, error: err.message || 'Network error updating lead' };
    }
  }

  // Create new lead
  const cleanPhone = leadData.phone.replace(/[^0-9]/g, '').slice(-10);
  const newLead: Lead = {
    id: leadData.id || `lead-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    customer_name: leadData.customer_name.trim(),
    phone: cleanPhone || leadData.phone.trim(),
    email: leadData.email ? leadData.email.trim() : '',
    city_area: leadData.city_area ? leadData.city_area.trim() : 'Ahmedabad',
    service: leadData.service || 'Modular Kitchen',
    budget: leadData.budget || '',
    source: leadData.source || 'Phone Call',
    stage: leadData.stage || 'Lead',
    next_action: leadData.next_action || 'Initial phone call to qualify requirement',
    next_follow_up_date: leadData.next_follow_up_date || getTodayDateString(),
    quote_amount: leadData.quote_amount ? Number(leadData.quote_amount) : undefined,
    site_visit_date: leadData.site_visit_date || '',
    notes: leadData.notes || '',
    assigned_to: leadData.assigned_to || '',
    partner_id: leadData.partner_id || '',
    partner_name: leadData.partner_name || '',
    billing_address: leadData.billing_address || '',
    gstin: leadData.gstin || '',
    created_at: now,
    updated_at: now
  };

  try {
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(newLead)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      return { lead: newLead, synced: false, error: data.error || `Server error (${res.status})` };
    }
    const savedLead: Lead = data.lead || newLead;
    const deduped = currentLeads.filter((l) => l.id !== savedLead.id);
    setLeadsCache([savedLead, ...deduped]);
    return { lead: savedLead, synced: true };
  } catch (err: any) {
    return { lead: newLead, synced: false, error: err.message || 'Network error saving lead' };
  }
}

export async function deleteLead(leadId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/leads?id=${encodeURIComponent(leadId)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok && res.status !== 404) {
      return { success: false, error: data.error || `Delete failed (${res.status})` };
    }

    const currentLeads = getLeads();
    setLeadsCache(currentLeads.filter((l) => l.id !== leadId));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error deleting lead' };
  }
}

// Authoritative live fetch from server API
export async function fetchLiveLeads(): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    const res = await fetch('/api/leads', { credentials: 'include' });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { success: false, count: 0, error: 'API returned non-JSON response' };
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { success: false, count: 0, error: errData.error || `Server responded with status ${res.status}` };
    }
    const data = await res.json();
    if (data.success && Array.isArray(data.leads)) {
      const mergedList = mergeServerAndLocalLeads(data.leads, getLeads());
      setLeadsCache(mergedList);
      saveHubSettings({ lastSyncedAt: new Date().toISOString() });
      return { success: true, count: mergedList.length };
    }
    return { success: true, count: 0 };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message };
  }
}

export function getHubSettings(): HubSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveHubSettings(patch: Partial<HubSettings>): HubSettings {
  const current = getHubSettings();
  const updated = { ...current, ...patch };
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export interface HubSummary {
  totalLeads: number;
  newLeads: number;
  todayFollowUps: number;
  overdueFollowUps: number;
  siteVisits: number;
  quotations: number;
  wonLeads: number;
  lostLeads: number;
  quotationPipelineValue: number;
  wonRevenue: number;
}

export function calculateSummary(leads: Lead[]): HubSummary {
  const today = getTodayDateString();
  let newLeads = 0;
  let todayFollowUps = 0;
  let overdueFollowUps = 0;
  let siteVisits = 0;
  let quotations = 0;
  let wonLeads = 0;
  let lostLeads = 0;
  let quotationPipelineValue = 0;
  let wonRevenue = 0;

  for (const lead of leads) {
    if (lead.stage === 'Lead' || lead.stage === 'Contact') newLeads++;
    if (lead.stage === 'Site Visit') siteVisits++;
    if (lead.stage === 'Quotation' || lead.stage === 'Follow-up' || lead.stage === 'Negotiation') {
      quotations++;
      if (lead.quote_amount) quotationPipelineValue += Number(lead.quote_amount);
    }
    if (lead.stage === 'WON' || lead.stage === 'Installation' || lead.stage === 'Referral') {
      wonLeads++;
      if (lead.quote_amount) wonRevenue += Number(lead.quote_amount);
    }
    if (lead.stage === 'Lost') {
      lostLeads++;
    }

    if (lead.stage !== 'WON' && lead.stage !== 'Lost' && lead.stage !== 'Referral') {
      const fDate = lead.next_follow_up_date;
      if (fDate) {
        if (fDate === today) {
          todayFollowUps++;
        } else if (fDate < today) {
          overdueFollowUps++;
        }
      }
    }
  }

  return {
    totalLeads: leads.length,
    newLeads,
    todayFollowUps,
    overdueFollowUps,
    siteVisits,
    quotations,
    wonLeads,
    lostLeads,
    quotationPipelineValue,
    wonRevenue
  };
}

export function exportLeadsToCsv(leads: Lead[]): string {
  const headers = [
    'ID',
    'Customer Name',
    'Phone',
    'Email',
    'City Area',
    'Service',
    'Budget',
    'Source',
    'Stage',
    'Assigned To',
    'Partner',
    'Next Action',
    'Next Follow-up Date',
    'Quote Amount',
    'Site Visit Date',
    'Notes',
    'Created At'
  ];

  const rows = leads.map((l) => [
    `"${l.id}"`,
    `"${(l.customer_name || '').replace(/"/g, '""')}"`,
    `"${(l.phone || '').replace(/"/g, '""')}"`,
    `"${(l.email || '').replace(/"/g, '""')}"`,
    `"${(l.city_area || '').replace(/"/g, '""')}"`,
    `"${(l.service || '').replace(/"/g, '""')}"`,
    `"${(l.budget || '').replace(/"/g, '""')}"`,
    `"${(l.source || '').replace(/"/g, '""')}"`,
    `"${l.stage}"`,
    `"${(l.assigned_to || '').replace(/"/g, '""')}"`,
    `"${(l.partner_name || '').replace(/"/g, '""')}"`,
    `"${(l.next_action || '').replace(/"/g, '""')}"`,
    `"${l.next_follow_up_date || ''}"`,
    l.quote_amount || '',
    `"${l.site_visit_date || ''}"`,
    `"${(l.notes || '').replace(/"/g, '""')}"`,
    `"${l.created_at || ''}"`
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerPushNotifications(): Promise<{ success: boolean; message: string }> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { success: false, message: 'Web Push is not supported by your browser.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { success: false, message: 'Notification permission was denied.' };
  }

  try {
    const keyRes = await fetch('/api/push/subscribe', { credentials: 'include' });
    if (!keyRes.ok) throw new Error('Could not fetch VAPID key');
    const { publicKey } = await keyRes.json();
    if (!publicKey) throw new Error('No public VAPID key returned');

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
    }

    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ subscription })
    });

    if (!saveRes.ok) throw new Error('Failed to save subscription on server');

    saveHubSettings({ pushNotificationsEnabled: true });
    return { success: true, message: 'Push notifications activated successfully! You will receive an alert whenever a new lead arrives.' };
  } catch (err: any) {
    return { success: false, message: err.message || 'Error subscribing to notifications' };
  }
}
