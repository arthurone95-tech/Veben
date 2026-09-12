import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

const isDev = process.env.NODE_ENV === "development";

function createClient(): Sql {
  return postgres(process.env.DATABASE_URL!, {
    prepare: false,
    ssl: "require",
    max: 5,
  });
}

// Prevent duplicate pools during Next.js dev HMR re-evaluation.
const globalForDb = globalThis as unknown as { __db_client?: Sql };
const client = isDev
  ? (globalForDb.__db_client ??= createClient())
  : createClient();

export const db = drizzle(client, { schema });