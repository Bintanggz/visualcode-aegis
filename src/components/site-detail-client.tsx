"use client";

import {
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActiveBadge, VerificationBadge } from "@/components/status-badge";

export interface ClientSiteDetail {
  id: string;
  url: string;
  hostname: string;
  label: string | null;
  isActive: boolean;
  verificationStatus: "UNVERIFIED" | "PENDING" | "VERIFIED" | "EXPIRED";
  verificationMethod: "DNS_TXT" | "HTTP_WELL_KNOWN" | null;
  hasActiveChallenge: boolean;
  verificationExpiresAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function SiteDetailClient({
  initialSite,
}: {
  initialSite: ClientSiteDetail;
}) {
  const router = useRouter();
  const [site, setSite] = useState<ClientSiteDetail>(initialSite);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [method, setMethod] = useState<"DNS_TXT" | "HTTP_WELL_KNOWN">(
    initialSite.verificationMethod ?? "DNS_TXT"
  );
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [labelInput, setLabelInput] = useState(initialSite.label ?? "");
  const [urlInput, setUrlInput] = useState(initialSite.url);

  const verificationInstruction = generatedToken
    ? (site.verificationMethod ?? method) === "DNS_TXT"
      ? `Host: _aegis-verify.${site.hostname}\nType: TXT\nValue: aegis-site-verification=${generatedToken}`
      : `URL: ${site.url}/.well-known/aegis-verification.txt\nContent:\n${generatedToken}`
    : null;

  async function handleCopy() {
    if (!verificationInstruction) return;
    await navigator.clipboard.writeText(verificationInstruction);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleGenerateChallenge() {
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/sites/${site.id}/verify/challenge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message ?? "Failed to generate verification token.",
        });
        return;
      }
      setGeneratedToken(data.challenge.token);
      setSite((prev) => ({
        ...prev,
        verificationStatus: "PENDING",
        verificationMethod: data.challenge.method,
        hasActiveChallenge: true,
        verificationExpiresAt: data.challenge.expiresAt,
        verifiedAt: null,
      }));
      setFeedback({
        type: "success",
        text: "Verification token generated. Publish it using the instructions below, then click Verify Ownership.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while generating verification token.",
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleVerify() {
    setVerifying(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/sites/${site.id}/verify`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message ?? "Verification failed.",
        });
        router.refresh();
        return;
      }
      setGeneratedToken(null);
      setSite((prev) => ({
        ...prev,
        verificationStatus: "VERIFIED",
        verifiedAt: data.verifiedAt,
        hasActiveChallenge: false,
        verificationExpiresAt: null,
      }));
      setFeedback({
        type: "success",
        text: "Domain ownership verified successfully.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error during ownership verification.",
      });
    } finally {
      setVerifying(false);
    }
  }

  async function handleUpdateSite(e: React.FormEvent) {
    e.preventDefault();
    setSavingMeta(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/sites/${site.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: urlInput,
          label: labelInput.trim() === "" ? null : labelInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message ?? "Failed to update website.",
        });
        return;
      }
      if (data.site.verificationStatus === "UNVERIFIED") {
        setGeneratedToken(null);
      }
      setSite((prev) => ({
        ...prev,
        ...data.site,
        hasActiveChallenge:
          data.site.verificationStatus === "UNVERIFIED"
            ? false
            : prev.hasActiveChallenge,
      }));
      setFeedback({
        type: "success",
        text: "Website settings saved.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while updating website.",
      });
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleToggleActive() {
    setSavingMeta(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/sites/${site.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !site.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data?.error?.message ?? "Failed to toggle monitoring state.",
        });
        return;
      }
      setSite((prev) => ({ ...prev, isActive: data.site.isActive }));
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while updating monitoring state.",
      });
    } finally {
      setSavingMeta(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/sites"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Websites</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              {site.label ? site.label : site.hostname}
            </h1>
            <VerificationBadge status={site.verificationStatus} />
            <ActiveBadge isActive={site.isActive} />
          </div>
          <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
            {site.url}
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleActive}
          disabled={savingMeta}
          className="inline-flex h-8 shrink-0 items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45"
        >
          {site.isActive ? "Pause Monitoring" : "Resume Monitoring"}
        </button>
      </div>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-md border px-3 py-2 text-[13px] ${
            feedback.type === "error"
              ? "border-[var(--status-crit-border)] bg-[var(--status-crit-bg)] text-[var(--status-crit-fg)]"
              : "border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-fg)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 8 Columns: Ownership Verification */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 lg:col-span-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Domain Ownership Verification
              </h2>
              <p className="mt-1 max-w-[68ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Verify that you control <span className="font-mono text-[var(--text-primary)]">{site.hostname}</span> using a server-checked DNS TXT record or an HTTP well-known file.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          </div>

          {site.verificationStatus === "VERIFIED" ? (
            <div className="mt-5 rounded-md border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-4">
              <p className="text-[13px] font-medium text-[var(--status-ok-fg)]">
                Ownership Verified
              </p>
              <p className="mt-1 font-mono text-xs text-[var(--text-secondary)]">
                Method: {site.verificationMethod ?? "Verified"} · Verified at{" "}
                {site.verifiedAt
                  ? new Date(site.verifiedAt).toISOString()
                  : "Confirmed"}
              </p>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="verification-method"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
                >
                  Verification Method
                </label>
                <select
                  id="verification-method"
                  value={method}
                  onChange={(e) =>
                    setMethod(e.target.value as "DNS_TXT" | "HTTP_WELL_KNOWN")
                  }
                  className="h-[34px] w-full max-w-sm rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                >
                  <option value="DNS_TXT">DNS TXT Record (Recommended)</option>
                  <option value="HTTP_WELL_KNOWN">HTTP Well-Known File</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateChallenge}
                  disabled={generating}
                  aria-busy={generating}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] disabled:opacity-45"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {site.hasActiveChallenge
                      ? "Rotate Verification Token"
                      : "Generate Verification Token"}
                  </span>
                </button>

                {site.hasActiveChallenge ? (
                  <button
                    type="button"
                    onClick={handleVerify}
                    disabled={verifying}
                    aria-busy={verifying}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--action-primary-bg)] px-3 text-[13px] font-medium text-[var(--action-primary-text)] hover:bg-[var(--action-primary-hover)] disabled:opacity-45"
                  >
                    {verifying ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>Verify Ownership</span>
                  </button>
                ) : null}
              </div>

              {verificationInstruction ? (
                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {site.verificationMethod === "DNS_TXT"
                        ? "DNS TXT Configuration"
                        : "Well-Known File Configuration"}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex h-6 items-center gap-1 rounded px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-primary)]"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--status-ok-fg)]" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                    {verificationInstruction}
                  </pre>
                  {site.verificationExpiresAt ? (
                    <p className="mt-2 font-mono text-[11px] text-[var(--text-muted)]">
                      Expires: {new Date(site.verificationExpiresAt).toISOString()}
                    </p>
                  ) : null}
                </div>
              ) : site.hasActiveChallenge ? (
                <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  An active verification challenge is pending (only the SHA-256 hash is stored). Click <span className="font-medium text-[var(--text-primary)]">Verify Ownership</span> if you already published the token, or rotate to generate a new token.
                </p>
              ) : null}
            </div>
          )}
        </section>

        {/* Right 4 Columns: Website Settings */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 lg:col-span-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Website Settings
          </h2>
          <form onSubmit={handleUpdateSite} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="detail-label"
                className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Display Label
              </label>
              <input
                id="detail-label"
                type="text"
                maxLength={80}
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Production Website"
                className="h-[34px] w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="detail-url"
                className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Target URL
              </label>
              <input
                id="detail-url"
                type="url"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="h-[34px] w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-2)] px-3 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
              />
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Updating the URL resets domain verification status.
              </p>
            </div>

            <button
              type="submit"
              disabled={savingMeta}
              aria-busy={savingMeta}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-[var(--action-primary-bg)] px-3 text-[13px] font-medium text-[var(--action-primary-text)] hover:bg-[var(--action-primary-hover)] disabled:opacity-45"
            >
              {savingMeta ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>Save Changes</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
