import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Database } from "@/db";
import { monitoredSites } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  validateTargetUrlWithDns,
  type DnsLookupFn,
} from "@/lib/security/url-ssrf";

export const MAX_SITES_PER_USER = 10;

export const uuidSchema = z.string().uuid("Invalid website ID.");

export const createSiteSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "Website URL is required.")
    .max(2048, "URL is too long."),
  label: z
    .string()
    .trim()
    .max(80, "Label must be 80 characters or fewer.")
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
});

export const updateSiteSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(1, "Website URL cannot be empty.")
      .max(2048, "URL is too long.")
      .optional(),
    label: z
      .string()
      .trim()
      .max(80, "Label must be 80 characters or fewer.")
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.url !== undefined ||
      data.label !== undefined ||
      data.isActive !== undefined,
    { message: "At least one field must be provided to update." }
  );

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export interface SiteSummary {
  id: string;
  url: string;
  hostname: string;
  label: string | null;
  isActive: boolean;
  verificationStatus: "UNVERIFIED" | "PENDING" | "VERIFIED" | "EXPIRED";
  verificationMethod: "DNS_TXT" | "HTTP_WELL_KNOWN" | null;
  verifiedAt: Date | null;
  lastStatus: "UP" | "DEGRADED" | "DOWN" | "UNKNOWN";
  lastTlsState: "OK" | "WARN_14D" | "CRIT_3D" | "EXPIRED" | "ERROR" | "NONE";
  lastCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SiteDetail extends SiteSummary {
  hasActiveChallenge: boolean;
  verificationExpiresAt: Date | null;
}

export async function listUserSites(
  userId: string,
  options: { page?: number; pageSize?: number } = {},
  db: Database = getDb()
): Promise<{
  items: SiteSummary[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { page, pageSize } = paginationSchema.parse(options);
  const offset = (page - 1) * pageSize;

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: monitoredSites.id,
        url: monitoredSites.url,
        hostname: monitoredSites.hostname,
        label: monitoredSites.label,
        isActive: monitoredSites.isActive,
        verificationStatus: monitoredSites.verificationStatus,
        verificationMethod: monitoredSites.verificationMethod,
        verifiedAt: monitoredSites.verifiedAt,
        lastStatus: monitoredSites.lastStatus,
        lastTlsState: monitoredSites.lastTlsState,
        lastCheckedAt: monitoredSites.lastCheckedAt,
        createdAt: monitoredSites.createdAt,
        updatedAt: monitoredSites.updatedAt,
      })
      .from(monitoredSites)
      .where(eq(monitoredSites.userId, userId))
      .orderBy(desc(monitoredSites.createdAt))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(monitoredSites)
      .where(eq(monitoredSites.userId, userId)),
  ]);

  return {
    items,
    total: Number(totalRows[0]?.total ?? 0),
    page,
    pageSize,
  };
}

export async function getUserSite(
  userId: string,
  siteId: string,
  db: Database = getDb()
): Promise<SiteDetail> {
  const parsedId = uuidSchema.safeParse(siteId);
  if (!parsedId.success) {
    throw new AppError("BAD_REQUEST", "Invalid website ID.", 400);
  }

  const [site] = await db
    .select({
      id: monitoredSites.id,
      url: monitoredSites.url,
      hostname: monitoredSites.hostname,
      label: monitoredSites.label,
      isActive: monitoredSites.isActive,
      verificationStatus: monitoredSites.verificationStatus,
      verificationMethod: monitoredSites.verificationMethod,
      verificationTokenHash: monitoredSites.verificationTokenHash,
      verificationExpiresAt: monitoredSites.verificationExpiresAt,
      verifiedAt: monitoredSites.verifiedAt,
      lastStatus: monitoredSites.lastStatus,
      lastTlsState: monitoredSites.lastTlsState,
      lastCheckedAt: monitoredSites.lastCheckedAt,
      createdAt: monitoredSites.createdAt,
      updatedAt: monitoredSites.updatedAt,
    })
    .from(monitoredSites)
    .where(
      and(eq(monitoredSites.id, parsedId.data), eq(monitoredSites.userId, userId))
    )
    .limit(1);

  if (!site) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  const { verificationTokenHash, ...rest } = site;
  return {
    ...rest,
    hasActiveChallenge: Boolean(verificationTokenHash),
  };
}

