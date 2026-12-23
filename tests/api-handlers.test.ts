import { describe, it, expect, beforeEach, vi } from 'vitest';
import { signSessionToken } from '../api/_lib/auth';

// In-memory store mocking api/lib/supabase.ts
const mockDb = new Map<string, Map<string, any>>();

function getTable(name: string) {
  if (!mockDb.has(name)) mockDb.set(name, new Map());
  return mockDb.get(name)!;
}

vi.mock('../api/_lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  insertWorkspaceRecord: async (table: string, data: any) => {
    const t = getTable(table);
    const id = data.id || `rec_${Date.now()}`;
    const row = { ...data, id };
    t.set(id, row);
    return row;
  },
  listWorkspaceRecords: async (table: string) => {
    return Array.from(getTable(table).values());
  },
  getWorkspaceRecord: async (table: string, id: string) => {
    return getTable(table).get(id) || null;
  },
  updateWorkspaceRecord: async (table: string, id: string, patch: any) => {
    const t = getTable(table);
    const existing = t.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, id };
    t.set(id, updated);
    return updated;
  },
  deleteWorkspaceRecord: async (table: string, id: string) => {
    getTable(table).delete(id);
    return true;
  },
  getSingleton: async (_k: string, fb: any) => fb
}));

vi.mock('../api/_lib/push', () => ({
  sendPushToAll: async () => ({ sent: 0, failed: 0 }),
  isPushConfigured: () => false,
  getVapidPublicKey: () => null
}));

import leadsHandler from '../api/leads';
import invoicesHandler from '../api/invoices';
import partnersHandler from '../api/partners';
import commissionsHandler from '../api/commissions';

function mockReq(method: string, body?: any, token?: string, query: Record<string, string> = {}) {
  return {
    method,
    body,
    query,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    socket: { remoteAddress: '127.0.0.1' }
  } as any;
}

