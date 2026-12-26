'use client';

import Link from 'next/link';
import { APP } from '@/lib/config';
import { ChakorMark } from './LoginForm';

// The path a prompt takes on a self-hosted install. Every line here is a
// fact about how Chakor works, not a marketing number.
const TRACE = [
  { n: '01', k: 'Prompt', v: 'Sent from your browser to this server' },
  { n: '02', k: 'Model', v: 'llama.cpp, Ollama or LM Studio on this box' },
  { n: '03', k: 'Tools', v: 'Search and fetch run only when you turn them on' },
  { n: '04', k: 'Storage', v: 'A SQLite file on this server’s disk' },
];

const FACTS = [
  { v: 'Local', k: 'Default inference' },
  { v: 'SQLite', k: 'Your chat history' },
  { v: 'MIT', k: 'Source license' },
];

function TracePanel() {
  return (
    <div className="frame" style={{ padding: 0, background: 'color-mix(in srgb, var(--bg-1) 88%, transparent)' }}>
      <div className="byline" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--bd)' }}>
        <span>Request path</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><span className="status-dot" /> This server</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, background: 'var(--bd)', borderBottom: '1px solid var(--bd)' }}>
        {TRACE.map(t => (
          <div key={t.n} style={{ background: 'var(--bg-1)', padding: '14px 16px', minHeight: 86 }}>
            <p className="byline" style={{ marginBottom: 8 }}>{t.n} · {t.k}</p>
            <p style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--fg)', lineHeight: 1.4 }}>{t.v}</p>
          </div>
        ))}
      </div>
      <div style={{ margin: 16, border: '1px solid var(--bd-2)', background: 'var(--bg-2)', padding: '12px 14px' }}>
        <div className="byline" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
          <span>Cloud boundary</span><span style={{ color: 'var(--g-text)' }}>Opt in</span>
        </div>
        <p style={{ fontSize: 13, color: 'var(--fg-2)', lineHeight: 1.5 }}>
          Nothing leaves this server unless you choose a cloud model with your own API key.
        </p>
      </div>
      <div style={{ display: 'flex', padding: '4px 16px 16px' }}>
        {FACTS.map(f => (
          <div key={f.k} className="stat-block">
            <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--fg)' }}>{f.v}</div>
            <div className="byline" style={{ marginTop: 4, fontSize: 9.5 }}>{f.k}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AuthShell({ mode, children }: { mode: 'login' | 'register'; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', position: 'relative', overflow: 'hidden' }}>
      <div className="mkt-bg" />
      <div className="mkt-grid" />

      <header style={{ position: 'relative', zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px clamp(18px, 4vw, 40px)', borderBottom: '1px solid var(--bd)' }}>
        <Link href="/login" style={{ display: 'inline-flex', alignItems: 'center', gap: 9, textDecoration: 'none' }}>
          <ChakorMark size={20} />
          <span className="masthead-name" style={{ fontSize: 15, letterSpacing: '0.02em', textTransform: 'uppercase' }}>{APP.name}</span>
        </Link>
        <nav style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
          <a href="https://github.com/TYFSADIK/chakor" target="_blank" rel="noreferrer" className="byline mkt-left" style={{ textDecoration: 'none' }}>Source</a>
          {mode === 'login'
            ? <Link href="/register" className="btn btn-outline" style={{ padding: '7px 16px', fontSize: 13 }}>Create account</Link>
            : <Link href="/login" className="btn btn-outline" style={{ padding: '7px 16px', fontSize: 13 }}>Sign in</Link>}
        </nav>
      </header>

      <main style={{ position: 'relative', zIndex: 10, maxWidth: 1180, margin: '0 auto', padding: 'clamp(32px, 7vh, 88px) clamp(18px, 4vw, 40px) 48px', display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 400px)', gap: 'clamp(32px, 6vw, 88px)', alignItems: 'start' }} className="auth-grid">
        <section className="mkt-left anim-fade-up">
          <p className="kicker kicker-rule" style={{ marginBottom: 22 }}>Self hosted AI workspace</p>
          <h1 className="headline" style={{ fontSize: 'clamp(44px, 6.4vw, 84px)', marginBottom: 22 }}>
            {mode === 'login' ? <>AI with a<br />visible boundary.</> : <>Quit the cloud.<br />Run your own.</>}
          </h1>
          <p style={{ fontSize: 16, color: 'var(--fg-3)', lineHeight: 1.6, maxWidth: 470, marginBottom: 40 }}>
            {APP.name} runs open models on hardware you control. Chats, files and memory stay on this server.
            Cloud models are there if you bring your own key.
          </p>
          <TracePanel />
        </section>

        <section className="anim-fade-up" style={{ animationDelay: '.08s', width: '100%' }}>
          {children}
        </section>
      </main>

      <footer className="byline" style={{ position: 'relative', zIndex: 10, maxWidth: 1180, margin: '0 auto', padding: '20px clamp(18px, 4vw, 40px) 32px', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 9.5 }}>
        <span>{APP.name} · open source · MIT</span>
        <span>No telemetry · no tracking</span>
      </footer>

      <style>{`
        @media (max-width: 900px) {
          .auth-grid { grid-template-columns: 1fr !important; max-width: 460px !important; }
        }
      `}</style>
    </div>
  );
}

// Card wrapper shared by both forms.
export function AuthCard({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--bg-1)', border: '1px solid var(--bd-2)', borderRadius: 'var(--r-md)', boxShadow: 'var(--sh-lg)' }}>
      <div className="byline" style={{ padding: '12px 24px', borderBottom: '1px solid var(--bd)', display: 'flex', justifyContent: 'space-between' }}>
        <span>Access</span><span>Signed session</span>
      </div>
      <div style={{ padding: '26px 24px 24px' }}>
        <h2 className="headline" style={{ fontSize: 28, marginBottom: 6 }}>{title}</h2>
        <p style={{ fontSize: 13.5, color: 'var(--fg-3)', marginBottom: 24 }}>{sub}</p>
        {children}
      </div>
    </div>
  );
}
