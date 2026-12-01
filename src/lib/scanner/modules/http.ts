import { classifyScannerError } from "@/lib/scanner/errors";
import { ssrfSafeProbe } from "@/lib/scanner/ssrf-probe";
import type {
  ScanExecutionContext,
  ScanFindingInput,
  ScannerModule,
  ScanModuleResult,
} from "@/lib/scanner/types";

function readHeaderString(
  value: string | string[] | undefined
): string | null {
  if (!value) return null;
  const raw = Array.isArray(value) ? value.join(", ") : value;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 160) : null;
}

function parseContentLength(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export const httpScannerModule: ScannerModule = {
  id: "http",
  name: "HTTP Security Scanner",

  async run(context: ScanExecutionContext): Promise<ScanModuleResult> {
    const findings: ScanFindingInput[] = [];

    try {
      const probe = await ssrfSafeProbe(context.url, {
        method: "GET",
        timeoutMs: context.timeoutMs,
        signal: context.signal,
        lookupFn: context.lookupFn,
        requestFn: context.probeRequestFn,
      });

      const contentType = readHeaderString(probe.headers["content-type"]);
      const contentLength = parseContentLength(
        readHeaderString(probe.headers["content-length"])
      );
      const serverHeader = readHeaderString(probe.headers["server"]);
      const poweredByHeader = readHeaderString(probe.headers["x-powered-by"]);

      const bannerParts: string[] = [];
      if (serverHeader) bannerParts.push(`Server: ${serverHeader}`);
      if (poweredByHeader) bannerParts.push(`X-Powered-By: ${poweredByHeader}`);
      const serverBanner =
        bannerParts.length > 0 ? bannerParts.join(" | ").slice(0, 160) : null;

      let httpsAvailable = probe.finalUrl.startsWith("https://");
      if (!httpsAvailable && !context.signal.aborted) {
        try {
          const httpsProbe = await ssrfSafeProbe(`https://${context.hostname}/`, {
            method: "HEAD",
            timeoutMs: Math.min(2_000, context.timeoutMs),
            maxRedirects: 1,
            signal: context.signal,
            lookupFn: context.lookupFn,
            requestFn: context.probeRequestFn,
          });
          httpsAvailable = httpsProbe.statusCode < 500;
        } catch {
          httpsAvailable = false;
        }
      }

      // 1. Observation: HTTP reachability & response metadata
      findings.push({
        source: "SCANNER",
        severity: "INFO",
        category: "HTTP",
        title: `HTTP endpoint responded with ${probe.statusCode}`,
        description: [
          `Final URL: ${probe.finalUrl}`,
          `Latency: ${probe.latencyMs}ms`,
          `Redirects: ${probe.redirectCount}`,
          `HTTPS Available: ${httpsAvailable ? "Yes" : "No"}`,
          `Content-Type: ${contentType ?? "Not specified"}`,
          `Content-Length: ${contentLength !== null ? `${contentLength} bytes` : "Not specified"}`,
        ].join(" | "),
        remediation: null,
      });

      // 2. Observation (non-vulnerability): Server / runtime banner headers
      if (serverBanner) {
        findings.push({
          source: "SCANNER",
          severity: "INFO",
          category: "HTTP",
          title: "Server banner header observed",
          description: `Observed headers: ${serverBanner}. Note: Server and X-Powered-By headers are self-reported banners and are not definitive proof of the underlying backend technology.`,
          remediation:
            "As defense-in-depth, strip or minimize detailed version numbers in Server and X-Powered-By headers at the reverse proxy or edge.",
        });
      }

      // 3. Transport security finding: unencrypted HTTP without HTTPS redirect
      if (
        context.protocol === "http:" &&
        !probe.finalUrl.startsWith("https://")
      ) {
        findings.push(
          httpsAvailable
            ? {
                source: "SCANNER",
                severity: "MEDIUM",
                category: "HTTP",
                title: "Unencrypted HTTP served while HTTPS is available",
                description: `Evidence: GET ${context.url} settled on ${probe.finalUrl} without redirecting to HTTPS, even though HTTPS responded on port 443.`,
                remediation:
                  "Configure an automatic 301 or 308 redirect from HTTP (port 80) to HTTPS (port 443).",
              }
            : {
                source: "SCANNER",
                severity: "LOW",
                category: "HTTP",
                title: "Endpoint served over HTTP without HTTPS availability",
                description: `Evidence: GET ${context.url} settled on ${probe.finalUrl}, and HTTPS on port 443 was not reachable during this check.`,
                remediation:
                  "Provision a valid TLS certificate on port 443 before enforcing HTTP-to-HTTPS redirects.",
              }
        );
      }

      // 4. Health & availability classification (service indicators, not exploits)
      let siteStatus: "UP" | "DEGRADED" | "DOWN" = "UP";
      if (probe.statusCode >= 500) {
        siteStatus = "DOWN";
        findings.push({
          source: "SCANNER",
          severity: "MEDIUM",
          category: "HTTP",
          title: `Service disruption: target returned HTTP ${probe.statusCode}`,
          description: `Evidence: GET ${probe.finalUrl} returned server error status ${probe.statusCode} in ${probe.latencyMs}ms. This indicates origin or upstream availability degradation.`,
          remediation:
            "Inspect origin server logs, upstream gateway health, and recent deployments.",
        });
      } else if (probe.statusCode === 404 || probe.statusCode === 410) {
        siteStatus = "DEGRADED";
        findings.push({
          source: "SCANNER",
          severity: "LOW",
          category: "HTTP",
          title: `Target path returned HTTP ${probe.statusCode}`,
          description: `Evidence: GET ${probe.finalUrl} returned ${probe.statusCode}. This indicates the monitored path is missing or removed, not a security vulnerability.`,
          remediation:
            "Verify the monitored URL path exists or update the registered website URL.",
        });
      } else if (probe.statusCode === 401 || probe.statusCode === 403) {
        siteStatus = "UP";
        findings.push({
          source: "SCANNER",
          severity: "INFO",
          category: "HTTP",
          title: `Target returned HTTP ${probe.statusCode} access restriction`,
          description: `Evidence: GET ${probe.finalUrl} returned ${probe.statusCode}, indicating authentication or access-control enforcement.`,
          remediation: null,
        });
      } else if (probe.statusCode >= 400) {
        siteStatus = "DEGRADED";
        findings.push({
          source: "SCANNER",
          severity: "LOW",
          category: "HTTP",
          title: `Target returned unexpected HTTP ${probe.statusCode}`,
          description: `Evidence: GET ${probe.finalUrl} returned client error status ${probe.statusCode}.`,
          remediation:
            "Confirm the endpoint accepts standard GET health checks.",
        });
      } else if (probe.latencyMs > 1_500) {
        siteStatus = "DEGRADED";
      }

      return {
        moduleId: "http",
        ok: true,
        metrics: {
          siteStatus,
          httpStatus: probe.statusCode,
          latencyMs: probe.latencyMs,
          redirectCount: probe.redirectCount,
          finalUrl: probe.finalUrl,
          redirectChain: probe.redirectChain,
          httpsAvailable,
          serverBanner,
          contentType,
          contentLength,
        },
        findings,
      };
    } catch (error) {
      const classified = classifyScannerError(error);
      if (classified.code === "CANCELLED") {
        throw error;
      }

      // SSRF_BLOCKED is an internal scanner security status, NOT a target website vulnerability finding.
      if (classified.code === "SSRF_BLOCKED") {
        return {
          moduleId: "http",
          ok: false,
          errorCode: "SSRF_BLOCKED",
          errorMessage: classified.message,
          findings: [],
        };
      }

      return {
        moduleId: "http",
        ok: false,
        errorCode: classified.code,
        errorMessage: classified.message,
        findings: [
          {
            source: "SCANNER",
            severity: "LOW",
            category: "HTTP",
            title: `HTTP probe did not complete (${classified.code})`,
            description: `Target: ${context.url}. ${classified.message}`,
            remediation:
              classified.code === "TIMEOUT"
                ? "Check origin response latency and firewall/CDN reachability."
                : classified.code === "TOO_MANY_REDIRECTS"
                  ? "Resolve redirect loops so the endpoint settles within 3 hops."
                  : "Verify DNS records, firewall rules, and HTTP service availability.",
          },
        ],
      };
    }
  },
};
