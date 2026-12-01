import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  classifyScannerError,
  ScannerError,
  withTimeout,
} from "@/lib/scanner/errors";
import {
  assertValidScanTransition,
  canTransitionScanStatus,
} from "@/lib/scanner/lifecycle";
import { ScannerRegistry } from "@/lib/scanner/registry";
import { ssrfSafeProbe } from "@/lib/scanner/ssrf-probe";
import type { ScannerModule } from "@/lib/scanner/types";

describe("Phase 3A — Scan Lifecycle State Machine", () => {
  it("allows valid lifecycle transitions", () => {
    expect(canTransitionScanStatus("QUEUED", "RUNNING")).toBe(true);
    expect(canTransitionScanStatus("QUEUED", "CANCELLED")).toBe(true);
    expect(canTransitionScanStatus("RUNNING", "COMPLETED")).toBe(true);
    expect(canTransitionScanStatus("RUNNING", "FAILED")).toBe(true);
    expect(canTransitionScanStatus("RUNNING", "CANCELLED")).toBe(true);
  });

  it("rejects invalid and terminal lifecycle transitions", () => {
    const invalidPairs = [
      ["QUEUED", "COMPLETED"],
      ["QUEUED", "FAILED"],
      ["RUNNING", "QUEUED"],
      ["COMPLETED", "RUNNING"],
      ["COMPLETED", "CANCELLED"],
      ["FAILED", "COMPLETED"],
      ["CANCELLED", "QUEUED"],
    ] as const;

    for (const [from, to] of invalidPairs) {
      expect(canTransitionScanStatus(from, to)).toBe(false);
      expect(() => assertValidScanTransition(from, to)).toThrow(AppError);
    }
  });
});

describe("Phase 3A — Error Classification & Timeout Handling", () => {
  it("classifies scanner, SSRF, DNS, TLS, and network errors accurately", () => {
    expect(
      classifyScannerError(new ScannerError("TOO_MANY_REDIRECTS", "Too many"))
        .code
    ).toBe("TOO_MANY_REDIRECTS");

    expect(
      classifyScannerError(new AppError("SSRF_BLOCKED", "Blocked", 400)).code
    ).toBe("SSRF_BLOCKED");

    const dnsErr = Object.assign(new Error("getaddrinfo ENOTFOUND"), {
      code: "ENOTFOUND",
    });
    expect(classifyScannerError(dnsErr).code).toBe("DNS_ERROR");

    const connErr = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    });
    expect(classifyScannerError(connErr).code).toBe("CONNECTION_REFUSED");

    const tlsErr = Object.assign(new Error("certificate has expired"), {
      code: "CERT_HAS_EXPIRED",
    });
    expect(classifyScannerError(tlsErr).code).toBe("TLS_ERROR");

    const timeoutErr = Object.assign(new Error("socket timed out"), {
      code: "ETIMEDOUT",
    });
    expect(classifyScannerError(timeoutErr).code).toBe("TIMEOUT");
  });

  it("rejects with TIMEOUT and aborts signal when task exceeds timeoutMs", async () => {
    let signalAborted = false;

    await expect(
      withTimeout(async (signal) => {
        signal.addEventListener("abort", () => {
          signalAborted = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        return "never";
      }, 20)
    ).rejects.toMatchObject({ code: "TIMEOUT" });

    expect(signalAborted).toBe(true);
  });

  it("rejects immediately with CANCELLED when parentSignal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      withTimeout(async () => "ok", 1000, controller.signal)
    ).rejects.toMatchObject({ code: "CANCELLED" });
  });
});

describe("Phase 3A — Scanner Registry & SSRF Probe", () => {
  it("registers, lists in order, prevents duplicates, and unregisters modules", () => {
    const registry = new ScannerRegistry();
    const httpMod: ScannerModule = {
      id: "http",
      name: "HTTP Health",
      run: async () => ({ moduleId: "http", ok: true, findings: [] }),
    };
    const tlsMod: ScannerModule = {
      id: "tls",
      name: "TLS Inspector",
      run: async () => ({ moduleId: "tls", ok: true, findings: [] }),
    };

    registry.register(httpMod).register(tlsMod);
    expect(registry.list().map((m) => m.id)).toEqual(["http", "tls"]);
    expect(registry.has("http")).toBe(true);

    expect(() => registry.register(httpMod)).toThrow(AppError);

    expect(registry.unregister("http")).toBe(true);
    expect(registry.list().map((m) => m.id)).toEqual(["tls"]);
    registry.clear();
    expect(registry.list()).toEqual([]);
  });

  it("blocks SSRF targets on ssrfSafeProbe before any socket connection", async () => {
    await expect(ssrfSafeProbe("http://127.0.0.1")).rejects.toMatchObject({
      code: "SSRF_BLOCKED",
    });

    await expect(
      ssrfSafeProbe("https://rebind.example.com", {
        lookupFn: async () => [{ address: "169.254.169.254", family: 4 }],
      })
    ).rejects.toMatchObject({
      code: "SSRF_BLOCKED",
    });
  });
});
