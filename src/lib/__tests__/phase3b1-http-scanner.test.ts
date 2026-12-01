import { EventEmitter } from "node:events";
import type http from "node:http";
import { describe, expect, it } from "vitest";
import { httpScannerModule } from "@/lib/scanner/modules/http";
import { ssrfSafeProbe } from "@/lib/scanner/ssrf-probe";
import type { ProbeRequestFn, ScanExecutionContext } from "@/lib/scanner/types";

interface MockRouteResult {
  statusCode?: number;
  headers?: http.IncomingHttpHeaders;
  chunks?: Buffer[];
  delayMs?: number;
}

function createMockProbeTransport(
  routes: Record<string, MockRouteResult>,
  observedCalls: Array<{ host?: string | null; hostHeader?: unknown; protocol: string }> = []
): ProbeRequestFn {
  return (protocol, options, callback) => {
    const hdrs = options.headers as Record<string, unknown> | undefined;
    observedCalls.push({
      host: options.host,
      hostHeader: hdrs?.Host,
      protocol,
    });

    const req = new EventEmitter() as http.ClientRequest;
    let destroyed = false;

    req.destroy = (err?: Error) => {
      destroyed = true;
      if (err) {
        queueMicrotask(() => req.emit("error", err));
      }
      req.emit("close");
      return req;
    };

    req.end = () => {
      const routeKey = `${protocol}//${String(hdrs?.Host ?? "")}${options.path ?? "/"}`;
      const route = routes[routeKey] ?? routes[options.path ?? "/"] ?? {
        statusCode: 200,
        headers: { "content-type": "text/plain" },
        chunks: [Buffer.from("ok")],
      };

      const deliver = () => {
        if (destroyed) return;
        const res = new EventEmitter() as http.IncomingMessage;
        res.statusCode = route.statusCode ?? 200;
        res.headers = route.headers ?? {};
        res.destroy = () => {
          destroyed = true;
          return res;
        };
        callback(res);
        for (const chunk of route.chunks ?? []) {
          if (destroyed) return;
          res.emit("data", chunk);
        }
        if (!destroyed) {
          res.emit("end");
        }
      };

      if (route.delayMs && route.delayMs > 0) {
        const timer = setTimeout(() => {
          if (!destroyed) {
            if (options.timeout && route.delayMs! >= options.timeout) {
              req.emit("timeout");
            } else {
              deliver();
            }
          }
        }, Math.min(route.delayMs, options.timeout ?? route.delayMs));
        req.once("close", () => clearTimeout(timer));
      } else {
        queueMicrotask(deliver);
      }

      return req;
    };

    return req;
  };
}

const publicDnsLookup = async () => [{ address: "93.184.216.34", family: 4 }];

function makeContext(
  url: string,
  requestFn: ProbeRequestFn,
  lookupFn = publicDnsLookup,
  timeoutMs = 2_000
): ScanExecutionContext {
  const parsed = new URL(url);
  return {
    scanId: "550e8400-e29b-41d4-a716-446655440000",
    siteId: "550e8400-e29b-41d4-a716-446655440001",
    userId: "550e8400-e29b-41d4-a716-446655440002",
    url,
    hostname: parsed.hostname,
    protocol: parsed.protocol as "http:" | "https:",
    port: parsed.protocol === "https:" ? 443 : 80,
    resolvedAddresses: [{ address: "93.184.216.34", family: 4 }],
    signal: new AbortController().signal,
    timeoutMs,
    lookupFn,
    probeRequestFn: requestFn,
  };
}

