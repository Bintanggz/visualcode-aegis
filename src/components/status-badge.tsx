import { AlertTriangle, CheckCircle2, Circle, Clock, PauseCircle } from "lucide-react";

type VerificationStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "EXPIRED";

const VERIFICATION_STYLES: Record<
  VerificationStatus,
  { label: string; className: string; Icon: typeof CheckCircle2 }
> = {
  VERIFIED: {
    label: "Verified",
    className:
      "border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-fg)]",
    Icon: CheckCircle2,
  },
  PENDING: {
    label: "Pending",
    className:
      "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-fg)]",
    Icon: Clock,
  },
  EXPIRED: {
    label: "Expired",
    className:
      "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]",
    Icon: AlertTriangle,
  },
  UNVERIFIED: {
    label: "Unverified",
    className:
      "border-[var(--status-muted-border)] bg-[var(--status-muted-bg)] text-[var(--status-muted-fg)]",
    Icon: Circle,
  },
};

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const { label, className, Icon } = VERIFICATION_STYLES[status];
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1.5 rounded-[4px] border px-2 font-mono text-xs font-medium ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function ActiveBadge({ isActive }: { isActive: boolean }) {
  if (isActive) {
    return (
      <span className="inline-flex h-[22px] items-center gap-1.5 rounded-[4px] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2 font-mono text-xs font-medium text-[var(--status-ok-fg)]">
        <span
          className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok-dot)]"
          aria-hidden="true"
        />
        <span>Active</span>
      </span>
    );
  }

  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-[4px] border border-[var(--status-muted-border)] bg-[var(--status-muted-bg)] px-2 font-mono text-xs font-medium text-[var(--status-muted-fg)]">
      <PauseCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Paused</span>
    </span>
  );
}
