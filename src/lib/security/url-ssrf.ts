import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { AppError } from "@/lib/errors";

export interface ValidatedUrlInfo {
  url: string;
  hostname: string;
  protocol: "http:" | "https:";
  port: 80 | 443;
}

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export interface ValidatedTargetWithDns extends ValidatedUrlInfo {
  addresses: DnsAddressRecord[];
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "ip6-localhost",
  "ip6-loopback",
]);

const IPV4_BLOCKED_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],       // "This" network
  ["10.0.0.0", 8],      // RFC1918 Private
  ["100.64.0.0", 10],   // RFC6598 CGNAT
  ["127.0.0.0", 8],     // Loopback
  ["169.254.0.0", 16],  // Link-local / Cloud Metadata
  ["172.16.0.0", 12],   // RFC1918 Private
  ["192.0.0.0", 24],    // IETF Protocol Assignments
  ["192.0.2.0", 24],    // TEST-NET-1
  ["192.168.0.0", 16],  // RFC1918 Private
  ["198.18.0.0", 15],   // Benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24],  // TEST-NET-3
  ["224.0.0.0", 4],     // Multicast
  ["240.0.0.0", 4],     // Reserved / Broadcast
];

const IPV6_BLOCKED_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ["::", 128],        // Unspecified
  ["::1", 128],       // Loopback
  ["64:ff9b::", 96],  // NAT64
  ["100::", 64],      // Discard-Only
  ["fe80::", 10],     // Link-local
  ["fc00::", 7],      // Unique Local Address (ULA)
  ["ff00::", 8],      // Multicast
];

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map(Number);
  return (
    (((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      (parts[3] ?? 0)) >>>
    0
  );
}

function expandIpv6ToBigInt(ip: string): bigint {
  // Handle IPv4-embedded suffix (e.g. ::ffff:127.0.0.1)
  let normalized = ip.toLowerCase();
  const zoneIndex = normalized.indexOf("%");
  if (zoneIndex !== -1) {
    normalized = normalized.slice(0, zoneIndex);
  }

  const lastColon = normalized.lastIndexOf(":");
  const tail = normalized.slice(lastColon + 1);
  if (tail.includes(".") && net.isIPv4(tail)) {
    const v4Int = ipv4ToInt(tail);
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = normalized.split("::");
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  const groups = [
    ...left,
    ...Array<string>(Math.max(0, missing)).fill("0"),
    ...right,
  ];

  let result = 0n;
  for (const group of groups) {
    result = (result << 16n) + BigInt(parseInt(group || "0", 16));
  }
  return result;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "");
  const ipVersion = net.isIP(ip);
  if (ipVersion === 0) {
    return true;
  }

  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(ip);
    for (const [cidrBase, prefix] of IPV4_BLOCKED_CIDRS) {
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      if ((ipInt & mask) === (ipv4ToInt(cidrBase) & mask)) {
        return true;
      }
    }
    return false;
  }

  // IPv6 check
  const ipBig = expandIpv6ToBigInt(ip);

  // Check IPv4-mapped IPv6 (::ffff:0:0/96) against IPv4 blocklist
  const v4MappedPrefix = 0xffff00000000n;
  if ((ipBig >> 32n) === 0xffffn) {
    const embeddedV4Int = Number(ipBig & 0xffffffffn) >>> 0;
    const embeddedV4 = [
      (embeddedV4Int >>> 24) & 0xff,
      (embeddedV4Int >>> 16) & 0xff,
      (embeddedV4Int >>> 8) & 0xff,
      embeddedV4Int & 0xff,
    ].join(".");
    return isBlockedIp(embeddedV4);
  }
  void v4MappedPrefix;

  for (const [cidrBase, prefix] of IPV6_BLOCKED_CIDRS) {
    const shift = BigInt(128 - prefix);
    if ((ipBig >> shift) === (expandIpv6ToBigInt(cidrBase) >> shift)) {
      return true;
    }
  }

  return false;
}

