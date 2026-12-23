import React, { useState } from 'react';
import { Lock, ShieldCheck, AlertCircle, LogIn } from 'lucide-react';
import { AuthUser, loginWithCredentials } from '../lib/auth';

interface LoginScreenProps {
  configured: boolean;
  onLoginSuccess: (user: AuthUser) => void;
}

export default function LoginScreen({ configured, onLoginSuccess }: LoginScreenProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoading(true);
    setError(null);

    try {
      const res = await loginWithCredentials(username.trim(), password);
      if (res.success && res.user) {
        onLoginSuccess(res.user);
      } else {
        setError(res.error || 'Invalid credentials');
      }
    } catch {
      setError('Unable to reach authentication server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px',
      background: 'var(--bg)'
    }}>
      <div className="modal-card" style={{ maxWidth: '420px', width: '100%' }}>
        <div className="modal-header" style={{ borderBottom: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className="brand-badge">JFS</div>
            <div>
              <div className="modal-title">JFS-OS Secure Sign In</div>
              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                Jangid Furniture Studio · Operations Hub
              </div>
            </div>
          </div>
          <ShieldCheck size={20} style={{ color: 'var(--accent-2)' }} />
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {!configured && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(214, 158, 46, 0.15)',
                border: '1px solid rgba(214, 158, 46, 0.4)',
                fontSize: '12.5px',
                color: '#fbd38d',
                display: 'flex',
                gap: '8px',
                alignItems: 'flex-start'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  Server authentication is not configured yet. Set <code>JFS_AUTH_SECRET</code> and <code>JFS_ADMIN_PASSWORD</code> in your environment variables.
                </div>
              </div>
            )}

            {error && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(229, 62, 62, 0.15)',
                border: '1px solid rgba(229, 62, 62, 0.4)',
                fontSize: '12.5px',
                color: '#feb2b2',
                display: 'flex',
                gap: '8px',
                alignItems: 'center'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Username</label>
              <input
                type="text"
                required
                autoComplete="username"
                className="form-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin or staff"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Password / PIN</label>
              <div style={{ position: 'relative' }}>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  className="form-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your JFS-OS password"
                />
              </div>
            </div>
          </div>

          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Lock size={12} /> Protected CRM & Financial Data
            </span>
            <button type="submit" className="btn btn-primary" disabled={loading || !configured}>
              <LogIn size={15} /> {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
