import { z } from "zod";

/**
 * Standardized connector output shapes (docs/07 §3). Every connector output is
 * validated against these schemas at the connector boundary (docs/04 Validation).
 */

export const NormalizedCommitSchema = z.object({
  id: z.string(),
  sha: z.string(),
  message: z.string(),
  author: z.string(),
  timestamp: z.date(),
  repo: z.string(),
  branch: z.string(),
  changed_files: z.array(z.string()),
  raw_url: z.string().url(),
});
export type NormalizedCommit = z.infer<typeof NormalizedCommitSchema>;

export const NormalizedPullSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  title: z.string(),
  description: z.string(),
  state: z.string(),
  sha: z.string(),
  author: z.string(),
  repo: z.string(),
  raw_url: z.string().url(),
});
export type NormalizedPull = z.infer<typeof NormalizedPullSchema>;

export const NormalizedShapeSchema = z.object({
  commits: z.array(NormalizedCommitSchema),
  pulls: z.array(NormalizedPullSchema).optional(),
});
export type NormalizedShape = z.infer<typeof NormalizedShapeSchema>;

/** GitHub repo URL -> {owner, repo}. Accepts trailing .git / trailing slash. */
export const GitHubRepoUrlSchema = z
  .string()
  .transform((url) => {
    const trimmed = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
    const match = /github\.com\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(trimmed);
    if (!match) return null;
    return { owner: match[1], repo: match[2] };
  })
  .refine((v): v is { owner: string; repo: string } => v !== null, {
    message: "Expected a GitHub repository URL, e.g. https://github.com/acme/radar",
  });