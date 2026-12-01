import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import {
  isBlockedIp,
  normalizeAndValidateUrlSyntax,
  validateTargetUrlWithDns,
} from "@/lib/security/url-ssrf";

vi.mock("next-auth", () => ({
  default: vi.fn(() => ({
    handlers: { GET: vi.fn(), POST: vi.fn() },
    auth: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
  })),
}));

import * as authModule from "@/lib/auth";
import {
  GET as getSitesRoute,
  POST as postSitesRoute,
} from "@/app/api/sites/route";
import {
  DELETE as deleteSiteRoute,
  GET as getSiteRoute,
  PATCH as patchSiteRoute,
} from "@/app/api/sites/[id]/route";
import { POST as postChallengeRoute } from "@/app/api/sites/[id]/verify/challenge/route";
import { POST as postVerifyRoute } from "@/app/api/sites/[id]/verify/route";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Phase 2 — URL Validation & SSRF Protection", () => {
  it("normalizes valid HTTP and HTTPS public URLs", () => {
    const httpsRes = normalizeAndValidateUrlSyntax("HTTPS://Example.COM:443/");
    expect(httpsRes).toEqual({
      url: "https://example.com",
      hostname: "example.com",
      protocol: "https:",
      port: 443,
    });

    const httpRes = normalizeAndValidateUrlSyntax("http://sub.example.com/app#frag");
    expect(httpRes).toEqual({
      url: "http://sub.example.com/app",
      hostname: "sub.example.com",
      protocol: "http:",
      port: 80,
    });
  });

  it("rejects invalid URLs, non-HTTP(S) schemes, credentials, and non-standard ports", () => {
    const badInputs = [
      "",
      "not-a-url",
      "ftp://example.com",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@example.com",
      "https://example.com:8443",
      "http://example.com:22",
    ];

    for (const input of badInputs) {
      expect(() => normalizeAndValidateUrlSyntax(input)).toThrow(AppError);
    }
  });

  it("rejects localhost, internal hostnames, and dangerous IPv4/IPv6 literals", () => {
    const ssrfTargets = [
      "http://localhost",
      "http://api.localhost",
      "http://service.internal",
      "http://printer.local",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://127.0.0.1",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1",
      "http://172.16.0.5",
      "http://192.168.1.1",
      "http://0.0.0.0",
      "http://224.0.0.1",
      "http://0x7f000001",
      "http://[::1]",
      "http://[fe80::1]",
      "http://[fc00::1]",
      "http://[::ffff:127.0.0.1]",
      "http://[::ffff:169.254.169.254]",
    ];

    for (const target of ssrfTargets) {
      expect(() => normalizeAndValidateUrlSyntax(target)).toThrow(AppError);
    }

    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("2606:4700:4700::1111")).toBe(false);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:7f00:1")).toBe(true);
  });

  it("rejects domains whose DNS A or AAAA records resolve to private/blocked IPs", async () => {
    await expect(
      validateTargetUrlWithDns("https://rebind.example.com", async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ])
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED", statusCode: 400 });

    await expect(
      validateTargetUrlWithDns("https://v6internal.example.com", async () => [
        { address: "fd12:3456:789a::1", family: 6 },
      ])
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED", statusCode: 400 });

    const valid = await validateTargetUrlWithDns(
      "https://example.com",
      async () => [{ address: "93.184.216.34", family: 4 }]
    );
    expect(valid.hostname).toBe("example.com");
    expect(valid.addresses[0]?.address).toBe("93.184.216.34");
  });
});

describe("Phase 2 — API Route Authorization (401 Unauthorized)", () => {
  it("rejects all website management endpoints when user is not authenticated", async () => {
    vi.spyOn(authModule, "requireUser").mockRejectedValue(
      new AppError("UNAUTHORIZED", "Authentication required.", 401)
    );

    const siteId = "550e8400-e29b-41d4-a716-446655440000";
    const ctx = { params: Promise.resolve({ id: siteId }) };

    const responses = await Promise.all([
      getSitesRoute(new Request("http://localhost/api/sites")),
      postSitesRoute(
        new Request("http://localhost/api/sites", {
          method: "POST",
          body: JSON.stringify({ url: "https://example.com" }),
        })
      ),
      getSiteRoute(new Request(`http://localhost/api/sites/${siteId}`), ctx),
      patchSiteRoute(
        new Request(`http://localhost/api/sites/${siteId}`, {
          method: "PATCH",
          body: JSON.stringify({ label: "New" }),
        }),
        ctx
      ),
      deleteSiteRoute(
        new Request(`http://localhost/api/sites/${siteId}`, {
          method: "DELETE",
        }),
        ctx
      ),
      postChallengeRoute(
        new Request(`http://localhost/api/sites/${siteId}/verify/challenge`, {
          method: "POST",
          body: JSON.stringify({ method: "DNS_TXT" }),
        }),
        ctx
      ),
      postVerifyRoute(
        new Request(`http://localhost/api/sites/${siteId}/verify`, {
          method: "POST",
        }),
        ctx
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error.code).toBe("UNAUTHORIZED");
    }
  });
});
