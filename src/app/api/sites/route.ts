import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createUserSite, listUserSites } from "@/lib/sites/service";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const result = await listUserSites(user.id, {
      page: Number(searchParams.get("page") ?? 1),
      pageSize: Number(searchParams.get("pageSize") ?? 20),
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to list websites", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json().catch(() => null);
    const site = await createUserSite(user.id, body);
    return NextResponse.json({ site }, { status: 201 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to create website", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
