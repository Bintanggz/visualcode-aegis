import { sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import { rateLimits } from "@/db/schema";
import { AppError } from "@/lib/errors";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  db: Database = getDb()
): Promise<RateLimitResult> {
  if (limit <= 0 || windowSeconds <= 0) {
    throw new AppError("BAD_REQUEST", "Invalid rate limit configuration.", 400);
  }

  const now = new Date();
  const nextExpiry = new Date(now.getTime() + windowSeconds * 1000);

  const rows = await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      windowExpiresAt: nextExpiry,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowExpiresAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowExpiresAt: sql`CASE WHEN ${rateLimits.windowExpiresAt} <= ${now} THEN ${nextExpiry} ELSE ${rateLimits.windowExpiresAt} END`,
      },
    })
    .returning({
      count: rateLimits.count,
      windowExpiresAt: rateLimits.windowExpiresAt,
    });

  const record = rows[0];
  if (!record) {
    throw new AppError("INTERNAL_ERROR", "Rate limit check failed.", 500);
  }

  return {
    allowed: record.count <= limit,
    remaining: Math.max(0, limit - record.count),
    resetAt: record.windowExpiresAt,
  };
}

export async function assertRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  db?: Database
): Promise<RateLimitResult> {
  const result = await checkRateLimit(key, limit, windowSeconds, db);
  if (!result.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please try again later.",
      429
    );
  }
  return result;
}
