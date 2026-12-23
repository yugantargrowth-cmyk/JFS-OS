import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  getSingleton,
  saveSingleton,
  isSupabaseConfigured,
  getSupabaseClient,
  WORKSPACE_TABLE
} from './_lib/supabase.js';
import { isPushConfigured } from './_lib/push.js';
import { requireAuth } from './_lib/auth.js';
import { logAuditEvent } from './_lib/audit.js';
import {
  setCorsHeaders,
  parseJsonBody,
  sanitizeText,
  cleanIndianPhone,
  isValidIndianPhone
} from './_lib/http.js';

export interface StoredIntegrations {
  supabase?: {
    enabled: boolean;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
  };
  groq?: {
    enabled: boolean;
    apiKey?: string;
    model: string;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
    availableModels?: string[];
  };
  website?: {
    enabled: boolean;
    endpointUrl: string;
    webhookSecret?: string;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
  };
  whatsapp?: {
    enabled: boolean;
    studioPhone: string;
    defaultGreeting: string;
    metaPhoneNumberId?: string;
    metaAccessToken?: string;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
  };
  notifications?: {
    enabled: boolean;
    resendApiKey?: string;
    fromEmail?: string;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
  };
  google_sheets?: {
    enabled: boolean;
    webhookUrl: string;
    status: 'connected' | 'not_configured' | 'error';
    lastTestedAt?: string;
    lastError?: string;
  };
}

