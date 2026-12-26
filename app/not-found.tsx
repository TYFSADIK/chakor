import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', fontFamily: 'var(--font-sans)', padding: 24 }}>
      <div style={{ maxWidth: 380, textAlign: 'center' }}>
        <p className="kicker" style={{ marginBottom: 14 }}>Status 404 · No route</p>
        <p className="masthead-name" style={{ fontSize: 72, margin: '0 0 14px' }}>404</p>
        <h1 className="headline" style={{ fontSize: 20, marginBottom: 8 }}>Page not found</h1>
        <p style={{ fontSize: 13.5, color: 'var(--fg-3)', lineHeight: 1.6, marginBottom: 20 }}>
          That link does not lead anywhere. It may have been moved, deleted, or never existed.
        </p>
        <Link href="/" className="btn btn-green" style={{ padding: '9px 22px', fontSize: 13, textDecoration: 'none' }}>
          Back to chat
        </Link>
              </div>
    </div>
  );
}
