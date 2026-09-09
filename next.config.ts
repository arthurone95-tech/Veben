import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  /* config options here */
};

/**
 * Sentry wraps the Next config (docs/16 §7, M3). Without SENTRY_AUTH_TOKEN the
 * build simply skips source-map uploads; silent is enabled only while no token
 * is configured so local builds stay quiet but CI uploads stay observable.
 */
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "veben",
  project: process.env.SENTRY_PROJECT ?? "veben-web",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  tunnelRoute: "/sentry-tunnel",
  silent: !process.env.SENTRY_AUTH_TOKEN,
});