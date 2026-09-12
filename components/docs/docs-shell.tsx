"use client";

import { usePathname } from "next/navigation";
import { BookOpenIcon } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { DocsAccountLink } from "@/components/docs/docs-account-link";
import { cn } from "cn";

const SECTIONS: { label: string; href: string }[] = [
  { label: "Overview", href: "/docs" },
  { label: "Getting Started", href: "/docs/getting-started" },
  { label: "Blueprint", href: "/docs/blueprint" },
  { label: "Drift", href: "/docs/drift" },
  { label: "Inspect", href: "/docs/inspect" },
  { label: "Connections", href: "/docs/connections" },
  { label: "History", href: "/docs/history" },
  { label: "Billing", href: "/docs/billing" },
  { label: "API", href: "/docs/api" },
  { label: "Troubleshooting", href: "/docs/troubleshooting" },
];

export function DocsShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div className="veben-brand min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-5 md:px-8">
          <div className="flex items-center gap-3">
            <BrandLogo iconClassName="size-5" />
            <span className="hidden items-center gap-1.5 text-sm text-muted-foreground sm:flex">
              <BookOpenIcon className="size-4" />
              Documentation
            </span>
          </div>
          <DocsAccountLink />
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-5 py-10 md:flex-row md:px-8 md:py-14">
        <nav className="shrink-0 md:w-56" aria-label="Documentation">
          <ul className="space-y-1">
            {SECTIONS.map((item) => {
              const active = pathname === item.href;
              return (
                <li key={item.href}>
                  <a
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "block rounded-md px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-primary/10 font-medium text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="min-w-0 flex-1">
          <div className="max-w-3xl">
            <h1 className="font-sans text-3xl font-semibold tracking-tight md:text-4xl">{title}</h1>
            {description ? (
              <p className="mt-3 text-lg text-muted-foreground">{description}</p>
            ) : null}
            <div className="docs-content mt-8 space-y-6">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Reusable body text block. */
export function DocSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-sans text-xl font-semibold tracking-tight">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground md:text-base [&_a]:text-primary [&_a]:underline [&_strong]:text-foreground">
        {children}
      </div>
    </section>
  );
}