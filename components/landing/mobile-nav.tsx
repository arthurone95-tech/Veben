"use client";

import * as React from "react";
import { Menu, X } from "lucide-react";

const MOBILE_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how", label: "How it works" },
  { href: "#who", label: "Who it's for" },
  { href: "/pricing", label: "Pricing" },
  { href: "/login", label: "Sign in" },
];

/** Mobile-only hamburger menu for the landing header. Desktop navigation is
 *  unaffected; this renders nothing above the md breakpoint. */
export function LandingMobileNav() {
  const [open, setOpen] = React.useState(false);
  const toggleRef = React.useRef<HTMLButtonElement>(null);

  function closeMenu({ refocus = false }: { refocus?: boolean } = {}) {
    setOpen(false);
    if (refocus) toggleRef.current?.focus();
  }

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu({ refocus: true });
      }
    };
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLAnchorElement>("#landing-mobile-nav a")
        ?.focus();
    });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls="landing-mobile-nav"
        aria-label={open ? "Close navigation menu" : "Open navigation menu"}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? (
          <X className="size-5" aria-hidden />
        ) : (
          <Menu className="size-5" aria-hidden />
        )}
      </button>
      {open ? (
        <div
          id="landing-mobile-nav"
          className="absolute inset-x-0 top-full z-50 border-t border-border bg-background/95 shadow-lg backdrop-blur"
        >
          <nav
            aria-label="Mobile"
            className="mx-auto flex w-full max-w-7xl flex-col gap-1 px-5 py-4 text-sm text-muted-foreground md:px-8"
          >
            {MOBILE_LINKS.map(({ href, label }) => (
              <a
                key={href}
                href={href}
                onClick={() => closeMenu()}
                className="rounded-lg px-3 py-2.5 transition-colors hover:bg-muted hover:text-foreground"
              >
                {label}
              </a>
            ))}
          </nav>
        </div>
      ) : null}
    </div>
  );
}