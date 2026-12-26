'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AuthShell, { AuthCard } from './AuthShell';

function Spinner() {
  return <div style={{ width: 14, height: 14, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin .7s linear infinite', flexShrink: 0 }} />;
}


export default function RegisterForm({ inviteRequired = false }: { inviteRequired?: boolean }) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [email, setEmail] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  const pwStrength = password.length === 0 ? null
    : password.length < 8  ? { label: 'Weak',   color: 'var(--err)',  pct: 25 }
    : password.length < 12 ? { label: 'Fair',   color: 'var(--warn)', pct: 58 }
    :                        { label: 'Strong', color: 'var(--ok)',   pct: 100 };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    setLoading(true); setError('');
    try {
      const r = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: username.trim(), password, email: email || undefined, invite: invite || undefined }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) { setError(d?.error || 'Registration failed. Please try again.'); return; }
      const sr = await signIn('credentials', { username: username.trim(), password, redirect: false });
      if (sr?.error) setError('Account created. Please sign in.');
      else { router.push('/'); router.refresh(); }
    } catch {
      setError('Network error, please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell mode="register">
      <AuthCard title="Create account" sub="Set up your private AI workspace on this server.">
              <form onSubmit={handleSubmit}>
                {/* Username */}
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-username" className="kicker" style={{ display: 'block', marginBottom: 6 }}>Username</label>
                  <input id="reg-username" type="text" value={username}
                    onChange={e => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                    className="inp" placeholder="your_username"
                    autoComplete="username" autoFocus required minLength={3} maxLength={32} spellCheck={false}
                    style={{ borderColor: username.length >= 3 ? 'var(--g-bd)' : undefined }}
                  />
                  {username.length > 0 && username.length < 3 && (
                    <p style={{ fontSize: 12, marginTop: 5, color: 'var(--fg-4)' }}>
                      {3 - username.length} more character{3 - username.length > 1 ? 's' : ''} needed
                    </p>
                  )}
                  {username.length === 0 && (
                    <p style={{ fontSize: 12, marginTop: 5, color: 'var(--fg-4)' }}>3 to 32 chars: a-z 0-9 _ -</p>
                  )}
                </div>

                {/* Email */}
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-email" className="kicker" style={{ display: 'block', marginBottom: 6 }}>
                    Email <span style={{ color: 'var(--fg-4)', textTransform: 'none', letterSpacing: 0 }}>(optional)</span>
                  </label>
                  <input id="reg-email" type="email" value={email} onChange={e => setEmail(e.target.value)} className="inp" placeholder="you@example.com" autoComplete="email" />
                </div>

                {/* Invite code (only when the server requires one) */}
                {inviteRequired && (
                  <div style={{ marginBottom: 14 }}>
                    <label htmlFor="reg-invite" className="kicker" style={{ display: 'block', marginBottom: 6 }}>Invite code</label>
                    <input id="reg-invite" type="text" value={invite} onChange={e => setInvite(e.target.value)} className="inp" placeholder="ask your admin" autoComplete="off" required={inviteRequired} />
                  </div>
                )}

                {/* Password */}
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="reg-password" className="kicker" style={{ display: 'block', marginBottom: 6 }}>Password</label>
                  <div style={{ position: 'relative' }}>
                    <input id="reg-password" type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                      className="inp" placeholder="at least 8 characters"
                      autoComplete="new-password" required minLength={8} style={{ paddingRight: 60 }}
                    />
                    <button type="button" onClick={() => setShowPw(v => !v)}
                      style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 10.5, color: 'var(--fg-4)', background: 'none', border: 'none', cursor: 'pointer', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: 'var(--font-mono)' }}>
                      {showPw ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {pwStrength && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ height: 3, borderRadius: 0, background: 'var(--bg-3)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pwStrength.pct}%`, background: pwStrength.color, transition: 'width .3s, background .3s' }} />
                      </div>
                      <p className="byline" style={{ marginTop: 4, color: pwStrength.color }}>{pwStrength.label}</p>
                    </div>
                  )}
                </div>

                {/* Confirm */}
                <div style={{ marginBottom: 20 }}>
                  <label htmlFor="reg-confirm" className="kicker" style={{ display: 'block', marginBottom: 6 }}>Confirm Password</label>
                  <input id="reg-confirm" type={showPw ? 'text' : 'password'} value={confirm} onChange={e => setConfirm(e.target.value)}
                    className="inp" placeholder="repeat password"
                    autoComplete="new-password" required
                    style={{ borderColor: confirm.length > 0 ? confirm === password ? 'var(--ok)' : 'var(--err)' : undefined }}
                  />
                  {confirm.length > 0 && (
                    <p style={{ fontSize: 12, marginTop: 5, color: confirm === password ? 'var(--ok)' : 'var(--err)' }}>
                      {confirm === password ? 'Passwords match' : 'Passwords do not match'}
                    </p>
                  )}
                </div>

                {error && (
                  <div style={{ border: '1px solid var(--err)', borderRadius: 'var(--r)', padding: '10px 12px', marginBottom: 16, fontSize: 13, color: 'var(--err)' }}>
                    {error}
                  </div>
                )}

                <button type="submit" disabled={loading || !username.trim() || !password || !confirm || username.length < 3 || (inviteRequired && !invite)}
                  className="btn btn-green" style={{ width: '100%' }}>
                  {loading ? <><Spinner /> Creating account…</> : 'Create account'}
                </button>
              </form>

        <div style={{ borderTop: '1px solid var(--bd)', marginTop: 22, paddingTop: 16, fontSize: 13, color: 'var(--fg-3)' }}>
          Already have an account? <Link href="/login" style={{ color: 'var(--fg)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: 3, textDecorationColor: 'var(--bd-3)' }}>Sign in</Link>
        </div>
        <p style={{ marginTop: 14, fontSize: 11.5, color: 'var(--fg-4)', lineHeight: 1.6 }}>
          Your account and chats live on this server. Nothing is sold or shared.
        </p>
      </AuthCard>
    </AuthShell>
  );
}
