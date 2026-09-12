import { z } from "zod";

/**
 * Accepts any syntactically valid UUID. zod's z.string().uuid() enforces RFC
 * 4122 version/variant bits and rejects the version-0 identifiers used by the
 * deterministically seeded E2E data. Postgres accepts version-0 UUIDs natively.
 */
export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Invalid UUID");