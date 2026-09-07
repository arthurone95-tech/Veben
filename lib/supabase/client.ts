import { createBrowserClient } from "@supabase/ssr";

/** Browser-side Supabase client (docs/08 §1: sessions via HTTP-only cookies). */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}