function maskSecret(val?: string): string {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

function sanitizeIntegrationsForClient(cfg: StoredIntegrations) {
  return {
    supabase: {
      enabled: true,
      urlConfigured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
      anonConfigured: Boolean(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY),
      serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      status: cfg.supabase?.status || (isSupabaseConfigured() ? 'not_configured' : 'not_configured'),
      lastTestedAt: cfg.supabase?.lastTestedAt,
      lastError: cfg.supabase?.lastError
    },
    groq: {
      enabled: cfg.groq?.enabled ?? Boolean(process.env.GROQ_API_KEY),
      hasApiKey: Boolean(cfg.groq?.apiKey || process.env.GROQ_API_KEY),
      apiKeyMasked: maskSecret(cfg.groq?.apiKey || process.env.GROQ_API_KEY),
      model: cfg.groq?.model || process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      availableModels: cfg.groq?.availableModels || ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'],
      status: cfg.groq?.status || 'not_configured',
      lastTestedAt: cfg.groq?.lastTestedAt,
      lastError: cfg.groq?.lastError
    },
    website: {
      enabled: cfg.website?.enabled ?? true,
      endpointUrl: cfg.website?.endpointUrl || 'https://jfs-os.vercel.app/api/leads',
      hasSecret: Boolean(cfg.website?.webhookSecret),
      secretMasked: maskSecret(cfg.website?.webhookSecret),
      status: cfg.website?.status || 'not_configured',
      lastTestedAt: cfg.website?.lastTestedAt,
      lastError: cfg.website?.lastError
    },
    whatsapp: {
      enabled: cfg.whatsapp?.enabled ?? true,
      studioPhone: cfg.whatsapp?.studioPhone || '9714461172',
      defaultGreeting: cfg.whatsapp?.defaultGreeting || 'Namaste {{name}} ji, this is Jangid Furniture Studio regarding your {{service}} inquiry.',
      metaConfigured: Boolean(cfg.whatsapp?.metaPhoneNumberId && cfg.whatsapp?.metaAccessToken),
      metaPhoneNumberId: cfg.whatsapp?.metaPhoneNumberId || '',
      status: cfg.whatsapp?.status || 'not_configured',
      lastTestedAt: cfg.whatsapp?.lastTestedAt,
      lastError: cfg.whatsapp?.lastError
    },
    notifications: {
      enabled: cfg.notifications?.enabled ?? isPushConfigured(),
      pushConfigured: isPushConfigured(),
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
      hasResendKey: Boolean(cfg.notifications?.resendApiKey || process.env.RESEND_API_KEY),
      fromEmail: cfg.notifications?.fromEmail || '',
      status: cfg.notifications?.status || (isPushConfigured() ? 'not_configured' : 'not_configured'),
      lastTestedAt: cfg.notifications?.lastTestedAt,
      lastError: cfg.notifications?.lastError
    },
    google_sheets: {
      enabled: cfg.google_sheets?.enabled ?? false,
      webhookUrl: cfg.google_sheets?.webhookUrl || '',
      status: cfg.google_sheets?.status || 'not_configured',
      lastTestedAt: cfg.google_sheets?.lastTestedAt,
      lastError: cfg.google_sheets?.lastError
    }
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = requireAuth(req, res, ['admin', 'staff']);
  if (!user) return;

  const current: StoredIntegrations = isSupabaseConfigured()
    ? await getSingleton<StoredIntegrations>('integrations_config', {})
    : {};

  if (req.method === 'GET') {
    return res.status(200).json({
      success: true,
      integrations: sanitizeIntegrationsForClient(current)
    });
  }

  if (req.method === 'POST') {
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can modify or test integrations.' });
    }

    const action = typeof req.query.action === 'string' ? req.query.action : 'save';
    const body = parseJsonBody(req);
    const integrationId = sanitizeText(body.id, 40);

    if (action === 'save') {
      if (!isSupabaseConfigured()) {
        return res.status(503).json({ success: false, error: 'Database must be connected to persist integration settings.' });
      }

      const next: StoredIntegrations = { ...current };
      // Saving credentials never auto-marks Connected; resets to not_configured until tested.
      if (integrationId === 'groq') {
        const model = sanitizeText(body.model, 100) || 'llama-3.3-70b-versatile';
        const newKey = typeof body.apiKey === 'string' && body.apiKey.trim() && !body.apiKey.includes('••••')
          ? body.apiKey.trim()
          : current.groq?.apiKey;
        next.groq = {
          enabled: body.enabled !== false,
          apiKey: body.clearKey ? undefined : newKey,
          model,
          status: 'not_configured',
          lastTestedAt: current.groq?.lastTestedAt,
          availableModels: current.groq?.availableModels
        };
      } else if (integrationId === 'website') {
        const endpointUrl = sanitizeText(body.endpointUrl, 300) || 'https://jfs-os.vercel.app/api/leads';
        const newSecret = typeof body.webhookSecret === 'string' && body.webhookSecret.trim() && !body.webhookSecret.includes('••••')
          ? body.webhookSecret.trim()
          : current.website?.webhookSecret;
        next.website = {
          enabled: body.enabled !== false,
          endpointUrl,
          webhookSecret: body.clearSecret ? undefined : newSecret,
          status: 'not_configured'
        };
      } else if (integrationId === 'whatsapp') {
        const phone = cleanIndianPhone(body.studioPhone || '9714461172');
        if (!isValidIndianPhone(phone)) {
          return res.status(400).json({ success: false, error: 'Studio WhatsApp phone must be a valid 10-digit Indian mobile number.' });
        }
        const newToken = typeof body.metaAccessToken === 'string' && body.metaAccessToken.trim() && !body.metaAccessToken.includes('••••')
          ? body.metaAccessToken.trim()
          : current.whatsapp?.metaAccessToken;
        next.whatsapp = {
          enabled: body.enabled !== false,
          studioPhone: phone,
          defaultGreeting: sanitizeText(body.defaultGreeting, 500),
          metaPhoneNumberId: sanitizeText(body.metaPhoneNumberId, 100),
          metaAccessToken: body.clearMeta ? undefined : newToken,
          status: 'not_configured'
        };
      } else if (integrationId === 'notifications') {
        const newKey = typeof body.resendApiKey === 'string' && body.resendApiKey.trim() && !body.resendApiKey.includes('••••')
          ? body.resendApiKey.trim()
          : current.notifications?.resendApiKey;
        next.notifications = {
          enabled: body.enabled !== false,
          resendApiKey: body.clearKey ? undefined : newKey,
          fromEmail: sanitizeText(body.fromEmail, 160),
          status: 'not_configured'
        };
      } else if (integrationId === 'google_sheets') {
        next.google_sheets = {
          enabled: body.enabled !== false,
          webhookUrl: sanitizeText(body.webhookUrl, 400),
          status: 'not_configured'
        };
      } else {
        return res.status(400).json({ success: false, error: 'Unknown integration ID.' });
      }

      await saveSingleton('integrations_config', next);
      await logAuditEvent({
        actor: user.username,
        action: 'update_integration',
        entityType: 'integration',
        entityId: integrationId,
        summary: `Updated configuration for ${integrationId} integration`
      });

      return res.status(200).json({
        success: true,
        integrations: sanitizeIntegrationsForClient(next)
      });
    }

    if (action === 'test') {
      const now = new Date().toISOString();
      const next: StoredIntegrations = { ...current };

      if (integrationId === 'supabase') {
        if (!isSupabaseConfigured()) {
          next.supabase = { enabled: true, status: 'not_configured', lastTestedAt: now, lastError: 'SUPABASE_URL or key missing in server environment.' };
        } else {
          try {
            const sb = getSupabaseClient();
            const { error } = await sb.from(WORKSPACE_TABLE).select('id').limit(1);
            if (error) {
              next.supabase = { enabled: true, status: 'error', lastTestedAt: now, lastError: error.message };
            } else {
              next.supabase = { enabled: true, status: 'connected', lastTestedAt: now };
            }
          } catch (err: any) {
            next.supabase = { enabled: true, status: 'error', lastTestedAt: now, lastError: err?.message || 'Connection failed' };
          }
        }
      } else if (integrationId === 'groq') {
        const apiKey = current.groq?.apiKey || process.env.GROQ_API_KEY || '';
        const selectedModel = current.groq?.model || process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
        if (!apiKey) {
          next.groq = {
            ...(current.groq || { enabled: false, model: selectedModel }),
            status: 'not_configured',
            lastTestedAt: now,
            lastError: 'Groq API key is not configured.'
          };
        } else {
          try {
            const groqRes = await fetch('https://api.groq.com/openai/v1/models', {
              headers: { Authorization: `Bearer ${apiKey}` }
            });
            const groqData = await groqRes.json();
            if (!groqRes.ok) {
              next.groq = {
                ...(current.groq || { enabled: true, model: selectedModel }),
                status: 'error',
                lastTestedAt: now,
                lastError: groqData?.error?.message || `Groq API returned HTTP ${groqRes.status}`
              };
            } else {
              const modelIds: string[] = Array.isArray(groqData.data) ? groqData.data.map((m: any) => m.id) : [];
              const modelExists = modelIds.includes(selectedModel);
              next.groq = {
                ...(current.groq || { enabled: true, model: selectedModel }),
                availableModels: modelIds.slice(0, 20),
                status: modelExists ? 'connected' : 'error',
                lastTestedAt: now,
                lastError: modelExists ? undefined : `Connected to Groq, but selected model "${selectedModel}" is not available.`
              };
            }
          } catch (err: any) {
            next.groq = {
              ...(current.groq || { enabled: true, model: selectedModel }),
              status: 'error',
              lastTestedAt: now,
              lastError: err?.message || 'Network error connecting to Groq.'
            };
          }
        }
      } else if (integrationId === 'whatsapp') {
        const phone = cleanIndianPhone(current.whatsapp?.studioPhone || '9714461172');
        if (!isValidIndianPhone(phone)) {
          next.whatsapp = {
            ...(current.whatsapp || { enabled: false, studioPhone: '', defaultGreeting: '' }),
            status: 'error',
            lastTestedAt: now,
            lastError: 'Invalid 10-digit Indian WhatsApp number.'
          };
        } else {
          next.whatsapp = {
            ...(current.whatsapp || { enabled: true, studioPhone: phone, defaultGreeting: '' }),
            status: 'connected',
            lastTestedAt: now
          };
        }
      } else if (integrationId === 'website') {
        const url = current.website?.endpointUrl || 'https://jfs-os.vercel.app/api/leads';
        try {
          new URL(url);
          next.website = {
            ...(current.website || { enabled: true, endpointUrl: url }),
            status: 'connected',
            lastTestedAt: now
          };
        } catch {
          next.website = {
            ...(current.website || { enabled: true, endpointUrl: url }),
            status: 'error',
            lastTestedAt: now,
            lastError: 'Invalid website endpoint URL.'
          };
        }
      } else if (integrationId === 'notifications') {
        if (!isPushConfigured()) {
          next.notifications = {
            ...(current.notifications || { enabled: false }),
            status: 'not_configured',
            lastTestedAt: now,
            lastError: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set in server environment.'
          };
        } else {
          next.notifications = {
            ...(current.notifications || { enabled: true }),
            status: 'connected',
            lastTestedAt: now
          };
        }
      } else if (integrationId === 'google_sheets') {
        const url = current.google_sheets?.webhookUrl || '';
        if (!url) {
          next.google_sheets = {
            enabled: false,
            webhookUrl: '',
            status: 'not_configured',
            lastTestedAt: now,
            lastError: 'Google Apps Script / Sheets webhook URL not configured.'
          };
        } else {
          try {
            const gRes = await fetch(url, { method: 'GET' });
            next.google_sheets = {
              enabled: true,
              webhookUrl: url,
              status: gRes.ok ? 'connected' : 'error',
              lastTestedAt: now,
              lastError: gRes.ok ? undefined : `Webhook returned HTTP ${gRes.status}`
            };
          } catch (err: any) {
            next.google_sheets = {
              enabled: true,
              webhookUrl: url,
              status: 'error',
              lastTestedAt: now,
              lastError: err?.message || 'Failed to reach Google Sheets webhook.'
            };
          }
        }
      }

      if (isSupabaseConfigured()) {
        await saveSingleton('integrations_config', next).catch(() => {});
      }

      return res.status(200).json({
        success: true,
        integrations: sanitizeIntegrationsForClient(next)
      });
    }

    return res.status(400).json({ success: false, error: 'Unsupported action.' });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
