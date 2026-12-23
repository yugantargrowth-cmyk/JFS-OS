import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  isAuthConfigured,
  verifyCredentials,
  signSessionToken,
  verifySessionToken,
  requireAuth
} from '../api/_lib/auth';
import { isPushConfigured, getVapidPublicKey } from '../api/_lib/push';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader(k: string, v: string) {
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

describe('Security, Auth & VAPID Configuration', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env.JFS_AUTH_SECRET = 'test-super-secret-key-for-vitest-12345';
    process.env.JFS_ADMIN_USERNAME = 'admin';
    process.env.JFS_ADMIN_PASSWORD = 'AdminPass!2026';
    process.env.JFS_STAFF_USERNAME = 'staff';
    process.env.JFS_STAFF_PASSWORD = 'StaffPass!2026';
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('does not ship hardcoded VAPID fallback keys', () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    expect(isPushConfigured()).toBe(false);
    expect(getVapidPublicKey()).toBeNull();
  });

  it('verifies admin and staff credentials and rejects invalid passwords', () => {
    expect(isAuthConfigured()).toBe(true);
    const admin = verifyCredentials('admin', 'AdminPass!2026');
    expect(admin).toEqual({
      username: 'admin',
      role: 'admin',
      displayName: 'Ashutosh Jangid (Owner)'
    });

    const staff = verifyCredentials('staff', 'StaffPass!2026');
    expect(staff?.role).toBe('staff');

    expect(verifyCredentials('admin', 'wrong-password')).toBeNull();
  });

  it('signs and verifies HMAC session tokens and rejects tampered tokens', () => {
    const token = signSessionToken({
      username: 'admin',
      role: 'admin',
      displayName: 'Owner'
    });
    const decoded = verifySessionToken(token);
    expect(decoded?.username).toBe('admin');
    expect(decoded?.role).toBe('admin');

    const tampered = token.slice(0, -4) + 'XXXX';
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('enforces 401 for unauthenticated requests and 403 for staff on admin-only routes', () => {
    const unauthReq: any = { headers: {} };
    const unauthRes = createMockRes();
    expect(requireAuth(unauthReq, unauthRes, ['admin', 'staff'])).toBeNull();
    expect(unauthRes.statusCode).toBe(401);

    const staffToken = signSessionToken({
      username: 'staff',
      role: 'staff',
      displayName: 'Staff'
    });
    const staffReq: any = { headers: { authorization: `Bearer ${staffToken}` } };
    const staffRes = createMockRes();
    expect(requireAuth(staffReq, staffRes, ['admin'])).toBeNull();
    expect(staffRes.statusCode).toBe(403);
  });
});