export async function createUserSite(
  userId: string,
  rawInput: unknown,
  deps: { db?: Database; lookupFn?: DnsLookupFn } = {}
): Promise<SiteSummary> {
  const db = deps.db ?? getDb();
  const parsed = createSiteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "BAD_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid website input.",
      400
    );
  }

  const validated = await validateTargetUrlWithDns(
    parsed.data.url,
    deps.lookupFn
  );

  const [countRow] = await db
    .select({ total: count() })
    .from(monitoredSites)
    .where(eq(monitoredSites.userId, userId));

  if (Number(countRow?.total ?? 0) >= MAX_SITES_PER_USER) {
    throw new AppError(
      "BAD_REQUEST",
      `Maximum of ${MAX_SITES_PER_USER} monitored websites per account reached.`,
      400
    );
  }

  const [existing] = await db
    .select({ id: monitoredSites.id })
    .from(monitoredSites)
    .where(
      and(
        eq(monitoredSites.userId, userId),
        eq(monitoredSites.url, validated.url)
      )
    )
    .limit(1);

  if (existing) {
    throw new AppError(
      "BAD_REQUEST",
      "You are already monitoring this website URL.",
      400
    );
  }

  let created: SiteSummary | undefined;
  try {
    const [row] = await db
      .insert(monitoredSites)
      .values({
        userId,
        url: validated.url,
        hostname: validated.hostname,
        label: parsed.data.label ?? null,
      })
      .returning({
        id: monitoredSites.id,
        url: monitoredSites.url,
        hostname: monitoredSites.hostname,
        label: monitoredSites.label,
        isActive: monitoredSites.isActive,
        verificationStatus: monitoredSites.verificationStatus,
        verificationMethod: monitoredSites.verificationMethod,
        verifiedAt: monitoredSites.verifiedAt,
        lastStatus: monitoredSites.lastStatus,
        lastTlsState: monitoredSites.lastTlsState,
        lastCheckedAt: monitoredSites.lastCheckedAt,
        createdAt: monitoredSites.createdAt,
        updatedAt: monitoredSites.updatedAt,
      });
    created = row;
  } catch (err) {
    const pgErr = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
    const code = pgErr.code ?? pgErr.cause?.code;
    const msg = pgErr.message ?? pgErr.cause?.message ?? "";
    if (code === "P0001" && msg.includes("AEGIS_SITE_QUOTA_EXCEEDED")) {
      throw new AppError(
        "BAD_REQUEST",
        `Maximum of ${MAX_SITES_PER_USER} monitored websites per account reached.`,
        400
      );
    }
    throw err;
  }

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "Failed to create website.", 500);
  }

  logger.info("Website created", { userId, siteId: created.id, hostname: created.hostname });
  return created;
}

export async function updateUserSite(
  userId: string,
  siteId: string,
  rawInput: unknown,
  deps: { db?: Database; lookupFn?: DnsLookupFn } = {}
): Promise<SiteSummary> {
  const db = deps.db ?? getDb();
  const parsedId = uuidSchema.safeParse(siteId);
  if (!parsedId.success) {
    throw new AppError("BAD_REQUEST", "Invalid website ID.", 400);
  }

  const parsed = updateSiteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "BAD_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid update payload.",
      400
    );
  }

  const current = await getUserSite(userId, parsedId.data, db);

  let nextUrl = current.url;
  let nextHostname = current.hostname;
  let resetVerification = false;

  if (parsed.data.url !== undefined) {
    const validated = await validateTargetUrlWithDns(
      parsed.data.url,
      deps.lookupFn
    );
    if (validated.url !== current.url) {
      nextUrl = validated.url;
      nextHostname = validated.hostname;
      resetVerification = true;

      const [duplicate] = await db
        .select({ id: monitoredSites.id })
        .from(monitoredSites)
        .where(
          and(
            eq(monitoredSites.userId, userId),
            eq(monitoredSites.url, nextUrl)
          )
        )
        .limit(1);

      if (duplicate && duplicate.id !== current.id) {
        throw new AppError(
          "BAD_REQUEST",
          "Another monitored entry already uses this URL.",
          400
        );
      }
    }
  }

  const [updated] = await db
    .update(monitoredSites)
    .set({
      url: nextUrl,
      hostname: nextHostname,
      label: parsed.data.label !== undefined ? parsed.data.label : current.label,
      isActive:
        parsed.data.isActive !== undefined
          ? parsed.data.isActive
          : current.isActive,
      ...(resetVerification
        ? {
            verificationStatus: "UNVERIFIED" as const,
            verificationMethod: null,
            verificationTokenHash: null,
            verificationExpiresAt: null,
            verifiedAt: null,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(
      and(eq(monitoredSites.id, current.id), eq(monitoredSites.userId, userId))
    )
    .returning({
      id: monitoredSites.id,
      url: monitoredSites.url,
      hostname: monitoredSites.hostname,
      label: monitoredSites.label,
      isActive: monitoredSites.isActive,
      verificationStatus: monitoredSites.verificationStatus,
      verificationMethod: monitoredSites.verificationMethod,
      verifiedAt: monitoredSites.verifiedAt,
      lastStatus: monitoredSites.lastStatus,
      lastTlsState: monitoredSites.lastTlsState,
      lastCheckedAt: monitoredSites.lastCheckedAt,
      createdAt: monitoredSites.createdAt,
      updatedAt: monitoredSites.updatedAt,
    });

  if (!updated) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  logger.info("Website updated", {
    userId,
    siteId: updated.id,
    resetVerification,
  });
  return updated;
}

export async function deleteUserSite(
  userId: string,
  siteId: string,
  db: Database = getDb()
): Promise<{ id: string }> {
  const parsedId = uuidSchema.safeParse(siteId);
  if (!parsedId.success) {
    throw new AppError("BAD_REQUEST", "Invalid website ID.", 400);
  }

  const [deleted] = await db
    .delete(monitoredSites)
    .where(
      and(eq(monitoredSites.id, parsedId.data), eq(monitoredSites.userId, userId))
    )
    .returning({ id: monitoredSites.id });

  if (!deleted) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  logger.info("Website deleted", { userId, siteId: deleted.id });
  return deleted;
}