function mockRes() {
  const res: any = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this.body = data;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

describe('End-to-End API Workflows (Tests A, B, C, E)', () => {
  let adminToken = '';
  let staffToken = '';

  beforeEach(() => {
    mockDb.clear();
    process.env.JFS_AUTH_SECRET = 'test-super-secret-key-for-vitest-12345';
    process.env.JFS_ADMIN_PASSWORD = 'AdminPass!2026';
    process.env.JFS_STAFF_PASSWORD = 'StaffPass!2026';
    adminToken = signSessionToken({ username: 'admin', role: 'admin', displayName: 'Owner' });
    staffToken = signSessionToken({ username: 'staff', role: 'staff', displayName: 'Staff' });
  });

  it('TEST E: blocks unauthorized access to protected endpoints', async () => {
    for (const [handler, method] of [
      [leadsHandler, 'GET'],
      [leadsHandler, 'PATCH'],
      [leadsHandler, 'DELETE'],
      [invoicesHandler, 'GET'],
      [partnersHandler, 'GET'],
      [commissionsHandler, 'GET']
    ] as const) {
      const res = mockRes();
      await handler(mockReq(method), res);
      expect(res.statusCode).toBe(401);
    }
  });

  it('TEST A, B, C: executes full lead -> invoice -> payment -> partner -> commission workflow', async () => {
    // 1. Public website enquiry
    const webRes = mockRes();
    await leadsHandler(
      mockReq('POST', {
        name: 'Vikram Patel',
        phone: '9825098250',
        city: 'Bopal, Ahmedabad',
        service: 'Modular Kitchen'
      }),
      webRes
    );
    expect(webRes.statusCode).toBe(201);
    const leadId = webRes.body.leadId;
    expect(leadId).toBeTruthy();

    // 2. Duplicate website submission within 5 min is deduplicated without leaking PII
    const dupRes = mockRes();
    await leadsHandler(
      mockReq('POST', {
        name: 'Vikram Patel',
        phone: '9825098250',
        service: 'Modular Kitchen'
      }),
      dupRes
    );
    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect(dupRes.body.lead).toBeUndefined();

    // 3. Staff moves lead to WON with quote_amount
    const patchRes = mockRes();
    await leadsHandler(
      mockReq('PATCH', { id: leadId, stage: 'WON', quote_amount: 200000 }, staffToken),
      patchRes
    );
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.body.lead.stage).toBe('WON');

    // 4. Staff cannot delete lead (403), only admin can
    const staffDelRes = mockRes();
    await leadsHandler(mockReq('DELETE', {}, staffToken, { id: leadId }), staffDelRes);
    expect(staffDelRes.statusCode).toBe(403);

    // 5. Create Invoice & record partial + final payment
    const invRes = mockRes();
    await invoicesHandler(
      mockReq(
        'POST',
        {
          invoice_number: 'JFS-2026-0001',
          lead_id: leadId,
          customer_name: 'Vikram Patel',
          customer_phone: '9825098250',
          billing_address: 'Bopal, Ahmedabad',
          invoice_date: '2026-12-23',
          due_date: '2026-12-30',
          items: [{ description: 'Modular Kitchen', quantity: 1, unit_price: 200000 }],
          gst_treatment: 'intra_state_cgst_sgst',
          tax_rate: 18
        },
        staffToken
      ),
      invRes
    );
    expect(invRes.statusCode).toBe(201);
    const invId = invRes.body.invoice.id;
    expect(invRes.body.invoice.total_amount).toBe(236000);

    // Duplicate invoice number blocked
    const dupInvRes = mockRes();
    await invoicesHandler(
      mockReq(
        'POST',
        {
          invoice_number: 'JFS-2026-0001',
          customer_name: 'Vikram Patel',
          billing_address: 'Bopal',
          items: [{ description: 'Test', quantity: 1, unit_price: 1000 }]
        },
        staffToken
      ),
      dupInvRes
    );
    expect(dupInvRes.statusCode).toBe(409);

    // Partial payment
    const pay1Res = mockRes();
    await invoicesHandler(
      mockReq('PATCH', { id: invId, action: 'record_payment', amount: 100000, method: 'UPI', reference: 'UTR1' }, staffToken),
      pay1Res
    );
    expect(pay1Res.statusCode).toBe(200);
    expect(pay1Res.body.invoice.status).toBe('partial');
    expect(pay1Res.body.invoice.outstanding_balance).toBe(136000);

    // 6. Register Partner, assign referral, calculate profit commission, approve & pay
    const prtRes = mockRes();
    await partnersHandler(
      mockReq(
        'POST',
        {
          name: 'Suresh Builder',
          phone: '9898098980',
          partner_type: 'Builder',
          commission_type: 'percent_profit',
          commission_value: 5
        },
        staffToken
      ),
      prtRes
    );
    expect(prtRes.statusCode).toBe(201);
    const partnerId = prtRes.body.partner.id;

    const assignRes = mockRes();
    await partnersHandler(
      mockReq('PATCH', { action: 'assign_referral', partner_id: partnerId, lead_id: leadId }, staffToken),
      assignRes
    );
    expect(assignRes.statusCode).toBe(200);

    const commRes = mockRes();
    await commissionsHandler(
      mockReq(
        'POST',
        {
          partner_id: partnerId,
          lead_id: leadId,
          invoice_id: invId,
          commission_type: 'percent_profit',
          commission_value: 5,
          sale_value: 200000,
          eligible_cost_breakdown: [{ category: 'Materials & Labour', amount: 160000 }]
        },
        staffToken
      ),
      commRes
    );
    expect(commRes.statusCode).toBe(201);
    expect(commRes.body.commission.final_amount).toBe(2000);
    const commId = commRes.body.commission.id;

    // Approve & Pay (Admin only) -> Double pay blocked
    const appRes = mockRes();
    await commissionsHandler(mockReq('PATCH', { id: commId, action: 'approve' }, adminToken), appRes);
    expect(appRes.statusCode).toBe(200);
    expect(appRes.body.commission.status).toBe('approved');

    const payCommRes = mockRes();
    await commissionsHandler(
      mockReq('PATCH', { id: commId, action: 'pay', payment_reference: 'NEFT-999' }, adminToken),
      payCommRes
    );
    expect(payCommRes.statusCode).toBe(200);
    expect(payCommRes.body.commission.status).toBe('paid');

    const doublePayRes = mockRes();
    await commissionsHandler(
      mockReq('PATCH', { id: commId, action: 'pay', payment_reference: 'NEFT-999' }, adminToken),
      doublePayRes
    );
    expect(doublePayRes.statusCode).toBe(409);
  });
});
