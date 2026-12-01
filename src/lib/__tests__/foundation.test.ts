import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { parseServerEnv, requireDatabaseUrl } from "@/lib/env";
import { AppError, toErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";

describe("Phase 0 foundation", () => {
  it("parses valid minimal environment variables", () => {
    const env = parseServerEnv({ NODE_ENV: "test" });
    expect(env.NODE_ENV).toBe("test");
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("rejects invalid DATABASE_URL format", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "test",
        DATABASE_URL: "not-a-valid-url",
      })
    ).toThrow(/Invalid environment configuration/);
  });

  it("requires DATABASE_URL when initializing DB", () => {
    expect(() => requireDatabaseUrl({ NODE_ENV: "test" })).toThrow(
      /DATABASE_URL is required/
    );
    expect(() => getDb()).toThrow(/DATABASE_URL is required/);
  });

  it("formats AppError and hides unexpected error details", () => {
    const appErr = new AppError("SSRF_BLOCKED", "Private IP blocked", 400);
    expect(toErrorResponse(appErr)).toEqual({
      status: 400,
      body: {
        error: {
          code: "SSRF_BLOCKED",
          message: "Private IP blocked",
        },
      },
    });

    const unknownErr = toErrorResponse(new Error("db connection string leaked"));
    expect(unknownErr).toEqual({
      status: 500,
      body: {
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred.",
        },
      },
    });
  });

  it("redacts sensitive keys in structured logs", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logger.info("test event", {
      token: "secret-token",
      apiKey: "gemini-key",
      target: "example.com",
    });

    expect(spy).toHaveBeenCalledOnce();
    const logged = JSON.parse(spy.mock.calls[0]?.[0] as string);
    expect(logged.context.token).toBe("[REDACTED]");
    expect(logged.context.apiKey).toBe("[REDACTED]");
    expect(logged.context.target).toBe("example.com");
    spy.mockRestore();
  });
});
