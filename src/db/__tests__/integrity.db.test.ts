import { EventEmitter } from "node:events";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import {
  accounts,
  monitoredSites,
  notifications,
  scanFindings,
  scans,
  telegramConnections,
  users,
} from "@/db/schema";
import {
  createUserSite,
  deleteUserSite,
  getUserSite,
  listUserSites,
  updateUserSite,
} from "@/lib/sites/service";
import {
  generateVerificationChallenge,
  hashVerificationToken,
  verifySiteOwnership,
} from "@/lib/sites/verification";
import { executeScan } from "@/lib/scanner/engine";
import {
  cancelScan,
  createQueuedScan,
  transitionScanStatus,
} from "@/lib/scanner/lifecycle";
import { httpScannerModule } from "@/lib/scanner/modules/http";
import { ScannerRegistry } from "@/lib/scanner/registry";

const db = getDb();
const createdUserIds: string[] = [];

async function expectPgFkViolation(fn: () => Promise<unknown>) {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeDefined();
  const errObj = caught as { code?: string; cause?: { code?: string } };
  const pgCode = errObj.code ?? errObj.cause?.code;
  expect(pgCode).toBe("23503");
}

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
});

describe("Neon PostgreSQL — Real Composite FK & Cascade/Set-Null Integrity", () => {
  it("enforces positive relations, rejects cross-tenant combinations, and handles SET NULL + CASCADE", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);

    const [userA, userB] = await db
      .insert(users)
      .values([
        { email: `aegis-test-a-${suffix}@example.com`, name: "User A" },
        { email: `aegis-test-b-${suffix}@example.com`, name: "User B" },
      ])
      .returning();

    expect(userA?.id).toBeDefined();
    expect(userB?.id).toBeDefined();
    createdUserIds.push(userA!.id, userB!.id);

    const [siteA1, siteA2, siteB1] = await db
      .insert(monitoredSites)
      .values([
        {
          userId: userA!.id,
          url: `https://a1-${suffix}.example.com`,
          hostname: `a1-${suffix}.example.com`,
        },
        {
          userId: userA!.id,
          url: `https://a2-${suffix}.example.com`,
          hostname: `a2-${suffix}.example.com`,
        },
        {
          userId: userB!.id,
          url: `https://b1-${suffix}.example.com`,
          hostname: `b1-${suffix}.example.com`,
        },
      ])
      .returning();

    // NEGATIVE 1: scans cannot reference a site owned by another user
    await expectPgFkViolation(() =>
      db.insert(scans).values({
        siteId: siteA1!.id,
        userId: userB!.id,
        trigger: "MANUAL",
        status: "UP",
        headersHash: "hash-invalid",
        headersJson: {},
      })
    );

    // POSITIVE 1: valid scan for siteA1 owned by userA
    const [scanA1] = await db
      .insert(scans)
      .values({
        siteId: siteA1!.id,
        userId: userA!.id,
        trigger: "MANUAL",
        status: "UP",
        httpStatus: 200,
        latencyMs: 120,
        headersScore: 90,
        headersGrade: "A",
        headersHash: "hash-a1",
        headersJson: {},
      })
      .returning();

    // NEGATIVE 2, 3, 4 in parallel: scan_findings & notifications cross-tenant/cross-site checks
    await Promise.all([
      expectPgFkViolation(() =>
        db.insert(scanFindings).values({
          scanId: scanA1!.id,
          siteId: siteB1!.id,
          userId: userA!.id,
          source: "SCANNER",
          severity: "LOW",
          category: "HEADERS",
          title: "Cross-site finding",
          description: "Must be rejected by PostgreSQL",
        })
      ),
      expectPgFkViolation(() =>
        db.insert(scanFindings).values({
          scanId: scanA1!.id,
          siteId: siteA1!.id,
          userId: userB!.id,
          source: "SCANNER",
          severity: "LOW",
          category: "HEADERS",
          title: "Cross-user finding",
          description: "Must be rejected by PostgreSQL",
        })
      ),
      expectPgFkViolation(() =>
        db.insert(notifications).values({
          userId: userB!.id,
          siteId: siteA1!.id,
          scanId: scanA1!.id,
          severity: "HIGH",
          message: "Cross-user notification",
          status: "SENT",
        })
      ),
      expectPgFkViolation(() =>
        db.insert(notifications).values({
          userId: userA!.id,
          siteId: siteA2!.id,
          scanId: scanA1!.id,
          severity: "HIGH",
          message: "Cross-site same-user notification",
          status: "SENT",
        })
      ),
    ]);

    // POSITIVE 2: valid finding, telegram connection, and notification in parallel
    const [[findingA1], [tgA], [notifA1]] = await Promise.all([
      db
        .insert(scanFindings)
        .values({
          scanId: scanA1!.id,
          siteId: siteA1!.id,
          userId: userA!.id,
          source: "SCANNER",
          severity: "MEDIUM",
          category: "HEADERS",
          title: "Missing CSP",
          description: "Content-Security-Policy header not present",
        })
        .returning(),
      db
        .insert(telegramConnections)
        .values({
          userId: userA!.id,
          chatId: `chat-${suffix}`,
          username: "test_user_a",
        })
        .returning(),
      db
        .insert(notifications)
        .values({
          userId: userA!.id,
          siteId: siteA1!.id,
          scanId: scanA1!.id,
          severity: "MEDIUM",
          message: "Header warning",
          status: "SENT",
        })
        .returning(),
    ]);

    expect(findingA1?.id).toBeDefined();
    expect(tgA?.id).toBeDefined();
    expect(notifA1?.scanId).toBe(scanA1!.id);

    // POSITIVE 3: deleting scanA1 cascades scan_findings and sets ONLY notifications.scan_id = NULL
    await db.delete(scans).where(eq(scans.id, scanA1!.id));

    const remainingFindings = await db
      .select()
      .from(scanFindings)
      .where(eq(scanFindings.id, findingA1!.id));
    expect(remainingFindings.length).toBe(0);

    const [survivingNotif] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notifA1!.id));
    expect(survivingNotif).toBeDefined();
    expect(survivingNotif?.scanId).toBeNull();
    expect(survivingNotif?.siteId).toBe(siteA1!.id);
    expect(survivingNotif?.userId).toBe(userA!.id);

    // POSITIVE 4: deleting userA cascades monitored_sites, telegram_connections, and notifications
    await db.delete(users).where(eq(users.id, userA!.id));

    const [remainingSites, remainingTg, remainingNotifs] = await Promise.all([
      db
        .select()
        .from(monitoredSites)
        .where(eq(monitoredSites.userId, userA!.id)),
      db
        .select()
        .from(telegramConnections)
        .where(eq(telegramConnections.userId, userA!.id)),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, userA!.id)),
    ]);

    expect(remainingSites.length).toBe(0);
    expect(remainingTg.length).toBe(0);
    expect(remainingNotifs.length).toBe(0);
  }, 60_000);

  it("persists Google OAuth user & account via DrizzleAdapter without duplicating on repeat lookup", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const adapter = DrizzleAdapter(db, {
      usersTable: users,
      accountsTable: accounts,
    });

    const createdUser = await adapter.createUser!({
      id: crypto.randomUUID(),
      email: `oauth-${suffix}@example.com`,
      name: "OAuth Test User",
      image: null,
      emailVerified: new Date(),
    });

    expect(createdUser.id).toBeDefined();
    createdUserIds.push(createdUser.id);

    const providerAccountId = `google-sub-${suffix}`;
    await adapter.linkAccount!({
      userId: createdUser.id,
      type: "oauth",
      provider: "google",
      providerAccountId,
      access_token: "redacted-test-token",
      token_type: "bearer",
      scope: "openid email profile",
    });

    const resolvedUser = await adapter.getUserByAccount!({
      provider: "google",
      providerAccountId,
    });

    expect(resolvedUser).not.toBeNull();
    expect(resolvedUser?.id).toBe(createdUser.id);
    expect(resolvedUser?.email).toBe(`oauth-${suffix}@example.com`);

    const allUsersWithEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, `oauth-${suffix}@example.com`));
    expect(allUsersWithEmail.length).toBe(1);
  }, 30_000);

  it("enforces Phase 2 website CRUD, user isolation, and ownership verification lifecycle on Neon", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const [ownerA, ownerB] = await db
      .insert(users)
      .values([
        { email: `p2-a-${suffix}@example.com`, name: "Owner A" },
        { email: `p2-b-${suffix}@example.com`, name: "Owner B" },
      ])
      .returning();

    createdUserIds.push(ownerA!.id, ownerB!.id);

    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];

    // 1. Create website for Owner A
    const created = await createUserSite(
      ownerA!.id,
      { url: `https://site-${suffix}.example.com`, label: "Main App" },
      { db, lookupFn: publicDns }
    );
    expect(created.verificationStatus).toBe("UNVERIFIED");

    // 2. Owner isolation: Owner B cannot list, read, update, delete, or verify Owner A's site
    const bList = await listUserSites(ownerB!.id, {}, db);
    expect(bList.items.length).toBe(0);

    await expect(getUserSite(ownerB!.id, created.id, db)).rejects.toMatchObject({
      code: "NOT_FOUND",
      statusCode: 404,
    });
    await expect(
      updateUserSite(ownerB!.id, created.id, { label: "Hijack" }, { db })
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
    await expect(
      generateVerificationChallenge(ownerB!.id, created.id, "DNS_TXT", {
        db,
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
    await expect(
      verifySiteOwnership(ownerB!.id, created.id, { db, skipRateLimit: true })
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
    await expect(
      deleteUserSite(ownerB!.id, created.id, db)
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });

    // 3. Verification challenge + expired token rejection
    const challenge = await generateVerificationChallenge(
      ownerA!.id,
      created.id,
      "DNS_TXT",
      { db, skipRateLimit: true }
    );
    expect(challenge.token).toMatch(/^aegis-verify-[a-f0-9]{32}$/);

    // Regression: DB stores only SHA-256 hash, never plaintext token, and getUserSite omits token
    const [rawSiteRow] = await db
      .select({ tokenHash: monitoredSites.verificationTokenHash })
      .from(monitoredSites)
      .where(eq(monitoredSites.id, created.id));
    expect(rawSiteRow?.tokenHash).toBe(hashVerificationToken(challenge.token));
    expect(rawSiteRow?.tokenHash).not.toBe(challenge.token);

    const detailView = await getUserSite(ownerA!.id, created.id, db);
    expect(detailView.hasActiveChallenge).toBe(true);
    expect(JSON.stringify(detailView)).not.toContain(challenge.token);

    await expect(
      verifySiteOwnership(ownerA!.id, created.id, {
        db,
        now: new Date(challenge.expiresAt.getTime() + 1000),
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", statusCode: 400 });

    const expiredSite = await getUserSite(ownerA!.id, created.id, db);
    expect(expiredSite.verificationStatus).toBe("EXPIRED");

    // 4. Fresh HTTP_WELL_KNOWN challenge: invalid token fails, valid token verifies
    const httpChallenge = await generateVerificationChallenge(
      ownerA!.id,
      created.id,
      "HTTP_WELL_KNOWN",
      { db, skipRateLimit: true }
    );

    await expect(
      verifySiteOwnership(ownerA!.id, created.id, {
        db,
        skipRateLimit: true,
        fetchTextFn: async () => ({ statusCode: 200, body: "wrong-token" }),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", statusCode: 400 });

    const verified = await verifySiteOwnership(ownerA!.id, created.id, {
      db,
      skipRateLimit: true,
      fetchTextFn: async () => ({
        statusCode: 200,
        body: httpChallenge.token,
      }),
    });
    expect(verified.verified).toBe(true);

    // 5. Updating URL resets verificationStatus back to UNVERIFIED
    const updated = await updateUserSite(
      ownerA!.id,
      created.id,
      { url: `https://new-${suffix}.example.com`, label: "Renamed App" },
      { db, lookupFn: publicDns }
    );
    expect(updated.label).toBe("Renamed App");
    expect(updated.verificationStatus).toBe("UNVERIFIED");

    // 6. Delete website succeeds for Owner A
    await deleteUserSite(ownerA!.id, created.id, db);
    await expect(getUserSite(ownerA!.id, created.id, db)).rejects.toMatchObject({
      code: "NOT_FOUND",
      statusCode: 404,
    });
  }, 60_000);

  it("enforces MAX_SITES_PER_USER = 10 atomically under 12 parallel createUserSite requests", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const [quotaUser] = await db
      .insert(users)
      .values({ email: `quota-${suffix}@example.com`, name: "Quota User" })
      .returning();

    createdUserIds.push(quotaUser!.id);
    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, idx) =>
        createUserSite(
          quotaUser!.id,
          { url: `https://q${idx + 1}-${suffix}.example.com` },
          { db, lookupFn: publicDns }
        )
      )
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled.length).toBe(10);
    expect(rejected.length).toBe(2);

    const persisted = await db
      .select({ id: monitoredSites.id })
      .from(monitoredSites)
      .where(eq(monitoredSites.userId, quotaUser!.id));
    expect(persisted.length).toBe(10);
  }, 60_000);

  it("enforces Phase 3A scan verification guard, cross-user rejection, concurrency limits, and lifecycle persistence on Neon", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const [userA, userB] = await db
      .insert(users)
      .values([
        { email: `p3a-a-${suffix}@example.com`, name: "Scan User A" },
        { email: `p3a-b-${suffix}@example.com`, name: "Scan User B" },
      ])
      .returning();

    createdUserIds.push(userA!.id, userB!.id);

    const [unverifiedSite, verifiedSite1, verifiedSite2, verifiedSite3] = await db
      .insert(monitoredSites)
      .values([
        {
          userId: userA!.id,
          url: `https://unverified-${suffix}.example.com`,
          hostname: `unverified-${suffix}.example.com`,
          verificationStatus: "UNVERIFIED",
        },
        {
          userId: userA!.id,
          url: `https://v1-${suffix}.example.com`,
          hostname: `v1-${suffix}.example.com`,
          verificationStatus: "VERIFIED",
          verifiedAt: new Date(),
        },
        {
          userId: userA!.id,
          url: `https://v2-${suffix}.example.com`,
          hostname: `v2-${suffix}.example.com`,
          verificationStatus: "VERIFIED",
          verifiedAt: new Date(),
        },
        {
          userId: userA!.id,
          url: `https://v3-${suffix}.example.com`,
          hostname: `v3-${suffix}.example.com`,
          verificationStatus: "VERIFIED",
          verifiedAt: new Date(),
        },
      ])
      .returning();

    // 1. Unverified website must be rejected
    await expect(
      createQueuedScan(userA!.id, unverifiedSite!.id, "MANUAL", {
        db,
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    // 2. Cross-user scan must be rejected
    await expect(
      createQueuedScan(userB!.id, verifiedSite1!.id, "MANUAL", {
        db,
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });

    // 3. Concurrency limits: max 1 active per site, max 2 active per user
    const scan1 = await createQueuedScan(userA!.id, verifiedSite1!.id, "MANUAL", {
      db,
      skipRateLimit: true,
    });
    expect(scan1.lifecycleStatus).toBe("QUEUED");

    await expect(
      createQueuedScan(userA!.id, verifiedSite1!.id, "MANUAL", {
        db,
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "RATE_LIMITED", statusCode: 429 });

    const scan2 = await createQueuedScan(userA!.id, verifiedSite2!.id, "MANUAL", {
      db,
      skipRateLimit: true,
    });

    await expect(
      createQueuedScan(userA!.id, verifiedSite3!.id, "MANUAL", {
        db,
        skipRateLimit: true,
      })
    ).rejects.toMatchObject({ code: "RATE_LIMITED", statusCode: 429 });

    // 4. Cancel scan2 -> CANCELLED, and verify terminal transition fails
    const cancelled = await cancelScan(userA!.id, scan2.scanId, db);
    expect(cancelled.lifecycleStatus).toBe("CANCELLED");

    await expect(
      transitionScanStatus(userA!.id, scan2.scanId, "RUNNING", {}, db)
    ).rejects.toMatchObject({ code: "BAD_REQUEST", statusCode: 400 });

    // 5. Execute scan1 with mock module & SSRF-safe DNS -> COMPLETED + findings persisted
    const registry = new ScannerRegistry();
    registry.register({
      id: "http",
      name: "Mock Foundation Module",
      run: async () => ({
        moduleId: "http",
        ok: true,
        metrics: { siteStatus: "UP", httpStatus: 200, latencyMs: 42 },
        findings: [
          {
            source: "SCANNER",
            severity: "INFO",
            category: "HTTP",
            title: "Foundation probe recorded",
            description: "Mock module execution succeeded.",
          },
        ],
      }),
    });

    const outcome = await executeScan(
      userA!.id,
      verifiedSite1!.id,
      scan1.scanId,
      scan1.url,
      registry,
      {
        db,
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      }
    );

    expect(outcome.lifecycleStatus).toBe("COMPLETED");
    expect(outcome.siteStatus).toBe("UP");
    expect(outcome.findingsCount).toBe(1);

    const [persistedScan] = await db
      .select()
      .from(scans)
      .where(eq(scans.id, scan1.scanId));
    expect(persistedScan?.lifecycleStatus).toBe("COMPLETED");
    expect(persistedScan?.httpStatus).toBe(200);

    const persistedFindings = await db
      .select()
      .from(scanFindings)
      .where(eq(scanFindings.scanId, scan1.scanId));
    expect(persistedFindings.length).toBe(1);

    // 6. Execute real httpScannerModule via executeScan against mocked HTTP transport
    const httpScan = await createQueuedScan(userA!.id, verifiedSite2!.id, "MANUAL", {
      db,
      skipRateLimit: true,
    });
    const httpRegistry = new ScannerRegistry().register(httpScannerModule);

    const mockHttpTransport = (
      _protocol: "http:" | "https:",
      _opts: unknown,
      cb: (res: import("node:http").IncomingMessage) => void
    ) => {
      const req = new EventEmitter() as import("node:http").ClientRequest;
      req.end = () => {
        const res = new EventEmitter() as import("node:http").IncomingMessage;
        res.statusCode = 200;
        res.headers = {
          "content-type": "text/html; charset=utf-8",
          "content-length": "2",
        };
        res.destroy = () => res;
        cb(res);
        res.emit("data", Buffer.from("ok"));
        res.emit("end");
        return req;
      };
      req.destroy = () => req;
      return req;
    };

    const httpOutcome = await executeScan(
      userA!.id,
      verifiedSite2!.id,
      httpScan.scanId,
      httpScan.url,
      httpRegistry,
      {
        db,
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        probeRequestFn: mockHttpTransport,
      }
    );

    expect(httpOutcome.lifecycleStatus).toBe("COMPLETED");
    expect(httpOutcome.siteStatus).toBe("UP");
    expect(httpOutcome.findingsCount).toBeGreaterThanOrEqual(1);
  }, 60_000);
});
