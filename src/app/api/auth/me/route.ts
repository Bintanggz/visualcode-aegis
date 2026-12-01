import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await requireUser();
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to resolve authenticated user", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
