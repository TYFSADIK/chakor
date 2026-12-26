'use client';

// Root-level error boundary: replaces the whole document, so it must render its
// own <html>/<body>. Last-resort fallback when the layout itself throws.
// No CSS vars here (the stylesheet may not have loaded), so the dark palette is inlined.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#080a0b', color: '#f1f1ec', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ maxWidth: 380, textAlign: 'center', padding: 24 }}>
          <p style={{ fontSize: 11, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#e5877c', margin: '14px 0 6px' }}>Runtime error</p>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ fontSize: 13.5, color: '#92999c', lineHeight: 1.6, marginBottom: 20 }}>
            The app hit an unexpected error. Your data is safe. Try again.
          </p>
          <button onClick={reset} style={{ padding: '9px 22px', fontSize: 13, borderRadius: 999, border: '1px solid #f1f1ec', background: '#f1f1ec', color: '#080a0b', fontWeight: 600, cursor: 'pointer' }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
