import http from "node:http";
import https from "node:https";
import { ScannerError } from "@/lib/scanner/errors";
import type { ProbeRequestFn } from "@/lib/scanner/types";
import {
  validateTargetUrlWithDns,
  type DnsLookupFn,
} from "@/lib/security/url-ssrf";

export const MAX_SCAN_REDIRECTS = 3;
export const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
export const DEFAULT_PROBE_MAX_BYTES = 262_144; // 256 KB

export interface SsrfProbeOptions {
  method?: "GET" | "HEAD";
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
  lookupFn?: DnsLookupFn;
  requestFn?: ProbeRequestFn;
}

export interface RedirectHop {
  url: string;
  statusCode: number;
}

export interface SsrfProbeResponse {
  finalUrl: string;
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  latencyMs: number;
  redirectCount: number;
  redirectChain: RedirectHop[];
  pinnedAddress: string;
}

const defaultRequestFn: ProbeRequestFn = (protocol, options, callback) => {
  return protocol === "https:"
    ? https.request(options, callback)
    : http.request(options, callback);
};

async function singlePinnedHop(
  rawUrl: string,
  options: {
    method: "GET" | "HEAD";
    timeoutMs: number;
    maxBytes: number;
    signal?: AbortSignal;
    lookupFn?: DnsLookupFn;
    requestFn: ProbeRequestFn;
  }
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  pinnedAddress: string;
  normalizedUrl: string;
}> {
  if (options.signal?.aborted) {
    throw new ScannerError("CANCELLED", "Scan execution was cancelled.");
  }

  const target = await validateTargetUrlWithDns(rawUrl, options.lookupFn);
  const pinned = target.addresses[0];
  if (!pinned) {
    throw new ScannerError("DNS_ERROR", "No resolved IP address.");
  }

  const parsed = new URL(target.url);
  const pathWithQuery = `${parsed.pathname}${parsed.search}`;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const onResponse = (res: http.IncomingMessage) => {
      const statusCode = res.statusCode ?? 0;
      const chunks: Buffer[] = [];
      let total = 0;

      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > options.maxBytes) {
          res.destroy();
          finishReject(
            new ScannerError(
              "RESPONSE_TOO_LARGE",
              `Response exceeded ${options.maxBytes} bytes.`
            )
          );
          return;
        }
        chunks.push(chunk);
      });

      res.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({
          statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
          pinnedAddress: pinned.address,
          normalizedUrl: target.url,
        });
      });

      res.on("error", (err) => finishReject(err));
    };

    const reqOptions: http.RequestOptions & https.RequestOptions = {
      host: pinned.address,
      port: target.port,
      path: pathWithQuery,
      method: options.method,
      headers: {
        Host: target.hostname,
        "User-Agent": "Aegis-Scanner/1.0",
      },
      timeout: options.timeoutMs,
      ...(target.protocol === "https:" ? { servername: target.hostname } : {}),
    };

    const req = options.requestFn(target.protocol, reqOptions, onResponse);

    const onAbort = () => {
      req.destroy(new ScannerError("CANCELLED", "Scan execution was cancelled."));
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    req.on("timeout", () => {
      req.destroy(new ScannerError("TIMEOUT", "Target request timed out."));
    });
    req.on("error", (err) => {
      options.signal?.removeEventListener("abort", onAbort);
      finishReject(err);
    });
    req.on("close", () => {
      options.signal?.removeEventListener("abort", onAbort);
    });
    req.end();
  });
}

export async function ssrfSafeProbe(
  rawUrl: string,
  options: SsrfProbeOptions = {}
): Promise<SsrfProbeResponse> {
  const method = options.method ?? "GET";
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_PROBE_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? MAX_SCAN_REDIRECTS;
  const requestFn = options.requestFn ?? defaultRequestFn;

  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let currentUrl = rawUrl;
  let redirectCount = 0;
  const redirectChain: RedirectHop[] = [];

  while (true) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new ScannerError(
        "TIMEOUT",
        `Total request timed out after ${timeoutMs}ms.`
      );
    }

    const hop = await singlePinnedHop(currentUrl, {
      method,
      timeoutMs: remainingMs,
      maxBytes,
      signal: options.signal,
      lookupFn: options.lookupFn,
      requestFn,
    });

    const isRedirect =
      hop.statusCode >= 300 && hop.statusCode < 400 && hop.headers.location;
    if (!isRedirect) {
      return {
        finalUrl: hop.normalizedUrl,
        statusCode: hop.statusCode,
        headers: hop.headers,
        body: hop.body,
        latencyMs: Date.now() - startedAt,
        redirectCount,
        redirectChain,
        pinnedAddress: hop.pinnedAddress,
      };
    }

    if (redirectCount >= maxRedirects) {
      throw new ScannerError(
        "TOO_MANY_REDIRECTS",
        `Exceeded maximum of ${maxRedirects} redirects.`
      );
    }

    redirectChain.push({
      url: hop.normalizedUrl,
      statusCode: hop.statusCode,
    });

    const nextUrl = new URL(hop.headers.location!, hop.normalizedUrl).toString();
    currentUrl = nextUrl;
    redirectCount += 1;
  }
}
