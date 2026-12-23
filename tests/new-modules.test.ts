import { describe, it, expect, beforeEach, vi } from 'vitest';
import { signSessionToken } from '../api/_lib/auth';

const store: Record<string, any[]> = {
  leads: [],
  contacts: [],
  tasks: [],
  projects: [],
  campaigns: [],
  expenses: [],
  activity_log: []
};
const singletons: Record<string, any> = {};

vi.mock('../api/_lib/supabase', () => ({
  WORKSPACE_TABLE: 'jfs_workspace_records',
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    from: () => ({
      select: () => ({
        limit: async () => ({ data: [{ id: '1' }], error: null })
      })
    })
  }),
  listWorkspaceRecords: async (table: string) => [...(store[table] || [])],
  getWorkspaceRecord: async (table: string, id: string) =>
    (store[table] || []).find((r) => r.id === id) || null,
  insertWorkspaceRecord: async (table: string, data: Record<string, any>) => {
    const row = { ...data, id: data.id || `${table}_${Date.now()}` };
    if (!store[table]) store[table] = [];
    store[table].unshift(row);
    return row;
  },
  updateWorkspaceRecord: async (table: string, id: string, patch: Record<string, any>) => {
    const list = store[table] || [];
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  },
  deleteWorkspaceRecord: async (table: string, id: string) => {
    store[table] = (store[table] || []).filter((r) => r.id !== id);
    return true;
  },
  getSingleton: async (key: string, fallback: any) => singletons[key] ?? fallback,
  saveSingleton: async (key: string, val: any) => {
    singletons[key] = val;
    return val;
  }
}));

function mockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, any>,
    body: null as any,
    setHeader(k: string, v: any) {
      this.headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

function mockReq(method: string, opts: { query?: any; body?: any; token?: string } = {}) {
  return {
    method,
    query: opts.query || {},
    body: opts.body || {},
    headers: {
      origin: 'https://jfs-os.vercel.app',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {})
    },
    socket: { remoteAddress: '127.0.0.1' }
  } as any;
}

