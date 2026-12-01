import { z } from "zod";

const optionalNonEmpty = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: optionalNonEmpty.pipe(
      z.string().url("DATABASE_URL must be a valid PostgreSQL connection URL").optional()
    ),
    AUTH_SECRET: optionalNonEmpty.pipe(
      z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional()
    ),
    AUTH_GITHUB_ID: optionalNonEmpty,
    AUTH_GITHUB_SECRET: optionalNonEmpty,
    AUTH_GOOGLE_ID: optionalNonEmpty,
    AUTH_GOOGLE_SECRET: optionalNonEmpty,
    TELEGRAM_BOT_TOKEN: optionalNonEmpty,
    TELEGRAM_WEBHOOK_SECRET: optionalNonEmpty.pipe(
      z.string().min(16, "TELEGRAM_WEBHOOK_SECRET must be at least 16 characters").optional()
    ),
    GEMINI_API_KEY: optionalNonEmpty,
    CRON_SECRET: optionalNonEmpty.pipe(
      z.string().min(16, "CRON_SECRET must be at least 16 characters").optional()
    ),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.AUTH_GITHUB_ID) !== Boolean(env.AUTH_GITHUB_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["AUTH_GITHUB_ID"],
        message: "AUTH_GITHUB_ID and AUTH_GITHUB_SECRET must both be set together.",
      });
    }
    if (Boolean(env.AUTH_GOOGLE_ID) !== Boolean(env.AUTH_GOOGLE_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["AUTH_GOOGLE_ID"],
        message: "AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET must both be set together.",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(rawEnv: NodeJS.ProcessEnv): ServerEnv {
  const parsed = serverEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

export function getServerEnv(): ServerEnv {
  return parseServerEnv(process.env);
}

export function requireDatabaseUrl(rawEnv: NodeJS.ProcessEnv = process.env): string {
  const env = parseServerEnv(rawEnv);
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to initialize the database client.");
  }
  return env.DATABASE_URL;
}

export interface RequiredAuthEnv {
  authSecret: string;
  googleClientId: string;
  googleClientSecret: string;
}

export function requireAuthEnv(
  rawEnv: NodeJS.ProcessEnv = process.env
): RequiredAuthEnv {
  const env = parseServerEnv(rawEnv);
  const missing: string[] = [];

  if (!env.AUTH_SECRET) missing.push("AUTH_SECRET");
  if (!env.AUTH_GOOGLE_ID) missing.push("AUTH_GOOGLE_ID");
  if (!env.AUTH_GOOGLE_SECRET) missing.push("AUTH_GOOGLE_SECRET");

  if (missing.length > 0) {
    throw new Error(
      `Missing required authentication environment variables: ${missing.join(", ")}`
    );
  }

  return {
    authSecret: env.AUTH_SECRET!,
    googleClientId: env.AUTH_GOOGLE_ID!,
    googleClientSecret: env.AUTH_GOOGLE_SECRET!,
  };
}
