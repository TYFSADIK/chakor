'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { APP } from '@/lib/config';
import AuthShell, { AuthCard } from './AuthShell';

// Logo mark: a raised fist. Self hosting is a small act of resistance, so the
// mark says so. Built from simple shapes so it stays crisp from favicon to hero.
export function ChakorMark({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" style={{ fill: 'var(--g)' }} className={className} aria-hidden="true">
      <rect x="14" y="33" width="20" height="11" rx="4.5" />
      <rect x="10.5" y="17" width="27" height="18" rx="6" />
      <rect x="11" y="10" width="5.6" height="12" rx="2.8" />
      <rect x="17.8" y="8.5" width="5.6" height="13.5" rx="2.8" />
      <rect x="24.6" y="8.5" width="5.6" height="13.5" rx="2.8" />
      <rect x="31.4" y="10" width="5.6" height="12" rx="2.8" />
      <rect x="8" y="22" width="15" height="7.5" rx="3.75" transform="rotate(-18 15 26)" />
    </svg>
  );
}

// Wordmark: mark plus name. Used in settings and anywhere the brand shows.
export function ChakorWordmark({ size = 28 }: { size?: number }) {
  const s = size / 28;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(8 * s) }}>
      <ChakorMark size={size} className="chakor-mark" />
      <span className="masthead-name" style={{
        fontSize: Math.round(22 * s),
        userSelect: 'none',
      }}>{APP.name}</span>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────
export default function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoading(true); setError('');
    try {
      const res = await signIn('credentials', { username: username.trim(), password, redirect: false });
      if (res?.error) setError('Invalid credentials. Please try again.');
      else { router.push('/'); router.refresh(); }
    } catch {
      setError('Network error, please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell mode="login">
      <AuthCard title="Sign in" sub="Access your private AI workspace on this server.">
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 14 }}>
            <label htmlFor="login-username" className="kicker" style={{ display: 'block', marginBottom: 7 }}>Username</label>
            <input
              id="login-username"
              type="text" value={username}
              onChange={e => setUsername(e.target.value)}
              className="inp" placeholder="your_username"
              autoComplete="username" autoFocus required minLength={3} spellCheck={false}
            />
          </div>

          <div style={{ marginBottom: 20 }}>
            <label htmlFor="login-password" className="kicker" style={{ display: 'block', marginBottom: 7 }}>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="login-password"
                type={showPw ? 'text' : 'password'} value={password}
                onChange={e => setPassword(e.target.value)}
                className="inp" placeholder="••••••••"
                autoComplete="current-password" required
                style={{ paddingRight: 60 }}
              />
              <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                className="byline"
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}>
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {error && (
            <div role="alert" style={{ border: '1px solid var(--err)', borderRadius: 'var(--r)', padding: '10px 12px', marginBottom: 16, fontSize: 13, color: 'var(--err)' }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={loading || !username.trim() || !password}
            className="btn btn-green" style={{ width: '100%' }}>
            {loading ? <><Spinner /> Signing in…</> : 'Sign in'}
          </button>
        </form>

        <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid var(--bd)', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {['bcrypt password hashing, signed JWT sessions', 'Self hosted, zero telemetry', 'Local inference stays on this server'].map(t => (
            <div key={t} style={{ display: 'grid', gridTemplateColumns: '14px 1fr', fontSize: 12, color: 'var(--fg-3)' }}>
              <span style={{ color: 'var(--g)' }}>·</span>{t}
            </div>
          ))}
        </div>

        <div style={{ borderTop: '1px solid var(--bd)', marginTop: 18, paddingTop: 16, fontSize: 13, color: 'var(--fg-3)' }}>
          No account? <Link href="/register" style={{ color: 'var(--fg)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: 3, textDecorationColor: 'var(--bd-3)' }}>Create one</Link>
        </div>
      </AuthCard>
    </AuthShell>
  );
}

function Spinner() {
  return <div style={{ width: 14, height: 14, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin .7s linear infinite' }} />;
}
