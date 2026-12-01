import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { classifyScannerError } from "@/lib/scanner/errors";
import { ssrfSafeProbe } from "@/lib/scanner/ssrf-probe";
import type { ProbeRequestFn } from "@/lib/scanner/types";

let tmpDir: string;
let keyPem: string;
let certPem: string;
let httpServer: http.Server;
let httpsServer: https.Server;
let httpPort = 0;
let httpsPort = 0;
let observedSni: string | undefined;
let observedHttpHost: string | undefined;
let observedHttpsHost: string | undefined;

function findOpenSsl(): string {
  const gitOpenSsl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  if (fs.existsSync(gitOpenSsl)) return gitOpenSsl;
  return "openssl";
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-tls-test-"));
  const keyPath = path.join(tmpDir, "key.pem");
  const certPath = path.join(tmpDir, "cert.pem");
  const cfgPath = path.join(tmpDir, "openssl.cnf");

  fs.writeFileSync(
    cfgPath,
    [
      "[req]",
      "distinguished_name = req_distinguished_name",
      "x509_extensions = v3_req",
      "prompt = no",
      "[req_distinguished_name]",
      "CN = example.test",
      "[v3_req]",
      "subjectAltName = DNS:example.test",
    ].join("\n")
  );

  execFileSync(findOpenSsl(), [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-sha256",
    "-days",
    "1",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-config",
    cfgPath,
  ]);

  keyPem = fs.readFileSync(keyPath, "utf8");
  certPem = fs.readFileSync(certPath, "utf8");

  httpServer = http.createServer((req, res) => {
    observedHttpHost = req.headers.host;
    if (req.url === "/redirect-private") {
      res.writeHead(302, { Location: "http://127.0.0.1/internal" });
      res.end();
      return;
    }
    if (req.url === "/redirect-ok") {
      res.writeHead(301, { Location: "/ok" });
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("http-ok");
  });

  httpsServer = https.createServer(
    {
      key: keyPem,
      cert: certPem,
    },
    (req, res) => {
      observedHttpsHost = req.headers.host;
      const tlsSocket = req.socket as import("node:tls").TLSSocket;
      observedSni = tlsSocket.servername || undefined;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("https-ok");
    }
  );

  await Promise.all([
    new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => {
        const addr = httpServer.address();
        if (addr && typeof addr === "object") httpPort = addr.port;
        resolve();
      });
    }),
    new Promise<void>((resolve) => {
      httpsServer.listen(0, "127.0.0.1", () => {
        const addr = httpsServer.address();
        if (addr && typeof addr === "object") httpsPort = addr.port;
        resolve();
      });
    }),
  ]);
});

afterAll(async () => {
  await Promise.all([
    new Promise<void>((resolve) => httpServer.close(() => resolve())),
    new Promise<void>((resolve) => httpsServer.close(() => resolve())),
  ]);
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createRealTcpTlsTestTransport(
  pinnedAsserts: Array<{ host?: string | null; servername?: string; protocol: string }>
): ProbeRequestFn {
  return (protocol, options, callback) => {
    pinnedAsserts.push({
      host: options.host,
      servername: options.servername,
      protocol,
    });

    if (protocol === "https:") {
      return https.request(
        {
          host: "127.0.0.1",
          port: httpsPort,
          path: options.path,
          method: options.method,
          headers: options.headers,
          servername: options.servername,
          ca: certPem,
          rejectUnauthorized: true,
          timeout: options.timeout,
        },
        callback
      );
    }

    return http.request(
      {
        host: "127.0.0.1",
        port: httpPort,
        path: options.path,
        method: options.method,
        headers: options.headers,
        timeout: options.timeout,
      },
      callback
    );
  };
}

describe("Phase 3B-1 — Real TCP/TLS IP Pinning Integration", () => {
  it("connects to real local HTTP server using pinned IP and target Host header", async () => {
    const pinnedAsserts: Array<{ host?: string | null; servername?: string; protocol: string }> = [];
    const transport = createRealTcpTlsTestTransport(pinnedAsserts);

    const res = await ssrfSafeProbe("http://example.test/ok", {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      requestFn: transport,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("http-ok");
    expect(res.pinnedAddress).toBe("93.184.216.34");
    expect(pinnedAsserts[0]?.host).toBe("93.184.216.34");
    expect(observedHttpHost).toBe("example.test");
  });

  it("connects to real local HTTPS server with pinned IP, SNI, and strict TLS cert validation", async () => {
    const pinnedAsserts: Array<{ host?: string | null; servername?: string; protocol: string }> = [];
    const transport = createRealTcpTlsTestTransport(pinnedAsserts);

    const res = await ssrfSafeProbe("https://example.test/secure", {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      requestFn: transport,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("https-ok");
    expect(pinnedAsserts[0]?.host).toBe("93.184.216.34");
    expect(pinnedAsserts[0]?.servername).toBe("example.test");
    expect(observedHttpsHost).toBe("example.test");
    expect(observedSni).toBe("example.test");

    // Verify strict TLS hostname validation rejects mismatched SAN
    let mismatchErr: unknown;
    try {
      await ssrfSafeProbe("https://mismatch.test/secure", {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        requestFn: transport,
      });
    } catch (err) {
      mismatchErr = err;
    }
    expect(mismatchErr).toBeDefined();
    expect(classifyScannerError(mismatchErr).code).toBe("TLS_ERROR");
  });

  it("blocks DNS rebinding and private-IP redirects on real HTTP server", async () => {
    const transport = createRealTcpTlsTestTransport([]);

    await expect(
      ssrfSafeProbe("http://example.test/redirect-private", {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        requestFn: transport,
      })
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED" });

    let hop = 0;
    await expect(
      ssrfSafeProbe("http://example.test/redirect-ok", {
        lookupFn: async () => {
          hop += 1;
          return hop === 1
            ? [{ address: "93.184.216.34", family: 4 }]
            : [{ address: "10.0.0.1", family: 4 }];
        },
        requestFn: transport,
      })
    ).rejects.toMatchObject({ code: "SSRF_BLOCKED" });
  });
});
