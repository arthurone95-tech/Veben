import { Metadata } from "next";
import Link from "next/link";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Blog - Veben",
  description:
    "Guides and reference material on tracking intent, measuring deviation, and connecting your engineering tools.",
};

const ARTICLES = [
  {
    href: "/docs/getting-started",
    title: "Getting Started with Veben",
    description:
      "Create your first workspace, connect a repository, and lock the Blueprint that becomes your True North.",
  },
  {
    href: "/docs/blueprint",
    title: "Locking Your Blueprint",
    description:
      "How to capture intent in plain English, lock it as an immutable reference, and revise it with a recorded reason.",
  },
  {
    href: "/docs/drift",
    title: "Understanding Drift",
    description:
      "How Veben compares every commit against the Blueprint and turns the gap into a measurable Deviation score.",
  },
  {
    href: "/docs/inspect",
    title: "Tracing Drift with Inspect",
    description:
      "Follow a deviation back through its causal chain to find where intent and implementation diverged.",
  },
  {
    href: "/docs/history",
    title: "The History Trail",
    description:
      "A chronological record of inspections, deviations, and revisions across your project.",
  },
  {
    href: "/docs/connections",
    title: "Connecting Your Tools",
    description:
      "Link GitHub, Vercel, and Sentry so Veben can read the signals that describe your built system.",
  },
  {
    href: "/docs/api",
    title: "API Reference",
    description:
      "The server actions and data model behind workspaces, blueprints, foundations, and deviations.",
  },
  {
    href: "/docs/billing",
    title: "Plans and Billing",
    description:
      "What the Free and Pro tiers include and how subscription billing works.",
  },
  {
    href: "/docs/troubleshooting",
    title: "Troubleshooting",
    description:
      "Common setup problems and how to resolve them, from connection failures to analysis limits.",
  },
];

export default function BlogPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Blog</h1>
        <p className="text-lg text-muted-foreground text-center max-w-2xl mx-auto">
          Guides and reference material on intent, deviation, and the tools Veben connects. Long-form
          articles are coming; start with the documentation.
        </p>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Documentation</h2>
          <div className="grid gap-6 md:grid-cols-2">
            {ARTICLES.map((article) => (
              <article key={article.href} className="rounded-xl border border-border p-6">
                <h3 className="text-xl font-medium mb-3">
                  <Link
                    href={article.href}
                    className="text-foreground transition-colors hover:text-primary"
                  >
                    {article.title}
                  </Link>
                </h3>
                <p className="text-muted-foreground mb-3">{article.description}</p>
                <Link
                  href={article.href}
                  className="text-primary underline underline-offset-4 hover:text-foreground"
                >
                  Read more →
                </Link>
              </article>
            ))}
          </div>
        </section>
      </div>
    </MarketingLayout>
  );
}
