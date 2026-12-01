import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { requireDatabaseUrl } from "@/lib/env";
import * as schema from "./schema";

export type Database = ReturnType<typeof createDb>;

function createDb() {
  const sql = neon(requireDatabaseUrl());
  return drizzle(sql, { schema });
}

let cachedDb: Database | undefined;

export function getDb(): Database {
  if (!cachedDb) {
    cachedDb = createDb();
  }
  return cachedDb;
}
