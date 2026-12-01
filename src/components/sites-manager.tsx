"use client";

import {
  ArrowRight,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ActiveBadge, VerificationBadge } from "@/components/status-badge";

export interface ClientSiteSummary {
  id: string;
  url: string;
  hostname: string;
  label: string | null;
  isActive: boolean;
  verificationStatus: "UNVERIFIED" | "PENDING" | "VERIFIED" | "EXPIRED";
  verificationMethod: "DNS_TXT" | "HTTP_WELL_KNOWN" | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function formatUtcDate(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function SitesManager({
  initialSites,
}: {
  initialSites: ClientSiteSummary[];
}) {
  const [sites, setSites] = useState<ClientSiteSummary[]>(initialSites);
  const [query, setQuery] = useState("");
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingSite, setEditingSite] = useState<ClientSiteSummary | null>(null);
  const [deletingSite, setDeletingSite] = useState<ClientSiteSummary | null>(null);

  const [urlInput, setUrlInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [pageBanner, setPageBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModalMode(null);
        setDeletingSite(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filteredSites = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) =>
        s.hostname.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q) ||
        (s.label?.toLowerCase().includes(q) ?? false)
    );
  }, [sites, query]);

  const counts = useMemo(() => {
    const verified = sites.filter((s) => s.verificationStatus === "VERIFIED").length;
    const active = sites.filter((s) => s.isActive).length;
    return {
      total: sites.length,
      verified,
      unverified: sites.length - verified,
      active,
    };
  }, [sites]);

  function openCreateModal() {
    setModalMode("create");
    setEditingSite(null);
    setUrlInput("https://");
    setLabelInput("");
    setIsActiveInput(true);
    setFormError(null);
  }

  function openEditModal(site: ClientSiteSummary) {
    setModalMode("edit");
    setEditingSite(site);
    setUrlInput(site.url);
    setLabelInput(site.label ?? "");
    setIsActiveInput(site.isActive);
    setFormError(null);
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      if (modalMode === "create") {
        const res = await fetch("/api/sites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: urlInput,
            label: labelInput || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setFormError(data?.error?.message ?? "Failed to add website.");
          return;
        }
        setSites((prev) => [data.site, ...prev]);
        setModalMode(null);
        setPageBanner({
          type: "success",
          text: `Added ${data.site.hostname}. Verify ownership to confirm domain control.`,
        });
      } else if (modalMode === "edit" && editingSite) {
        const res = await fetch(`/api/sites/${editingSite.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: urlInput,
            label: labelInput.trim() === "" ? null : labelInput.trim(),
            isActive: isActiveInput,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setFormError(data?.error?.message ?? "Failed to update website.");
          return;
        }
        setSites((prev) =>
          prev.map((item) => (item.id === editingSite.id ? data.site : item))
        );
        setModalMode(null);
        setPageBanner({
          type: "success",
          text: `Updated ${data.site.hostname}.`,
        });
      }
    } catch {
      setFormError("Network error while saving website.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deletingSite) return;
    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(`/api/sites/${deletingSite.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setPageBanner({
          type: "error",
          text: data?.error?.message ?? "Failed to delete website.",
        });
        setDeletingSite(null);
        return;
      }
      setSites((prev) => prev.filter((item) => item.id !== deletingSite.id));
      setPageBanner({
        type: "success",
        text: `Deleted ${deletingSite.hostname}.`,
      });
      setDeletingSite(null);
    } catch {
      setPageBanner({
        type: "error",
        text: "Network error while deleting website.",
      });
      setDeletingSite(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Monitored Websites
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Register public HTTP/HTTPS domains and verify ownership before running security checks.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[var(--action-primary-bg)] px-3 text-[13px] font-medium text-[var(--action-primary-text)] transition-colors duration-150 hover:bg-[var(--action-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Website</span>
        </button>
      </div>

      {/* Real-Data Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Total Websites
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {counts.total}
            <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
              / 10
            </span>
          </p>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Verified
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--status-ok-fg)]">
            {counts.verified}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Pending / Unverified
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {counts.unverified}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Active
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
            {counts.active}
          </p>
        </div>
      </div>

      {/* Status Banner */}
      {pageBanner ? (
        <div
          role={pageBanner.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between rounded-md border px-3 py-2 text-[13px] ${
            pageBanner.type === "error"
              ? "border-[var(--status-crit-border)] bg-[var(--status-crit-bg)] text-[var(--status-crit-fg)]"
              : "border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-fg)]"
          }`}
        >
          <span>{pageBanner.text}</span>
          <button
            type="button"
            onClick={() => setPageBanner(null)}
            className="ml-3 rounded p-0.5 hover:opacity-80"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Filter Bar */}
      {sites.length > 0 ? (
        <div className="relative max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by domain or label..."
            aria-label="Filter websites"
            className="h-8 w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-1)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
          />
        </div>
      ) : null}

      {/* Empty State or Table */}
      {sites.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-surface-1)] px-6 py-12 text-center">
          <Globe className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            No monitored websites yet
          </h2>
          <p className="mt-1 max-w-[46ch] text-[13px] text-[var(--text-secondary)]">
            Add a public HTTP or HTTPS domain to verify ownership and prepare it for security and uptime monitoring.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--action-primary-bg)] px-4 text-[13px] font-medium text-[var(--action-primary-text)] transition-colors hover:bg-[var(--action-primary-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Website</span>
          </button>
        </div>
      ) : filteredSites.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-4 py-8 text-center text-[13px] text-[var(--text-secondary)]">
          No websites match &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
                <th
                  scope="col"
                  className="px-4 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Website
                </th>
                <th
                  scope="col"
                  className="px-4 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Ownership
                </th>
                <th
                  scope="col"
                  className="px-4 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Status
                </th>
                <th
                  scope="col"
                  className="hidden px-4 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] md:table-cell"
                >
                  Added
                </th>
                <th
                  scope="col"
                  className="px-4 text-right font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredSites.map((site) => (
                <tr
                  key={site.id}
                  className="h-11 border-b border-[var(--border-subtle)] transition-colors duration-150 last:border-b-0 hover:bg-[var(--bg-surface-3)]"
                >
                  <td className="max-w-[260px] px-4 py-2">
                    <Link
                      href={`/sites/${site.id}`}
                      className="block truncate font-mono text-[13px] font-medium text-[var(--text-primary)] hover:underline"
                      title={site.url}
                    >
                      {site.label ? site.label : site.hostname}
                    </Link>
                    <p
                      className="truncate font-mono text-[11px] text-[var(--text-muted)]"
                      title={site.url}
                    >
                      {site.url}
                    </p>
                  </td>
                  <td className="px-4 py-2">
                    <VerificationBadge status={site.verificationStatus} />
                  </td>
                  <td className="px-4 py-2">
                    <ActiveBadge isActive={site.isActive} />
                  </td>
                  <td className="hidden px-4 py-2 font-mono text-xs tabular-nums text-[var(--text-muted)] md:table-cell">
                    {formatUtcDate(site.createdAt)}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        href={`/sites/${site.id}`}
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-3)]"
                      >
                        <span>Manage</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => openEditModal(site)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                        aria-label={`Edit ${site.hostname}`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingSite(site)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--status-crit-bg)] hover:text-[var(--status-crit-fg)]"
                        aria-label={`Delete ${site.hostname}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalMode ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="site-modal-title"
        >
          <div className="w-full max-w-[440px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-overlay)] p-5">
            <div className="flex items-center justify-between">
              <h2
                id="site-modal-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                {modalMode === "create" ? "Add Website" : "Edit Website"}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="site-url"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
                >
                  Website URL
                </label>
                <input
                  id="site-url"
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com"
                  className="h-[34px] w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-1)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
                />
                <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                  Public HTTP/HTTPS domains only. Private IPs, localhost, and non-standard ports are blocked.
                </p>
              </div>

              <div>
                <label
                  htmlFor="site-label"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
                >
                  Display Label <span className="text-[var(--text-muted)]">(Optional)</span>
                </label>
                <input
                  id="site-label"
                  type="text"
                  maxLength={80}
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder="Production API"
                  className="h-[34px] w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-1)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
                />
              </div>

              {modalMode === "edit" ? (
                <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2.5">
                  <div>
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">
                      Monitoring Active
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Changing the URL resets domain ownership verification.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isActiveInput}
                    aria-label="Toggle monitoring active"
                    onClick={() => setIsActiveInput((v) => !v)}
                    className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${
                      isActiveInput ? "bg-[var(--accent-signal)]" : "bg-[var(--bg-surface-3)]"
                    }`}
                  >
                    <span
                      className={`block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        isActiveInput ? "translate-x-4" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>
              ) : null}

              {formError ? (
                <div
                  role="alert"
                  className="rounded-md border border-[var(--status-crit-border)] bg-[var(--status-crit-bg)] px-3 py-2 text-xs text-[var(--status-crit-fg)]"
                >
                  {formError}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  disabled={submitting}
                  className="inline-flex h-8 items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  aria-busy={submitting}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--action-primary-bg)] px-3 text-[13px] font-medium text-[var(--action-primary-text)] hover:bg-[var(--action-primary-hover)] disabled:opacity-45"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>{modalMode === "create" ? "Add Website" : "Save Changes"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Confirmation Modal */}
      {deletingSite ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="w-full max-w-[420px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-overlay)] p-5">
            <h2
              id="delete-modal-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Delete {deletingSite.hostname}?
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              This permanently removes the website and all associated records from your workspace. This action cannot be undone.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSite(null)}
                disabled={submitting}
                className="inline-flex h-8 items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={submitting}
                aria-busy={submitting}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--status-crit-border)] bg-[var(--status-crit-bg)] px-3 text-[13px] font-medium text-[var(--status-crit-fg)] hover:bg-red-500/20 disabled:opacity-45"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>Delete Website</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
