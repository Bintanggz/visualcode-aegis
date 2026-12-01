import { AppError } from "@/lib/errors";

export type ScanErrorCode =
  | "TIMEOUT"
  | "DNS_ERROR"
  | "TLS_ERROR"
  | "CONNECTION_REFUSED"
  | "SSRF_BLOCKED"
  | "TOO_MANY_REDIRECTS"
  | "RESPONSE_TOO_LARGE"
  | "CANCELLED"
  | "MODULE_ERROR";

export class ScannerError extends Error {
  readonly code: ScanErrorCode;

  constructor(code: ScanErrorCode, message: string) {
    super(message);
    this.name = "ScannerError";
    this.code = code;
  }
}

export function classifyScannerError(error: unknown): {
  code: ScanErrorCode;
  message: string;
} {
  if (error instanceof ScannerError) {
    return { code: error.code, message: error.message };
  }

  if (error instanceof AppError && error.code === "SSRF_BLOCKED") {
    return { code: "SSRF_BLOCKED", message: error.message };
  }

  if (error instanceof Error) {
    const nodeErr = error as Error & { code?: string };
    const code = nodeErr.code ?? "";
    const msg = error.message.toLowerCase();

    if (error.name === "AbortError" || msg.includes("aborted") || msg.includes("cancelled")) {
      return { code: "CANCELLED", message: "Scan execution was cancelled." };
    }
    if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT" || msg.includes("timed out")) {
      return { code: "TIMEOUT", message: "Target request timed out." };
    }
    if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") {
      return { code: "DNS_ERROR", message: "Domain DNS resolution failed." };
    }
    if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EHOSTUNREACH") {
      return { code: "CONNECTION_REFUSED", message: "Target refused or reset connection." };
    }
    if (
      code.startsWith("ERR_TLS_") ||
      code.includes("CERT_") ||
      msg.includes("certificate") ||
      msg.includes("tls")
    ) {
      return { code: "TLS_ERROR", message: "TLS handshake or certificate validation failed." };
    }
    return { code: "MODULE_ERROR", message: error.message };
  }

  return { code: "MODULE_ERROR", message: "Unknown scanner failure." };
}

export async function withTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<T> {
  if (parentSignal?.aborted) {
    throw new ScannerError("CANCELLED", "Scan execution was cancelled.");
  }

  const controller = new AbortController();

  const onParentAbort = () => {
    controller.abort(new ScannerError("CANCELLED", "Scan execution was cancelled."));
  };
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new ScannerError(
            "TIMEOUT",
            `Operation timed out after ${timeoutMs}ms.`
          );
          controller.abort(timeoutErr);
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}
