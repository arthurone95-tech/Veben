import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "About - Veben",
  description: "Veben About page. Learn about our mission and team.",
};

export default function AboutPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">About Veben</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Our Mission</h2>
          <p className="text-muted-foreground max-w-2xl">
            Veben is a semantic connective layer that preserves, connects, and analyzes
            the intent behind a software system and its actual implementation. We believe
            that great software starts with clear intent, and our tools help teams
            stay aligned throughout the build process.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">The Problem</h2>
          <p className="text-muted-foreground max-w-2xl">
            GitHub tracks what changed. Logs track what ran. Veben tracks why you built
            it. Too often, 40% of the original intent is lost between concept and
            deployed code.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Our Team</h2>
          <p className="text-muted-foreground max-w-2xl">
            Built by a small team of engineers and researchers who understand both
            software development and the importance of intent tracking. We&apos;re
            bootstrapped and independent, with no outside investors.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Get in Touch</h2>
          <p className="text-muted-foreground">
            Have questions or want to learn more? We&apos;d love to hear from you.
          </p>
          <div className="mt-4">
            <a href="mailto:vebenhq@gmail.com" className="text-primary hover:text-primary/80">
              vebenhq@gmail.com
            </a>
          </div>
        </section>
      </div>
    </MarketingLayout>
  );
}