describe('JFS-OS Extended Modules (Contacts, Data, Integrations, Ops, Campaigns, Expenses, Health)', () => {
  let adminToken: string;
  let staffToken: string;

  beforeEach(() => {
    process.env.JFS_AUTH_SECRET = 'test-secret-key-at-least-32-chars-long';
    process.env.JFS_ADMIN_USERNAME = 'admin';
    process.env.JFS_ADMIN_PASSWORD = 'admin-password';
    process.env.JFS_STAFF_USERNAME = 'staff';
    process.env.JFS_STAFF_PASSWORD = 'staff-password';

    for (const k of Object.keys(store)) store[k] = [];
    for (const k of Object.keys(singletons)) delete singletons[k];

    adminToken = signSessionToken({ username: 'admin', role: 'admin', displayName: 'Owner' });
    staffToken = signSessionToken({ username: 'staff', role: 'staff', displayName: 'Sales' });
  });

  it('Contacts API separates categories and rejects invalid Indian phones', async () => {
    const { default: crmHandler } = await import('../api/crm');

    const badRes = mockRes();
    await crmHandler(
      mockReq('POST', {
        token: staffToken,
        query: { resource: 'contacts' },
        body: { category: 'builder_designer', name: 'Test Builder', phone: '12345' }
      }),
      badRes
    );
    expect(badRes.statusCode).toBe(400);

    const okRes = mockRes();
    await crmHandler(
      mockReq('POST', {
        token: staffToken,
        query: { resource: 'contacts' },
        body: { category: 'builder_designer', name: 'Arjun Patel', phone: '+91 98765 43210', company: 'Patel Infra' }
      }),
      okRes
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.contact.phone).toBe('9876543210');
    expect(okRes.body.contact.category).toBe('builder_designer');
  });

  it('Bulk Lead Import validates rows, handles duplicates, and reports failed rows', async () => {
    const { default: dataHandler } = await import('../api/data');

    const res = mockRes();
    await dataHandler(
      mockReq('POST', {
        token: staffToken,
        query: { action: 'import_leads' },
        body: {
          duplicateMode: 'skip',
          rows: [
            { customer_name: 'Ramesh Shah', phone: '9825012345', city_area: 'Satellite' },
            { customer_name: 'Ramesh Duplicate', phone: '9825012345' },
            { customer_name: 'Bad Phone', phone: '123' }
          ]
        }
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.summary.created).toBe(1);
    expect(res.body.summary.skipped).toBe(1);
    expect(res.body.summary.failedCount).toBe(1);
    expect(res.body.failed[0].rowNumber).toBe(3);
  });

  it('Integrations API masks secrets, never auto-connects on save, and tests Supabase', async () => {
    const { default: intHandler } = await import('../api/integrations');

    // Staff cannot save
    const forbidden = mockRes();
    await intHandler(
      mockReq('POST', { token: staffToken, query: { action: 'save' }, body: { id: 'groq', apiKey: 'gsk_secret123456789' } }),
      forbidden
    );
    expect(forbidden.statusCode).toBe(403);

    // Admin saves Groq key -> must NOT auto-connect, must mask key
    const saveRes = mockRes();
    await intHandler(
      mockReq('POST', {
        token: adminToken,
        query: { action: 'save' },
        body: { id: 'groq', apiKey: 'gsk_test_secret_123456', model: 'llama-3.3-70b-versatile' }
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(200);
    expect(saveRes.body.integrations.groq.status).toBe('not_configured');
    expect(saveRes.body.integrations.groq.apiKeyMasked).not.toContain('gsk_test_secret_123456');

    // Test Supabase connection
    const testSb = mockRes();
    await intHandler(
      mockReq('POST', { token: adminToken, query: { action: 'test' }, body: { id: 'supabase' } }),
      testSb
    );
    expect(testSb.statusCode).toBe(200);
    expect(testSb.body.integrations.supabase.status).toBe('connected');
  });

  it('Operations API creates tasks and production work orders with QC readiness', async () => {
    const { default: opsHandler } = await import('../api/operations');

    const projRes = mockRes();
    await opsHandler(
      mockReq('POST', {
        token: staffToken,
        query: { type: 'project' },
        body: { project_name: 'Bopal Villa Kitchen', customer_name: 'Meera Desai', service: 'Modular Kitchen' }
      }),
      projRes
    );
    expect(projRes.statusCode).toBe(201);
    const projectId = projRes.body.project.id;
    expect(projRes.body.project.dispatch_ready).toBe(false);

    // Check all QC items -> dispatch_ready becomes true
    const allChecked = projRes.body.project.checklist.map((c: any) => ({ ...c, checked: true }));
    const patchRes = mockRes();
    await opsHandler(
      mockReq('PATCH', {
        token: staffToken,
        query: { type: 'project' },
        body: { id: projectId, stage: 'Dispatch', checklist: allChecked }
      }),
      patchRes
    );
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.body.project.dispatch_ready).toBe(true);
    expect(patchRes.body.project.stage).toBe('Dispatch');
  });

  it('Campaigns, Expenses, and Health endpoints work cleanly', async () => {
    const { default: crmHandler } = await import('../api/crm');
    const { default: opsHandler } = await import('../api/operations');
    const { default: dataHandler } = await import('../api/data');

    const cmpRes = mockRes();
    await crmHandler(
      mockReq('POST', {
        token: staffToken,
        query: { resource: 'campaigns' },
        body: {
          name: 'Diwali Kitchen Offer',
          audience: 'customer_leads',
          template_body: 'Hello {{name}}',
          recipients: [{ id: '1', name: 'Amit', phone: '9876543210' }]
        }
      }),
      cmpRes
    );
    expect(cmpRes.statusCode).toBe(201);

    const expRes = mockRes();
    await opsHandler(
      mockReq('POST', {
        token: staffToken,
        query: { type: 'expense' },
        body: { title: 'Plywood Sheets', category: 'Material', amount: 15000 }
      }),
      expRes
    );
    expect(expRes.statusCode).toBe(201);

    const healthRes = mockRes();
    await dataHandler(mockReq('GET', { query: { resource: 'health' } }), healthRes);
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.body.checks.authConfigured).toBe(true);
    expect(healthRes.body.checks.databaseConnected).toBe(true);
  });
});
