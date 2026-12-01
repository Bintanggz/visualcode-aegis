import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { uuidSchema } from "@/lib/sites/service";
import { verifySiteOwnership } from "@/lib/sites/verification";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const siteId = uuidSchema.parse(id);
    const result = await verifySiteOwnership(user.id, siteId);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to verify website ownership", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