describe("Phase 3B-1 — HTTP Security Scanner", () => {
  it("records status 200, latency, headers, IP pinning, and separates banner observation", async () => {
    const observed: Array<{ host?: string | null; hostHeader?: unknown; protocol: string }> = [];
    const transport = createMockProbeTransport(
      {
        "/ok": {
          statusCode: 200,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "content-length": "11",
            server: "nginx/1.25.0",
            "x-powered-by": "Express",
          },
          chunks: [Buffer.from("hello-aegis")],
        },
      },
      observed
    );

    const result = await httpScannerModule.run(
      makeContext("http://example.com/ok", transport)
    );

    expect(result.ok).toBe(true);
    expect(result.metrics?.httpStatus).toBe(200);
    expect(result.metrics?.contentType).toBe("text/plain; charset=utf-8");
    expect(result.metrics?.contentLength).toBe(11);
    expect(result.metrics?.serverBanner).toContain("Server: nginx/1.25.0");

    // Verify IP pinning was passed to the transport layer
    expect(observed[0]?.host).toBe("93.184.216.34");
    expect(observed[0]?.hostHeader).toBe("example.com");

    // Verify Server banner is recorded as INFO observation without false claims
    const bannerFinding = result.findings.find((f) =>
      f.title.includes("Server banner")
    );
    expect(bannerFinding?.severity).toBe("INFO");
    expect(bannerFinding?.description).toContain("not definitive proof");
  });

  it("classifies 5xx as MEDIUM/DOWN service disruption and 404 as LOW/DEGRADED", async () => {
    const transport = createMockProbeTransport({
      "/server-error": { statusCode: 502, chunks: [Buffer.from("bad gateway")] },
      "/not-found": { statusCode: 404, chunks: [Buffer.from("missing")] },
    });

    const res502 = await httpScannerModule.run(
      makeContext("http://example.com/server-error", transport)
    );
    expect(res502.ok).toBe(true);
    expect(res502.metrics?.siteStatus).toBe("DOWN");
    expect(res502.findings.some((f) => f.severity === "MEDIUM" && f.title.includes("Service disruption"))).toBe(true);
    expect(res502.findings.some((f) => f.severity === "CRITICAL")).toBe(false);

    const res404 = await httpScannerModule.run(
      makeContext("http://example.com/not-found", transport)
    );
    expect(res404.ok).toBe(true);
    expect(res404.metrics?.siteStatus).toBe("DEGRADED");
    expect(res404.findings.some((f) => f.severity === "LOW")).toBe(true);
    expect(res404.findings.some((f) => f.severity === "HIGH")).toBe(false);
  });

  it("follows normal redirects within limit and records redirectChain", async () => {
    const transport = createMockProbeTransport({
      "/redirect-1": { statusCode: 301, headers: { location: "/ok" } },
      "/ok": { statusCode: 200, chunks: [Buffer.from("ok")] },
    });

    const result = await httpScannerModule.run(
      makeContext("http://example.com/redirect-1", transport)
    );

    expect(result.ok).toBe(true);
    expect(result.metrics?.httpStatus).toBe(200);
    expect(result.metrics?.redirectCount).toBe(1);
    expect(result.metrics?.finalUrl).toBe("http://example.com/ok");
    expect(result.metrics?.redirectChain).toEqual([
      { url: "http://example.com/redirect-1", statusCode: 301 },
    ]);
  });

  it("rejects redirects to metadata IP, localhost, and non-HTTP(S) schemes", async () => {
    const transport = createMockProbeTransport({
      "/redirect-ssrf": {
        statusCode: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      },
      "/redirect-localhost": {
        statusCode: 302,
        headers: { location: "http://localhost/admin" },
      },
      "/redirect-file": {
        statusCode: 302,
        headers: { location: "file:///etc/passwd" },
      },
    });

    const metaRes = await httpScannerModule.run(
      makeContext("http://example.com/redirect-ssrf", transport)
    );
    expect(metaRes.ok).toBe(false);
    expect(metaRes.errorCode).toBe("SSRF_BLOCKED");
    expect(metaRes.findings).toEqual([]);

    const localRes = await httpScannerModule.run(
      makeContext("http://example.com/redirect-localhost", transport)
    );
    expect(localRes.ok).toBe(false);
    expect(localRes.errorCode).toBe("SSRF_BLOCKED");
    expect(localRes.findings).toEqual([]);

    const fileRes = await httpScannerModule.run(
      makeContext("http://example.com/redirect-file", transport)
    );
    expect(fileRes.ok).toBe(false);
    expect(fileRes.errorCode).toBe("SSRF_BLOCKED");
    expect(fileRes.findings).toEqual([]);
  });

  it("rejects redirect loops exceeding 3 hops", async () => {
    const transport = createMockProbeTransport({
      "/loop/1": { statusCode: 302, headers: { location: "/loop/2" } },
      "/loop/2": { statusCode: 302, headers: { location: "/loop/3" } },
      "/loop/3": { statusCode: 302, headers: { location: "/loop/4" } },
      "/loop/4": { statusCode: 302, headers: { location: "/loop/5" } },
    });

    const result = await httpScannerModule.run(
      makeContext("http://example.com/loop/1", transport)
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("TOO_MANY_REDIRECTS");
  });

  it("enforces timeout and oversized response limits", async () => {
    const transport = createMockProbeTransport({
      "/slow": { statusCode: 200, delayMs: 300, chunks: [Buffer.from("late")] },
      "/oversized": {
        statusCode: 200,
        chunks: [Buffer.alloc(300_000, 65)],
      },
    });

    const slowRes = await httpScannerModule.run(
      makeContext("http://example.com/slow", transport, publicDnsLookup, 40)
    );
    expect(slowRes.ok).toBe(false);
    expect(slowRes.errorCode).toBe("TIMEOUT");

    const bigRes = await httpScannerModule.run(
      makeContext("http://example.com/oversized", transport)
    );
    expect(bigRes.ok).toBe(false);
    expect(bigRes.errorCode).toBe("RESPONSE_TOO_LARGE");
  });

  it("prevents DNS rebinding on redirect hop when second DNS lookup returns private IP", async () => {
    const transport = createMockProbeTransport({
      "/redirect-1": { statusCode: 301, headers: { location: "/ok" } },
    });
    let lookupCount = 0;

    await expect(
      ssrfSafeProbe("http://example.com/redirect-1", {
        requestFn: transport,
        lookupFn: async () => {
          lookupCount += 1;
          // 1st hop resolves public IP; 2nd hop rebinds to loopback
          return lookupCount === 1
            ? [{ address: "93.184.216.34", family: 4 }]
            : [{ address: "127.0.0.1", family: 4 }];
        },
      })
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED" });
  });
});
