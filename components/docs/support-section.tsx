import { ArrowUpRightIcon } from "lucide-react";
import { DocSection } from "@/components/docs/docs-shell";

const LINKS = [
  { label: "Getting Started", href: "/docs/getting-started", description: "Connect a repository and capture your first snapshot." },
  { label: "Troubleshooting", href: "/docs/troubleshooting", description: "Common setup and connection issues." },
  { label: "GitHub repository", href: "https://github.com/arthurone95-tech/Veben", external: true, description: "Report an issue or open a pull request." },
];

/** Help / Support destination: the same support links users expect from the
 *  app shell, surfaced on the documentation home page. */
export function SupportSection() {
  return (
    <DocSection title="Support">
      <ul className="space-y-3">
        {LINKS.map((link) => (
          <li key={link.href}>
            <a
              href={link.href}
              {...(link.external ? { target: "_blank", rel: "noreferrer" } : {})}
              className="flex items-start gap-3 rounded-lg border border-border px-3.5 py-3 transition-colors hover:bg-muted"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-sm font-medium">
                  {link.label}
                  {link.external ? <ArrowUpRightIcon className="size-3.5" /> : null}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{link.description}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </DocSection>
  );
}