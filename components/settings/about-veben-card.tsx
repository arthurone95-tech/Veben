import { BrandLogo } from "@/components/shared/brand-logo";
import { Card, CardContent } from "@/components/ui/card";

const VEBEN_VERSION = "0.1.0";

const LEGAL_LINKS = [
  { label: "Terms of Service", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
];

/** Settings → About Veben: product identity, current version, and legal
 *  links (Settings plan §8). */
export function AboutVebenCard() {
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <BrandLogo />
        <p className="text-sm text-muted-foreground">
          Veben is a semantic connective layer for software development. It preserves the intent
          behind your system and keeps what you build aligned with what you meant to build.
        </p>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Version</dt>
            <dd className="font-medium">{VEBEN_VERSION}</dd>
          </div>
        </dl>
        <div className="flex gap-4 border-t border-border pt-4">
          {LEGAL_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm text-foreground"
            >
              {link.label}
            </a>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}