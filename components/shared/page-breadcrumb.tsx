import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";

/**
 * Compact breadcrumb for detail/sub pages (for example "Blueprint / Revision
 * Diff"). Every crumb except the last is a link; the current page is rendered
 * as plain foreground text, so there is no redundant "Back to <page>" button.
 */
export function PageBreadcrumb({
  items,
  className,
}: {
  items: { label: string; href?: string }[];
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={cn("flex items-center gap-1.5 text-sm", className)}>
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        return (
          <span key={item.label} className="inline-flex items-center gap-1.5">
            {index > 0 ? (
              <ChevronRightIcon className="size-3.5 text-muted-foreground" aria-hidden />
            ) : null}
            {!isLast && item.href ? (
              <Link
                href={item.href}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{item.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}