import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  listWorkspaceRecords,
  getWorkspaceRecord,
  updateWorkspaceRecord,
  insertWorkspaceRecord,
  getSingleton,
  isSupabaseConfigured
} from '../_lib/supabase.js';

import { requireAuth } from '../_lib/auth.js';
import { setCorsHeaders, parseJsonBody, checkRateLimit, sanitizeText } from '../_lib/http.js';
import { DEFAULT_JUNE_PROFILE, JuneProfile } from '../_lib/juneProfile.js';

const DEFAULT_JFS_KNOWLEDGE = {
  business_name: 'Jangid Furniture Studio',
  founded: '2014 by Ashutosh Jangid',
  location: 'Ahmedabad, Gujarat, India',
  phone: '+91 97144 61172',
  email: 'jangidfurniturestudio@gmail.com',
  services: [
    'Modular Kitchen (L-Shape, U-Shape, Parallel, Acrylic, Membrane finishes)',
    'Wardrobes & Storage (Sliding, Hinged, Walk-in, floor-to-ceiling)',
    'Aluminium & Glass Partitions (Corporate cabins, 10mm toughened glass, slim black profile)',
    'Office & Showroom Furniture (Workstations, reception desks, MD cabins)',
    'PVC Cabinets & Panels (100% waterproof vanity and utility units)',
    'Full Home Interior'
  ],
  pipeline_stages: [
    'Lead', 'Contact', 'Qualify', 'Site Visit', 'Requirement',
    'Quotation', 'Follow-up', 'Negotiation', 'WON', 'Installation',
    'Referral', 'Lost'
  ],
  standard_operating_rules: [
    'Free site measurement in Ahmedabad',
    'Quotation turnaround: 24-48 hours after site visit',
    'Every active lead must have a specific Next Action and Next Follow-up Date',
    'Payment terms: 40% advance on confirmation, 50% on factory material dispatch, 10% on handover completion'
  ]
};

