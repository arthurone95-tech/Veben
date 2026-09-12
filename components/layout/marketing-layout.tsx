import Link from "next/link";
import { BrandLogo } from "@/components/shared/brand-logo";

export default function MarketingLayout({
  children,
  wide = false,
  header = false,
  signedIn = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
  header?: boolean;
  signedIn?: boolean;
}) {
  const containerClass = wide ? "max-w-6xl" : "max-w-3xl";
  return (
    <div className="veben-brand min-h-screen bg-background text-foreground">
      {/* Header is opt-in; most marketing pages stay on a completely clean
          slate. Pages that are reached from inside the app (pricing) get a
          slim header so users can always get back. */}
      {header ? (
        <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
          <div
            className={`mx-auto flex h-16 w-full items-center justify-between px-6 md:px-8 ${containerClass}`}
          >
            <Link href="/" aria-label="Veben home" className="transition-opacity hover:opacity-80">
              <BrandLogo iconClassName="size-5" />
            </Link>
            {signedIn ? (
              <Link
                href="/projects"
                className="rounded-md border border-border bg-background px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Open dashboard
              </Link>
            ) : (
              <Link
                href="/login"
                className="rounded-md border border-border bg-background px-3.5 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Sign in
              </Link>
            )}
          </div>
        </header>
      ) : null}

      <main className="flex-1">
        <div
          className={`mx-auto px-6 py-12 md:px-8 ${containerClass}`}
        >{children}</div>
      </main>

      {/* Enhanced footer for marketing pages */}
      <footer className="border-t border-border mt-16">
        <div className="mx-auto max-w-3xl px-6 py-10 md:px-8">
          <div className="flex flex-col items-center gap-6 text-sm text-muted-foreground">
            <p>© {new Date().getFullYear()} Veben</p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <a href="/docs" className="underline hover:text-foreground">
                Documentation
              </a>
              <a href="/terms" className="underline hover:text-foreground">
                Terms of Service
              </a>
              <a href="/privacy" className="underline hover:text-foreground">
                Privacy Policy
              </a>
              <a href="/cookies" className="underline hover:text-foreground">
                Cookie Settings
              </a>
              <a href="/security" className="underline hover:text-foreground">
                Security
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}