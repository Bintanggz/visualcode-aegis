import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  deleteUserSite,
  getUserSite,
  updateUserSite,
} from "@/lib/sites/service";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const site = await getUserSite(user.id, id);
    return NextResponse.json({ site }, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to fetch website detail", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const site = await updateUserSite(user.id, id, body);
    return NextResponse.json({ site }, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to update website", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const deleted = await deleteUserSite(user.id, id);
    return NextResponse.json({ deleted }, { status: 200 });
  } catch (error) {
    const formatted = toErrorResponse(error);
    if (formatted.status >= 500) {
      logger.error("Failed to delete website", { error });
    }
    return NextResponse.json(formatted.body, { status: formatted.status });
  }
}
