import { BrandLogo } from "@/components/shared/brand-logo";

export default function MarketingLayout({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="veben-brand min-h-screen bg-background text-foreground">
      {/* No header for marketing pages - completely clean slate */}
      
      <main className="flex-1">
        <div
          className={`mx-auto px-6 py-12 md:px-8 ${
            wide ? "max-w-6xl" : "max-w-3xl"
          }`}
        >{children}</div>
      </main>

      {/* Enhanced footer for marketing pages */}
      <footer className="border-t border-border mt-16">
        <div className="mx-auto max-w-3xl px-6 py-10 md:px-8">
          <div className="flex flex-col items-center gap-6 text-sm text-muted-foreground">
            <p>© {new Date().getFullYear()} Veben</p>
            <div className="flex flex-wrap items-center justify-center gap-4">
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