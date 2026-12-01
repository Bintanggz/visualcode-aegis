import { DrizzleAdapter } from "@auth/drizzle-adapter";
import NextAuth, { type NextAuthConfig, type Session } from "next-auth";
import Google from "next-auth/providers/google";
import { getDb } from "@/db";
import { accounts, users } from "@/db/schema";
import { requireAuthEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

export function buildAuthConfig(rawEnv: NodeJS.ProcessEnv = process.env): NextAuthConfig {
  const authEnv = requireAuthEnv(rawEnv);

  return {
    secret: authEnv.authSecret,
    adapter: DrizzleAdapter(getDb(), {
      usersTable: users,
      accountsTable: accounts,
    }),
    session: {
      strategy: "jwt",
      maxAge: 7 * 24 * 60 * 60,
    },
    providers: [
      Google({
        clientId: authEnv.googleClientId,
        clientSecret: authEnv.googleClientSecret,
      }),
    ],
    callbacks: {
      jwt({ token, user }) {
        if (user?.id) {
          token.sub = user.id;
        }
        return token;
      },
      session({ session, token }) {
        if (session.user && token.sub) {
          session.user.id = token.sub;
        }
        return session;
      },
    },
    trustHost: true,
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  buildAuthConfig()
);

export async function requireUser(
  getSession: () => Promise<Session | null> = auth
): Promise<AuthenticatedUser> {
  const session = await getSession();
  const userId = session?.user?.id;

  if (!userId) {
    throw new AppError("UNAUTHORIZED", "Authentication required.", 401);
  }

  return {
    id: userId,
    email: session.user?.email ?? null,
    name: session.user?.name ?? null,
    image: session.user?.image ?? null,
  };
}
