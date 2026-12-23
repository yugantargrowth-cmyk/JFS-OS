export type UserRole = 'admin' | 'staff';

export interface AuthUser {
  username: string;
  role: UserRole;
  displayName: string;
}

export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/me', { credentials: 'include' });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('application/json')) {
    throw new Error('Auth API unavailable');
  }
  const data = await res.json();
  return {
    configured: Boolean(data.configured),
    authenticated: Boolean(data.authenticated),
    user: data.user || null
  };
}

export async function loginWithCredentials(
  username: string,
  password: string
): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ username, password })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    return { success: false, error: data.error || `Login failed (${res.status})` };
  }
  return { success: true, user: data.user };
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include'
  }).catch(() => {});
}
