import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Blog - Veben",
  description: "Veben Blog. Articles and insights about software intent, deviation, and connective layers.",
};

export default function BlogPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Blog</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Recent Articles</h2>

          <article className="mb-8">
            <h3 className="text-xl font-medium mb-3">
              Why Intent Tracking Matters for Growing Teams
            </h3>
            <p className="text-muted-foreground mb-3">
              As teams grow, the gap between intent and implementation widens. Here&apos;s
              why tracking intent matters for sustainable growth.
            </p>
            <a href="#" className="text-primary hover:text-primary/80">
              Read more →
            </a>
          </article>

          <article className="mb-8">
            <h3 className="text-xl font-medium mb-3">
              How We Measure Deviation at Veben
            </h3>
            <p className="text-muted-foreground mb-3">
              A technical deep-dive into our deviation calculation methodology and
              why we chose a hybrid lexical/embedding approach.
            </p>
            <a href="#" className="text-primary hover:text-primary/80">
              Read more →
            </a>
          </article>
        </section>

        <section>
          <h2 className="text-2xl font-semibold">Categories</h2>
          <ul className="list-disc text-muted-foreground space-y-2">
            <li>Intent Tracking</li>
            <li>Deviation Analysis</li>
            <li>Team Collaboration</li>
            <li>Tool Integrations</li>
          </ul>
        </section>
      </div>
    </MarketingLayout>
  );
}