export function normalizeAndValidateUrlSyntax(rawUrl: string): ValidatedUrlInfo {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new AppError("BAD_REQUEST", "Website URL is required.", 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError("BAD_REQUEST", "Invalid URL format.", 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      "SSRF_BLOCKED",
      "Only HTTP and HTTPS protocols are permitted.",
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      "SSRF_BLOCKED",
      "Credentials in URL are not permitted.",
      400
    );
  }

  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  if (parsed.port !== "" && parsed.port !== defaultPort) {
    throw new AppError(
      "SSRF_BLOCKED",
      "Non-standard ports are not permitted.",
      400
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hostname) {
    throw new AppError("BAD_REQUEST", "Hostname is required.", 400);
  }

  const bareHost = hostname.replace(/^\[|\]$/g, "");
  if (
    BLOCKED_HOSTNAMES.has(bareHost) ||
    bareHost.endsWith(".localhost") ||
    bareHost.endsWith(".local") ||
    bareHost.endsWith(".internal") ||
    bareHost.endsWith(".localdomain")
  ) {
    throw new AppError(
      "SSRF_BLOCKED",
      "Local and internal hostnames are blocked by SSRF policy.",
      400
    );
  }

  if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) {
    throw new AppError(
      "SSRF_BLOCKED",
      "Private, loopback, link-local, or reserved IP addresses are blocked by SSRF policy.",
      400
    );
  }

  // Normalize URL: clear fragment and default port
  parsed.hostname = hostname;
  parsed.port = "";
  parsed.hash = "";
  const normalizedUrl = parsed.toString().replace(/\/$/, "");

  return {
    url: normalizedUrl,
    hostname: bareHost,
    protocol: parsed.protocol,
    port: parsed.protocol === "https:" ? 443 : 80,
  };
}

export type DnsLookupFn = (hostname: string) => Promise<DnsAddressRecord[]>;

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
};

export async function validateTargetUrlWithDns(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup
): Promise<ValidatedTargetWithDns> {
  const info = normalizeAndValidateUrlSyntax(rawUrl);

  if (net.isIP(info.hostname) !== 0) {
    if (isBlockedIp(info.hostname)) {
      throw new AppError(
        "SSRF_BLOCKED",
        "Target IP address is blocked by SSRF policy.",
        400
      );
    }
    return {
      ...info,
      addresses: [
        { address: info.hostname, family: net.isIPv6(info.hostname) ? 6 : 4 },
      ],
    };
  }

  let addresses: DnsAddressRecord[];
  try {
    addresses = await lookupFn(info.hostname);
  } catch {
    throw new AppError(
      "BAD_REQUEST",
      "Domain DNS could not be resolved.",
      400
    );
  }

  if (addresses.length === 0) {
    throw new AppError("BAD_REQUEST", "Domain DNS returned no records.", 400);
  }

  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      throw new AppError(
        "SSRF_BLOCKED",
        "Target domain resolves to a restricted or private IP address.",
        400
      );
    }
  }

  return {
    ...info,
    addresses,
  };
}

export async function ssrfSafeFetchText(
  rawUrl: string,
  options: { timeoutMs?: number; maxBytes?: number; lookupFn?: DnsLookupFn } = {}
): Promise<{ statusCode: number; body: string }> {
  const timeoutMs = options.timeoutMs ?? 4000;
  const maxBytes = options.maxBytes ?? 65_536;
  const target = await validateTargetUrlWithDns(rawUrl, options.lookupFn);
  const pinned = target.addresses[0];
  if (!pinned) {
    throw new AppError("BAD_REQUEST", "No resolved IP address.", 400);
  }

  const parsed = new URL(target.url);
  const pathWithQuery = `${parsed.pathname}${parsed.search}`;

  return new Promise((resolve, reject) => {
    const onResponse = (res: http.IncomingMessage) => {
      const statusCode = res.statusCode ?? 0;
      if (statusCode >= 300 && statusCode < 400) {
        res.destroy();
        reject(
          new AppError(
            "BAD_REQUEST",
            "Redirects are not permitted during ownership verification.",
            400
          )
        );
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          res.destroy();
          reject(
            new AppError(
              "BAD_REQUEST",
              "Verification response exceeded maximum allowed size.",
              400
            )
          );
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        resolve({
          statusCode,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
      res.on("error", (err) => reject(err));
    };

    const req =
      target.protocol === "https:"
        ? https.request(
            {
              host: pinned.address,
              port: target.port,
              path: pathWithQuery,
              method: "GET",
              servername: target.hostname,
              headers: {
                Host: target.hostname,
                "User-Agent": "Aegis-Verification/1.0",
              },
              timeout: timeoutMs,
            },
            onResponse
          )
        : http.request(
            {
              host: pinned.address,
              port: target.port,
              path: pathWithQuery,
              method: "GET",
              headers: {
                Host: target.hostname,
                "User-Agent": "Aegis-Verification/1.0",
              },
              timeout: timeoutMs,
            },
            onResponse
          );

    req.on("timeout", () => {
      req.destroy(
        new AppError("BAD_REQUEST", "Verification request timed out.", 408)
      );
    });
    req.on("error", (err) => {
      if (err instanceof AppError) {
        reject(err);
      } else {
        reject(
          new AppError(
            "BAD_REQUEST",
            "Failed to connect to target for verification.",
            400
          )
        );
      }
    });
    req.end();
  });
}
