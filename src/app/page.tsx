import { Shield } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { signInWithGoogle } from "@/lib/auth-actions";

export default async function HomePage() {
  const session = await auth();
  if (session?.user?.id) {
    redirect("/sites");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-6">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[var(--accent-signal)]" aria-hidden="true" />
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Aegis by VisualCode
          </p>
        </div>

        <h1 className="mt-3 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          Website Security &amp; Health Monitoring
        </h1>
        <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          Sign in with your Google account to register public websites, verify
          domain ownership, and manage your monitoring targets.
        </p>

        <form action={signInWithGoogle} className="mt-6">
          <button
            type="submit"
            className="inline-flex h-9 items-center justify-center rounded-md bg-[var(--action-primary-bg)] px-4 text-[13px] font-medium text-[var(--action-primary-text)] transition-colors duration-150 hover:bg-[var(--action-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            Continue with Google
          </button>
        </form>
      </div>
    </main>
  );
}
