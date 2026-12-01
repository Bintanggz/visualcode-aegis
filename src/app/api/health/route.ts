import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

export async function GET() {
  try {
    const env = getServerEnv();
    return NextResponse.json(
      {
        status: "ok",
        environment: env.NODE_ENV,
        databaseConfigured: Boolean(env.DATABASE_URL),
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error("Health check failed", { error });
    const formatted = toErrorResponse(error);
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