// Available Tools for June
const JUNE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_leads',
      description: 'Search leads by customer name, phone number, city area, or service.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Name, phone number, or keywords to search for' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_lead_details',
      description: 'Get full details of a specific lead by its ID or phone number.',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'string', description: 'Unique ID of the lead' }
        },
        required: ['lead_id']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_dashboard_summary',
      description: 'Get high-level summary of lead counts across pipeline stages, overdue follow-ups, and quotation value.',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_followups',
      description: "Get list of leads due for follow-up today or overdue.",
      parameters: {
        type: 'object',
        properties: {
          filter: { type: 'string', enum: ['today', 'overdue', 'all_active'], description: 'Follow-up filter' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_lead_status',
      description: 'Update the pipeline stage of an unambiguous lead record.',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'string', description: 'Lead ID to update' },
          stage: {
            type: 'string',
            enum: ['Lead', 'Contact', 'Qualify', 'Site Visit', 'Requirement', 'Quotation', 'Follow-up', 'Negotiation', 'WON', 'Installation', 'Referral', 'Lost'],
            description: 'New stage for the lead'
          },
          next_action: { type: 'string', description: 'Optional next action description' },
          next_follow_up_date: { type: 'string', description: 'Next follow-up date in YYYY-MM-DD format' }
        },
        required: ['lead_id', 'stage']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_note',
      description: 'Add a dated note or discussion log to a lead.',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'string', description: 'Lead ID' },
          note: { type: 'string', description: 'Note content to append' }
        },
        required: ['lead_id', 'note']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_lead',
      description: 'Update quote amount, site visit date, or contact details of an unambiguous lead.',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'string', description: 'Lead ID' },
          quote_amount: { type: 'number', description: 'Quote amount in INR' },
          site_visit_date: { type: 'string', description: 'Site visit date YYYY-MM-DD' },
          next_action: { type: 'string', description: 'Next action' },
          next_follow_up_date: { type: 'string', description: 'Next follow-up date YYYY-MM-DD' },
          city_area: { type: 'string', description: 'Area / location' }
        },
        required: ['lead_id']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_partners',
      description: 'List registered trade and contractor partners.',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'assign_partner',
      description: 'Assign a trade partner to a lead.',
      parameters: {
        type: 'object',
        properties: {
          lead_id: { type: 'string', description: 'Lead ID' },
          partner_id: { type: 'string', description: 'Partner ID' },
          partner_name: { type: 'string', description: 'Partner Name' }
        },
        required: ['lead_id', 'partner_name']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_invoices',
      description: 'Retrieve saved invoices, payment status, and outstanding balances from the database.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional customer name or invoice number filter' },
          status: { type: 'string', enum: ['unpaid', 'partial', 'paid', 'overdue', 'cancelled'], description: 'Optional status filter' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_commissions',
      description: 'Retrieve partner commission records, calculation basis, and approval/payment status.',
      parameters: {
        type: 'object',
        properties: {
          partner_name: { type: 'string', description: 'Optional partner name filter' },
          status: { type: 'string', enum: ['pending', 'approved', 'paid', 'disputed', 'cancelled'], description: 'Optional status filter' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_referrals',
      description: 'List partner-referred leads and their conversion status.',
      parameters: {
        type: 'object',
        properties: {
          partner_name: { type: 'string', description: 'Optional partner name filter' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_full_workspace_status',
      description: 'Get live status and real metrics across every JFS-OS module, page, and widget (Overview, CRM, Contacts, Studio Ops tasks/production/expenses, Outreach campaigns, Invoices, Partners, Commissions, and Integrations).',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'navigate_workspace',
      description: 'Navigate the JFS-OS UI to a specific module/page, CRM filter tab, search query, or open a specific lead or modal.',
      parameters: {
        type: 'object',
        properties: {
          module: {
            type: 'string',
            enum: ['dashboard', 'crm', 'contacts', 'operations', 'outreach', 'invoices', 'partners', 'settings'],
            description: 'Target page/module in JFS-OS'
          },
          filter_tab: {
            type: 'string',
            enum: ['today', 'all', 'new', 'visits', 'quotes', 'won'],
            description: 'Optional CRM filter tab (when module is crm)'
          },
          search_query: {
            type: 'string',
            description: 'Optional search text to filter CRM leads'
          },
          open_lead_id: {
            type: 'string',
            description: 'Optional lead ID to open its Edit/Update modal'
          },
          open_add_lead: {
            type: 'boolean',
            description: 'Set true to open the Add Lead modal'
          },
          open_data_modal: {
            type: 'boolean',
            description: 'Set true to open the Import/Export Data modal'
          }
        },
        required: ['module']
      }
    }
  }
];

// Tool Executor against authoritative database
async function executeToolCall(toolName: string, args: any, user: string): Promise<any> {
  const todayStr = new Date().toISOString().slice(0, 10);

  if (toolName === 'search_leads') {
    const q = (args.query || '').toLowerCase().trim();
    if (!q) return { count: 0, matches: [] };

    const allLeads = await listWorkspaceRecords('leads', 500);
    const matches = allLeads.filter((l) => {
      const name = (l.customer_name || '').toLowerCase();
      const phone = (l.phone || '').toLowerCase();
      const area = (l.city_area || '').toLowerCase();
      const srv = (l.service || '').toLowerCase();
      return name.includes(q) || phone.includes(q) || area.includes(q) || srv.includes(q);
    });

    return {
      count: matches.length,
      matches: matches.map((m) => ({
        id: m.id,
        customer_name: m.customer_name,
        phone: m.phone,
        city_area: m.city_area,
        service: m.service,
        stage: m.stage,
        next_action: m.next_action,
        next_follow_up_date: m.next_follow_up_date,
        quote_amount: m.quote_amount
      }))
    };
  }

  if (toolName === 'get_lead_details') {
    const lead = await getWorkspaceRecord('leads', args.lead_id);
    if (!lead) return { error: `No lead found with ID ${args.lead_id}` };
    return lead;
  }

  if (toolName === 'get_dashboard_summary') {
    const leads = await listWorkspaceRecords('leads', 500);
    let todayFollowups = 0;
    let overdueFollowups = 0;
    let pipelineValue = 0;
    let wonRevenue = 0;
    const stageBreakdown: Record<string, number> = {};

    for (const l of leads) {
      const st = l.stage || 'Lead';
      stageBreakdown[st] = (stageBreakdown[st] || 0) + 1;

      if (['Quotation', 'Follow-up', 'Negotiation'].includes(st)) {
        if (l.quote_amount) pipelineValue += Number(l.quote_amount);
      }
      if (['WON', 'Installation', 'Referral'].includes(st)) {
        if (l.quote_amount) wonRevenue += Number(l.quote_amount);
      }

      if (st !== 'WON' && st !== 'Lost' && st !== 'Referral') {
        if (l.next_follow_up_date === todayStr) todayFollowups++;
        else if (l.next_follow_up_date && l.next_follow_up_date < todayStr) overdueFollowups++;
      }
    }

    return {
      total_leads: leads.length,
      today_followups: todayFollowups,
      overdue_followups: overdueFollowups,
      quotation_pipeline_inr: pipelineValue,
      won_revenue_inr: wonRevenue,
      stage_breakdown: stageBreakdown
    };
  }

  if (toolName === 'get_followups') {
    const leads = await listWorkspaceRecords('leads', 500);
    const filter = args.filter || 'all_active';

    const active = leads.filter((l) => l.stage !== 'WON' && l.stage !== 'Lost' && l.stage !== 'Referral');
    let results: any[] = [];

    if (filter === 'today') {
      results = active.filter((l) => l.next_follow_up_date === todayStr);
    } else if (filter === 'overdue') {
      results = active.filter((l) => l.next_follow_up_date && l.next_follow_up_date < todayStr);
    } else {
      results = active.filter((l) => l.next_follow_up_date && l.next_follow_up_date <= todayStr);
    }

    return {
      count: results.length,
      leads: results.map((l) => ({
        id: l.id,
        customer_name: l.customer_name,
        phone: l.phone,
        stage: l.stage,
        next_action: l.next_action,
        next_follow_up_date: l.next_follow_up_date,
        is_overdue: l.next_follow_up_date < todayStr
      }))
    };
  }

  if (toolName === 'update_lead_status') {
    const existing = await getWorkspaceRecord('leads', args.lead_id);
    if (!existing) return { error: `Lead ${args.lead_id} not found.` };

    const oldStage = existing.stage;
    const patch: any = {
      stage: args.stage,
      updated_at: new Date().toISOString()
    };
    if (args.next_action) patch.next_action = args.next_action;
    if (args.next_follow_up_date) patch.next_follow_up_date = args.next_follow_up_date;

    const updated = await updateWorkspaceRecord('leads', args.lead_id, patch);

    // Audit log
    await insertWorkspaceRecord('june_actions', {
      user: user || 'Owner',
      action: 'update_lead_status',
      lead_id: args.lead_id,
      customer_name: existing.customer_name,
      old_stage: oldStage,
      new_stage: args.stage,
      timestamp: new Date().toISOString(),
      result: 'success'
    });

    await insertWorkspaceRecord('activity_log', {
      type: 'june_update_stage',
      message: `June moved ${existing.customer_name} from ${oldStage} to ${args.stage}.`,
      lead_id: args.lead_id,
      created_at: new Date().toISOString()
    });

    return {
      success: true,
      lead_id: args.lead_id,
      customer_name: existing.customer_name,
      old_stage: oldStage,
      new_stage: args.stage,
      next_action: updated?.next_action,
      next_follow_up_date: updated?.next_follow_up_date
    };
  }

  if (toolName === 'add_note') {
    const existing = await getWorkspaceRecord('leads', args.lead_id);
    if (!existing) return { error: `Lead ${args.lead_id} not found.` };

    const datePrefix = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const formattedNote = `[${datePrefix} - June]: ${args.note}`;
    const newNotes = existing.notes ? `${existing.notes}\n${formattedNote}` : formattedNote;

    await updateWorkspaceRecord('leads', args.lead_id, {
      notes: newNotes,
      updated_at: new Date().toISOString()
    });

    await insertWorkspaceRecord('june_actions', {
      user: user || 'Owner',
      action: 'add_note',
      lead_id: args.lead_id,
      customer_name: existing.customer_name,
      note: args.note,
      timestamp: new Date().toISOString(),
      result: 'success'
    });

    return { success: true, message: `Note added to ${existing.customer_name}.` };
  }

  if (toolName === 'update_lead') {
    const existing = await getWorkspaceRecord('leads', args.lead_id);
    if (!existing) return { error: `Lead ${args.lead_id} not found.` };

    const patch: any = { updated_at: new Date().toISOString() };
    if (args.quote_amount !== undefined) patch.quote_amount = Number(args.quote_amount);
    if (args.site_visit_date) patch.site_visit_date = args.site_visit_date;
    if (args.next_action) patch.next_action = args.next_action;
    if (args.next_follow_up_date) patch.next_follow_up_date = args.next_follow_up_date;
    if (args.city_area) patch.city_area = args.city_area;

    const updated = await updateWorkspaceRecord('leads', args.lead_id, patch);

    await insertWorkspaceRecord('june_actions', {
      user: user || 'Owner',
      action: 'update_lead',
      lead_id: args.lead_id,
      customer_name: existing.customer_name,
      changes: patch,
      timestamp: new Date().toISOString(),
      result: 'success'
    });

    return { success: true, updated };
  }

  if (toolName === 'get_partners') {
    const partners = await listWorkspaceRecords('partners', 100);
    return { count: partners.length, partners };
  }

  if (toolName === 'assign_partner') {
    const existing = await getWorkspaceRecord('leads', args.lead_id);
    if (!existing) return { error: `Lead ${args.lead_id} not found.` };

    const updated = await updateWorkspaceRecord('leads', args.lead_id, {
      partner_id: args.partner_id || '',
      partner_name: args.partner_name,
      updated_at: new Date().toISOString()
    });

    await insertWorkspaceRecord('june_actions', {
      user: user || 'Owner',
      action: 'assign_partner',
      lead_id: args.lead_id,
      customer_name: existing.customer_name,
      partner_name: args.partner_name,
      timestamp: new Date().toISOString(),
      result: 'success'
    });

    return { success: true, lead_id: args.lead_id, partner_name: args.partner_name };
  }

  if (toolName === 'get_invoices') {
    const invoices = await listWorkspaceRecords('invoices', 200);
    const q = (args.query || '').toLowerCase().trim();
    const st = (args.status || '').toLowerCase().trim();
    const filtered = invoices.filter((inv) => {
      if (st && String(inv.status || '').toLowerCase() !== st) return false;
      if (q) {
        const matchNum = String(inv.invoice_number || '').toLowerCase().includes(q);
        const matchName = String(inv.customer_name || '').toLowerCase().includes(q);
        return matchNum || matchName;
      }
      return true;
    });
    return {
      count: filtered.length,
      invoices: filtered.slice(0, 25).map((inv) => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        customer_name: inv.customer_name,
        invoice_date: inv.invoice_date,
        due_date: inv.due_date,
        subtotal: inv.subtotal,
        tax_amount: inv.tax_amount,
        total_amount: inv.total_amount,
        paid_amount: inv.paid_amount,
        outstanding_balance: inv.outstanding_balance,
        status: inv.status
      }))
    };
  }

  if (toolName === 'get_commissions') {
    const commissions = await listWorkspaceRecords('commissions', 200);
    const pName = (args.partner_name || '').toLowerCase().trim();
    const st = (args.status || '').toLowerCase().trim();
    const filtered = commissions.filter((c) => {
      if (st && String(c.status || '').toLowerCase() !== st) return false;
      if (pName && !String(c.partner_name || '').toLowerCase().includes(pName)) return false;
      return true;
    });
    return {
      count: filtered.length,
      commissions: filtered.slice(0, 25).map((c) => ({
        id: c.id,
        partner_name: c.partner_name,
        customer_name: c.customer_name,
        invoice_number: c.invoice_number,
        commission_type: c.commission_type,
        sale_value: c.sale_value,
        eligible_cost: c.eligible_cost,
        eligible_profit: c.eligible_profit,
        calculated_amount: c.calculated_amount,
        final_amount: c.final_amount,
        status: c.status
      }))
    };
  }

  if (toolName === 'get_referrals') {
    const leads = await listWorkspaceRecords('leads', 500);
    const pName = (args.partner_name || '').toLowerCase().trim();
    const referred = leads.filter((l) => {
      if (!l.partner_id && !l.partner_name) return false;
      if (pName && !String(l.partner_name || '').toLowerCase().includes(pName)) return false;
      return true;
    });
    return {
      count: referred.length,
      referrals: referred.slice(0, 30).map((l) => ({
        lead_id: l.id,
        customer_name: l.customer_name,
        phone: l.phone,
        stage: l.stage,
        quote_amount: l.quote_amount,
        partner_id: l.partner_id,
        partner_name: l.partner_name
      }))
    };
  }

  if (toolName === 'get_full_workspace_status') {
    const [leads, invoices, partners, commissions, tasks, projects, expenses, campaigns] = await Promise.all([
      listWorkspaceRecords('leads', 500),
      listWorkspaceRecords('invoices', 300),
      listWorkspaceRecords('partners', 200),
      listWorkspaceRecords('commissions', 300),
      listWorkspaceRecords('studio_tasks', 200),
      listWorkspaceRecords('production_projects', 200),
      listWorkspaceRecords('expenses', 200),
      listWorkspaceRecords('outreach_campaigns', 100)
    ]);

    const activeInvoices = invoices.filter((i) => i.status !== 'cancelled');
    const billed = activeInvoices.reduce((s, i) => s + Number(i.total_amount || 0), 0);
    const collected = activeInvoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
    const outstanding = activeInvoices.reduce((s, i) => s + Number(i.outstanding_balance || 0), 0);
    const overdueInvoices = activeInvoices.filter((i) => i.status === 'overdue').length;

    const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const pendingTasks = tasks.filter((t) => t.status !== 'done').length;
    const activeProjects = projects.filter((p) => p.stage !== 'Handed Over').length;

    const pendingComms = commissions.filter((c) => c.status === 'pending').length;
    const approvedComms = commissions.filter((c) => c.status === 'approved').length;
    const paidCommsAmount = commissions
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + Number(c.paid_amount || c.final_amount || 0), 0);

    const overdueLeads = leads.filter(
      (l) => !['WON', 'Lost', 'Referral'].includes(l.stage) && l.next_follow_up_date && l.next_follow_up_date < todayStr
    ).length;
    const todayLeads = leads.filter(
      (l) => !['WON', 'Lost', 'Referral'].includes(l.stage) && l.next_follow_up_date === todayStr
    ).length;

    return {
      overview: {
        total_leads: leads.length,
        overdue_followups: overdueLeads,
        today_followups: todayLeads,
        total_billed_inr: billed,
        total_collected_inr: collected,
        total_outstanding_inr: outstanding,
        total_expenses_inr: totalExpenses,
        net_cashflow_inr: collected - totalExpenses
      },
      crm: {
        new_enquiries: leads.filter((l) => l.stage === 'Lead' || l.stage === 'Contact').length,
        site_visits: leads.filter((l) => l.stage === 'Site Visit').length,
        active_quotations: leads.filter((l) => ['Quotation', 'Follow-up', 'Negotiation'].includes(l.stage)).length,
        won_orders: leads.filter((l) => ['WON', 'Installation', 'Referral'].includes(l.stage)).length
      },
      operations: {
        total_tasks: tasks.length,
        pending_tasks: pendingTasks,
        active_production_projects: activeProjects,
        total_expenses_count: expenses.length
      },
      outreach: {
        total_campaigns: campaigns.length
      },
      invoices: {
        active_count: activeInvoices.length,
        overdue_count: overdueInvoices,
        outstanding_inr: outstanding
      },
      partners_and_commissions: {
        active_partners: partners.filter((p) => p.status === 'active').length,
        total_partners: partners.length,
        pending_commissions: pendingComms,
        approved_unpaid_commissions: approvedComms,
        paid_commissions_inr: paidCommsAmount
      }
    };
  }

  if (toolName === 'navigate_workspace') {
    return {
      navigated: true,
      module: args.module,
      filter_tab: args.filter_tab || null,
      search_query: args.search_query ?? null,
      open_lead_id: args.open_lead_id || null,
      open_add_lead: Boolean(args.open_add_lead),
      open_data_modal: Boolean(args.open_data_modal)
    };
  }

  return { error: `Unknown tool: ${toolName}` };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(req, res, { methods: 'GET, POST, OPTIONS' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authUser = requireAuth(req, res, ['admin', 'staff']);
  if (!authUser) return;

  const rate = checkRateLimit(`june:${authUser.username}`, 30, 5 * 60 * 1000);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return res.status(429).json({
      error: `Rate limit reached. Please wait ${rate.retryAfterSeconds} seconds before sending another message.`
    });
  }

  try {
    const body = parseJsonBody(req);
    const message = sanitizeText(body.message, 2000);
    const conversationId = sanitizeText(body.conversation_id, 100) || `conv_${Date.now()}`;
    const uiContext = body.ui_context && typeof body.ui_context === 'object' ? body.ui_context : null;
    const user = authUser.displayName;

    if (!message) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const integrationsCfg = isSupabaseConfigured()
      ? await getSingleton<Record<string, any>>('integrations_config', {})
      : {};
    const apiKey = process.env.GROQ_API_KEY || integrationsCfg?.groq?.apiKey || '';
    if (!apiKey) {
      return res.status(503).json({
        error: 'Groq API Key is not configured. Add GROQ_API_KEY in Vercel or in Integration Settings.'
      });
    }

    // Retrieve shared business knowledge and custom June personality profile
    const [knowledge, juneProfile] = await Promise.all([
      getSingleton('knowledge', DEFAULT_JFS_KNOWLEDGE),
      getSingleton<JuneProfile>('june_profile', DEFAULT_JUNE_PROFILE)
    ]);

    // Retrieve conversation history from database
    let pastMessages: any[] = [];
    if (isSupabaseConfigured()) {
      try {
        const chats = await listWorkspaceRecords('june_chat', 40);
        pastMessages = chats
          .filter((c) => c.conversation_id === conversationId)
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          .slice(-10); // Last 10 turns
      } catch (chatFetchErr) {
        console.warn('Error reading chat history:', chatFetchErr);
      }
    }

    const systemPrompt = `You are JUNE, the senior operations and sales partner AI for Jangid Furniture Studio (Ahmedabad, Gujarat).
Your role is to help the business owner manage incoming inquiries, track quotations, schedule site visits, and push leads through the sales pipeline.

OWNER-DEFINED PERSONALITY & BEHAVIOR:
- Tone Preset: ${juneProfile.tone_preset}
- Language & Style: ${juneProfile.language_style}
- Personality & Role: ${juneProfile.personality_prompt}
- Operational Behavior (What to do & how to do it):
${juneProfile.behavior_instructions}

KEY DIRECTIVES (NON-NEGOTIABLE SAFETY):
1. TRUTHFUL & ACCURATE: Never fabricate data, profit figures, invoices, or payment records. Distinguish retrieved database facts from assumptions and explain calculation sources (e.g., subtotal, GST, payments, or commission basis). If data is missing or unretrieved, say so explicitly.
2. AMBIGUITY & MUTATION SAFETY: When asked to update, move, or modify a lead (e.g. "move Ramesh to Site Visit"):
   - Call 'search_leads' first.
   - If MULTIPLE leads match, DO NOT guess. List all matching leads with their phone/area/stage and ask the user to clarify.
   - Never claim an invoice or payment is completed unless confirmed by a saved database record from 'get_invoices' or 'get_commissions'.
   - For sensitive financial actions (creating/cancelling invoices, approving/paying commissions), inform the user to complete them in the Invoices or Commissions module with appropriate authorization.
3. CONCISE & OPERATIONAL: Keep responses clear, business-like, and professional. Confirm actions with exact details of what changed.
4. CURRENT USER: ${authUser.displayName} (Role: ${authUser.role}).
5. DASHBOARD NAVIGATION & LIVE UI AWARENESS:
   - You can see the user's current screen state: ${uiContext ? JSON.stringify(uiContext) : 'Not provided'}.
   - Use 'get_full_workspace_status' whenever the user asks about the overall status of pages, widgets, KPIs, operations, outreach, invoices, or partners.
   - Use 'navigate_workspace' whenever the user asks you to open, go to, show, or navigate to any page/module (Overview/dashboard, CRM, Contacts, Studio Ops/operations, Outreach, Invoices, Partners, Settings), filter leads, search, or open a lead/modal.
   - Available modules & buttons: Overview (KPIs, cashflow, alerts), CRM (Today's Action, All/New/Visits/Quotes/Won tabs, Search, Sort, Add Lead, Import/Export, WhatsApp/Call/Invoice/Update buttons), Contacts (Directory), Studio Ops (Tasks, Production Projects, Expenses), Outreach (Campaigns), Invoices (Create Invoice, Print/PDF, Record Payment, Cancel), Partners (Partners, Commissions, Commission Rules), Settings (Business/GST, June Voice & Proactive Mode, Integrations).
4. JFS KNOWLEDGE:
   - Business: ${knowledge.business_name} (Founded ${knowledge.founded})
   - Location: ${knowledge.location} | Phone: ${knowledge.phone}
   - Services: ${JSON.stringify(knowledge.services)}
   - Standard Stages: ${JSON.stringify(knowledge.pipeline_stages)}
   - Rules: ${JSON.stringify(knowledge.standard_operating_rules)}`;

    // Build OpenAI-compatible message array
    const messagesPayload: any[] = [
      { role: 'system', content: systemPrompt }
    ];

    for (const pm of pastMessages) {
      messagesPayload.push({
        role: pm.role === 'user' ? 'user' : 'assistant',
        content: pm.content
      });
    }

    messagesPayload.push({ role: 'user', content: message });

    // Call Groq API with configured model (or fallback model)
    const primaryModel = integrationsCfg?.groq?.model || process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
    const fallbackModel = 'llama-3.3-70b-versatile';

    let groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: primaryModel,
        messages: messagesPayload,
        tools: JUNE_TOOLS,
        tool_choice: 'auto',
        temperature: 0.2,
        max_tokens: 1500
      })
    });

    // Fallback if primary model ID is not available on user tier
    if (!groqRes.ok && primaryModel !== fallbackModel) {
      console.warn(`Groq primary model ${primaryModel} returned status ${groqRes.status}. Retrying with fallback ${fallbackModel}...`);
      groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: fallbackModel,
          messages: messagesPayload,
          tools: JUNE_TOOLS,
          tool_choice: 'auto',
          temperature: 0.2,
          max_tokens: 1500
        })
      });
    }

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      throw new Error(`Groq API error (${groqRes.status}): ${errText}`);
    }

    const groqData = await groqRes.json();
    const responseMessage = groqData.choices?.[0]?.message;

    if (!responseMessage) {
      throw new Error('Empty response received from Groq model.');
    }

    const actionsExecuted: any[] = [];

    // Handle tool calls if the model invoked tools
    if (responseMessage.tool_calls && Array.isArray(responseMessage.tool_calls)) {
      messagesPayload.push(responseMessage);

      for (const tc of responseMessage.tool_calls) {
        const fnName = tc.function.name;
        let fnArgs = {};
        try {
          fnArgs = JSON.parse(tc.function.arguments || '{}');
        } catch {}

        const toolResult = await executeToolCall(fnName, fnArgs, user);
        actionsExecuted.push({ tool: fnName, arguments: fnArgs, result: toolResult });

        messagesPayload.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: fnName,
          content: JSON.stringify(toolResult)
        });
      }

      // Second round-trip to let model synthesize answer after tools
      const secondRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: primaryModel,
          messages: messagesPayload,
          temperature: 0.2,
          max_tokens: 1500
        })
      });

      if (secondRes.ok) {
        const secondData = await secondRes.json();
        const finalReply = secondData.choices?.[0]?.message?.content || 'Action executed successfully.';

        // Persist conversation
        if (isSupabaseConfigured()) {
          try {
            await insertWorkspaceRecord('june_chat', {
              conversation_id: conversationId,
              role: 'user',
              content: message,
              created_at: new Date().toISOString()
            });
            await insertWorkspaceRecord('june_chat', {
              conversation_id: conversationId,
              role: 'assistant',
              content: finalReply,
              actions: actionsExecuted,
              created_at: new Date().toISOString()
            });
          } catch {}
        }

        return res.status(200).json({
          reply: finalReply,
          conversation_id: conversationId,
          actionsExecuted
        });
      }
    }

    const reply = responseMessage.content || 'I have reviewed the workspace.';

    // Persist conversation
    if (isSupabaseConfigured()) {
      try {
        await insertWorkspaceRecord('june_chat', {
          conversation_id: conversationId,
          role: 'user',
          content: message,
          created_at: new Date().toISOString()
        });
        await insertWorkspaceRecord('june_chat', {
          conversation_id: conversationId,
          role: 'assistant',
          content: reply,
          actions: actionsExecuted,
          created_at: new Date().toISOString()
        });
      } catch {}
    }

    return res.status(200).json({
      reply,
      conversation_id: conversationId,
      actionsExecuted
    });

  } catch (err: any) {
    console.error('[API /api/june/chat error]:', err);
    return res.status(500).json({
      error: err.message || 'Error processing June chat request.'
    });
  }
}
