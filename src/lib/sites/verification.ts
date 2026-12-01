import crypto from "node:crypto";
import dns from "node:dns/promises";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Database } from "@/db";
import { monitoredSites } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { assertRateLimit } from "@/lib/security/rate-limit";
import { ssrfSafeFetchText } from "@/lib/security/url-ssrf";

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export const verificationMethodSchema = z.enum(["DNS_TXT", "HTTP_WELL_KNOWN"]);
export type VerificationMethod = z.infer<typeof verificationMethodSchema>;

export type ResolveTxtFn = (hostname: string) => Promise<string[][]>;
export type FetchTextFn = (
  url: string
) => Promise<{ statusCode: number; body: string }>;

export function hashVerificationToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function timingSafeHexDigestMatch(
  expectedHex: string,
  candidateToken: string
): boolean {
  const candidateHex = hashVerificationToken(candidateToken);
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const candidateBuf = Buffer.from(candidateHex, "utf8");
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

export async function generateVerificationChallenge(
  userId: string,
  siteId: string,
  rawMethod: unknown,
  deps: { db?: Database; now?: Date; skipRateLimit?: boolean } = {}
): Promise<{
  siteId: string;
  method: VerificationMethod;
  token: string;
  expiresAt: Date;
  instruction: string;
}> {
  const db = deps.db ?? getDb();
  const parsedMethod = verificationMethodSchema.safeParse(rawMethod);
  if (!parsedMethod.success) {
    throw new AppError("BAD_REQUEST", "Invalid verification method.", 400);
  }

  if (!deps.skipRateLimit) {
    await assertRateLimit(`verify-challenge:${userId}`, 10, 600, db);
  }

  const [site] = await db
    .select({
      id: monitoredSites.id,
      url: monitoredSites.url,
      hostname: monitoredSites.hostname,
    })
    .from(monitoredSites)
    .where(and(eq(monitoredSites.id, siteId), eq(monitoredSites.userId, userId)))
    .limit(1);

  if (!site) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  const now = deps.now ?? new Date();
  const expiresAt = new Date(now.getTime() + VERIFICATION_TOKEN_TTL_MS);
  const token = `aegis-verify-${crypto.randomBytes(16).toString("hex")}`;
  const tokenHash = hashVerificationToken(token);

  await db
    .update(monitoredSites)
    .set({
      verificationStatus: "PENDING",
      verificationMethod: parsedMethod.data,
      verificationTokenHash: tokenHash,
      verificationExpiresAt: expiresAt,
      verifiedAt: null,
      updatedAt: now,
    })
    .where(and(eq(monitoredSites.id, site.id), eq(monitoredSites.userId, userId)));

  const instruction =
    parsedMethod.data === "DNS_TXT"
      ? `Add a TXT record for _aegis-verify.${site.hostname} with value: aegis-site-verification=${token}`
      : `Host a UTF-8 text file at ${site.url}/.well-known/aegis-verification.txt containing: ${token}`;

  logger.info("Verification challenge generated", {
    userId,
    siteId: site.id,
    method: parsedMethod.data,
  });

  return {
    siteId: site.id,
    method: parsedMethod.data,
    token,
    expiresAt,
    instruction,
  };
}

export async function verifySiteOwnership(
  userId: string,
  siteId: string,
  deps: {
    db?: Database;
    now?: Date;
    resolveTxtFn?: ResolveTxtFn;
    fetchTextFn?: FetchTextFn;
    skipRateLimit?: boolean;
  } = {}
): Promise<{ verified: true; verifiedAt: Date; method: VerificationMethod }> {
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();

  if (!deps.skipRateLimit) {
    await assertRateLimit(`verify-attempt:${siteId}:${userId}`, 5, 600, db);
  }

  const [site] = await db
    .select({
      id: monitoredSites.id,
      url: monitoredSites.url,
      hostname: monitoredSites.hostname,
      verificationStatus: monitoredSites.verificationStatus,
      verificationMethod: monitoredSites.verificationMethod,
      verificationTokenHash: monitoredSites.verificationTokenHash,
      verificationExpiresAt: monitoredSites.verificationExpiresAt,
    })
    .from(monitoredSites)
    .where(and(eq(monitoredSites.id, siteId), eq(monitoredSites.userId, userId)))
    .limit(1);

  if (!site) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  if (site.verificationStatus === "VERIFIED") {
    throw new AppError("BAD_REQUEST", "Website is already verified.", 400);
  }

  if (!site.verificationTokenHash || !site.verificationMethod) {
    throw new AppError(
      "BAD_REQUEST",
      "No active verification challenge. Generate a verification token first.",
      400
    );
  }

  if (
    !site.verificationExpiresAt ||
    site.verificationExpiresAt.getTime() <= now.getTime()
  ) {
    await db
      .update(monitoredSites)
      .set({
        verificationStatus: "EXPIRED",
        verificationTokenHash: null,
        updatedAt: now,
      })
      .where(
        and(eq(monitoredSites.id, site.id), eq(monitoredSites.userId, userId))
      );

    throw new AppError(
      "BAD_REQUEST",
      "Verification token has expired. Generate a new token.",
      400
    );
  }

  const expectedHash = site.verificationTokenHash;
  let matched = false;

  if (site.verificationMethod === "DNS_TXT") {
    const resolveTxt = deps.resolveTxtFn ?? dns.resolveTxt;
    const prefix = "aegis-site-verification=";

    const hostsToCheck = [`_aegis-verify.${site.hostname}`, site.hostname];
    for (const host of hostsToCheck) {
      try {
        const records = await resolveTxt(host);
        for (const chunks of records) {
          const joined = chunks.join("").trim();
          const candidateToken = joined.startsWith(prefix)
            ? joined.slice(prefix.length).trim()
            : joined;
          if (timingSafeHexDigestMatch(expectedHash, candidateToken)) {
            matched = true;
            break;
          }
        }
        if (matched) break;
      } catch {
        // Continue checking fallback host
      }
    }
  } else {
    const fetchText = deps.fetchTextFn ?? ((url) => ssrfSafeFetchText(url));
    const wellKnownUrl = `${site.url}/.well-known/aegis-verification.txt`;
    const res = await fetchText(wellKnownUrl);
    if (res.statusCode === 200) {
      const lines = res.body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      for (const line of lines) {
        if (timingSafeHexDigestMatch(expectedHash, line)) {
          matched = true;
          break;
        }
      }
    }
  }

  if (!matched) {
    logger.warn("Ownership verification failed", {
      userId,
      siteId: site.id,
      method: site.verificationMethod,
    });
    throw new AppError(
      "BAD_REQUEST",
      "Verification token could not be confirmed at the target.",
      400
    );
  }

  await db
    .update(monitoredSites)
    .set({
      verificationStatus: "VERIFIED",
      verifiedAt: now,
      verificationTokenHash: null,
      verificationExpiresAt: null,
      updatedAt: now,
    })
    .where(and(eq(monitoredSites.id, site.id), eq(monitoredSites.userId, userId)));

  logger.info("Website ownership verified", {
    userId,
    siteId: site.id,
    method: site.verificationMethod,
  });

  return {
    verified: true,
    verifiedAt: now,
    method: site.verificationMethod,
  };
}
