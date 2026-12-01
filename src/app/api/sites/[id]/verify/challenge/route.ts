import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { uuidSchema } from "@/lib/sites/service";
import { generateVerificationChallenge } from "@/lib/sites/verification";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const siteId = uuidSchema.parse(id);
    const body = (await request.json().catch(() => null)) as {
      method?: unknown;
    } | null;
    const challenge = await generateVerificationChallenge(
      user.id,
      siteId,
      body?.method
    );
    return NextResponse.json({ challenge }, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to generate verification challenge", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
