"use client";

// The last resort: used when even the root layout fails. It replaces the whole document, so it carries its own html/body
// and no styles from the app.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: "sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", textAlign: "center", margin: 0 }}>
        <main data-testid="global-error-page">
          <h1>حصلت مشكلة</h1>
          <p>
            جرّب مرة تانية. الكود للدعم الفني: <span dir="ltr">{error.digest ?? "—"}</span>
          </p>
          <p dir="ltr">Something went wrong. Try again.</p>
          <button type="button" onClick={() => reset()} style={{ padding: "8px 16px", cursor: "pointer" }}>
            إعادة المحاولة / Try again
          </button>
        </main>
      </body>
    </html>
  );
}
