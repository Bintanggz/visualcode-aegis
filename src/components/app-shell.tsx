"use client";

import { Globe, LogOut, Menu, Shield, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { signOutUser } from "@/lib/auth-actions";

interface AppShellProps {
  user: {
    name: string | null;
    email: string | null;
  };
  breadcrumbs: Array<{ label: string; href?: string }>;
  topAction?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  user,
  breadcrumbs,
  topAction,
  children,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[var(--bg-surface-1)]">
      <div>
        <div className="flex h-12 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <Link
            href="/sites"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-[var(--text-primary)]"
          >
            <Shield className="h-4 w-4 text-[var(--accent-signal)]" aria-hidden="true" />
            <span>Aegis</span>
            <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
              by VisualCode
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="p-3">
          <p className="mb-2 px-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Workspace
          </p>
          <Link
            href="/sites"
            onClick={() => setMobileNavOpen(false)}
            className="relative flex h-8 items-center gap-2.5 rounded-md bg-[var(--bg-surface-3)] px-2.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-150"
          >
            <span
              className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--accent-signal)]"
              aria-hidden="true"
            />
            <Globe className="h-3.5 w-3.5 text-[var(--text-primary)]" aria-hidden="true" />
            <span>Websites</span>
          </Link>
        </nav>
      </div>

      <div className="border-t border-[var(--border-subtle)] p-3">
        <div className="mb-2 px-2">
          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
            {user.name ?? "Authenticated User"}
          </p>
          {user.email ? (
            <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
              {user.email}
            </p>
          ) : null}
        </div>
        <form action={signOutUser}>
          <button
            type="submit"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] lg:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--action-primary-bg)] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-[var(--action-primary-text)]"
      >
        Skip to content
      </a>

      {/* Desktop Left Rail */}
      <aside className="hidden w-60 shrink-0 border-r border-[var(--border-subtle)] lg:block">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-60 border-r border-[var(--border-subtle)]">
            {navContent}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-1)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
              {breadcrumbs.map((crumb, index) => (
                <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
                  {index > 0 ? (
                    <span className="text-[var(--text-muted)]" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  {crumb.href ? (
                    <Link
                      href={crumb.href}
                      className="truncate text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {crumb.label}
                    </span>
                  )}
                </span>
              ))}
            </nav>
          </div>
          {topAction ? <div className="shrink-0">{topAction}</div> : null}
        </header>

        <main id="main-content" className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 lg:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
