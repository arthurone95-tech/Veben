import { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Cookie Settings - Veben",
  description: "Manage your cookie preferences for Veben.",
};

export default function CookiesPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Cookie Settings</h1>
        <p className="text-lg text-muted-foreground text-center max-w-2xl mx-auto">
          Manage which cookies Veben is allowed to use on your device.
        </p>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Essential cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Required for core functionality such as authentication and security.
            These cannot be disabled.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Analytics cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Help us understand how visitors use the site so we can improve it.
          </p>
          <Button variant="outline">Toggle analytics cookies</Button>
        </section>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Functionality cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Remember your preferences across visits.
          </p>
          <Button variant="outline">Toggle functionality cookies</Button>
        </section>
      </div>
    </MarketingLayout>
  );
}