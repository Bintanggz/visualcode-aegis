import { afterEach, describe, expect, it, vi } from "vitest";
import { requireAuthEnv } from "@/lib/env";

vi.mock("next-auth", () => {
  return {
    default: vi.fn(() => ({
      handlers: { GET: vi.fn(), POST: vi.fn() },
      auth: vi.fn(),
      signIn: vi.fn(),
      signOut: vi.fn(),
    })),
  };
});

import * as authModule from "@/lib/auth";
import { GET as getMeHandler } from "@/app/api/auth/me/route";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Phase 1 Auth.js — Environment & Secret Hygiene", () => {
  it("throws clear error without leaking secrets when auth env vars are missing", () => {
    const fakeSecret = "super-secret-value-should-never-appear";
    expect(() =>
      requireAuthEnv({
        NODE_ENV: "test",
        AUTH_SECRET: fakeSecret,
      })
    ).toThrow(/Missing required authentication environment variables: AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET/);

    try {
      requireAuthEnv({
        NODE_ENV: "test",
        AUTH_SECRET: fakeSecret,
      });
    } catch (err) {
      expect((err as Error).message).not.toContain(fakeSecret);
    }
  });
});

describe("Phase 1 Auth.js — JWT Strategy & Callbacks", () => {
  it("configures Google provider, JWT strategy, and injects UUID into token.sub & session.user.id", async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL =
      "postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/aegis?sslmode=require";

    try {
      const config = authModule.buildAuthConfig({
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL,
        AUTH_SECRET: "a".repeat(32),
        AUTH_GOOGLE_ID: "google-client-id",
        AUTH_GOOGLE_SECRET: "google-client-secret",
      });

      expect(config.session?.strategy).toBe("jwt");
      expect(config.providers.length).toBe(1);

      const userUuid = "550e8400-e29b-41d4-a716-446655440000";
      const token = await config.callbacks!.jwt!({
        token: {},
        user: { id: userUuid, email: "dev@visualcode.dev" },
        account: null,
        trigger: "signIn",
      });

      expect(token?.sub).toBe(userUuid);

      const session = await config.callbacks!.session!({
        session: {
          user: {
            id: "",
            email: "dev@visualcode.dev",
            name: "Dev",
            emailVerified: null,
          },
          expires: new Date(Date.now() + 60_000).toISOString(),
        } as never,
        token: token!,
        user: undefined as never,
        newSession: undefined,
        trigger: "update",
      });

      expect(session.user?.id).toBe(userUuid);
    } finally {
      if (prevDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDbUrl;
      }
    }
  });
});

describe("Phase 1 Auth.js — Protected Access & Logout Behavior", () => {
  it("rejects unauthenticated access with 401 UNAUTHORIZED", async () => {
    await expect(authModule.requireUser(async () => null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      statusCode: 401,
    });

    vi.spyOn(authModule, "requireUser").mockRejectedValueOnce(
      new (await import("@/lib/errors")).AppError(
        "UNAUTHORIZED",
        "Authentication required.",
        401
      )
    );

    const res = await getMeHandler();
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("allows authenticated access and returns empty session after logout", async () => {
    const userUuid = "550e8400-e29b-41d4-a716-446655440000";
    const user = await authModule.requireUser(async () => ({
      user: {
        id: userUuid,
        email: "dev@visualcode.dev",
        name: "Dev",
        image: null,
      },
      expires: new Date(Date.now() + 60_000).toISOString(),
    }));

    expect(user.id).toBe(userUuid);

    vi.spyOn(authModule, "requireUser").mockResolvedValueOnce(user);
    const okRes = await getMeHandler();
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.user.id).toBe(userUuid);

    // After logout (session cleared -> null), access is denied again
    await expect(authModule.requireUser(async () => null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      statusCode: 401,
    });
  });
});
