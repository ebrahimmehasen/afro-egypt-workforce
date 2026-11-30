"use client";

import { useEffect } from "react";

// What a page shows when something on the server throws while it loads (a database hiccup, a bug), instead of the bare
// "Application error" screen. Retrying re-runs the page; the digest is what to quote to find the line in the server log.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main dir="rtl" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center" data-testid="error-page">
      <h1 className="text-2xl font-bold">حصلت مشكلة أثناء تحميل الصفحة</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        جرّب مرة تانية. لو المشكلة فضلت، ابعت الكود ده للدعم الفني: <span dir="ltr" className="font-mono">{error.digest ?? "—"}</span>
      </p>
      <p dir="ltr" className="max-w-md text-xs text-muted-foreground">Something went wrong while loading this page. Try again, and quote the code above if it keeps happening.</p>
      <div className="flex gap-3">
        <button type="button" onClick={() => reset()} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          إعادة المحاولة / Try again
        </button>
        <a href="/dashboard" className="rounded-md border px-4 py-2 text-sm font-medium">
          الرئيسية / Home
        </a>
      </div>
    </main>
  );
}
