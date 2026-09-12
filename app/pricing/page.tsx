import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Pricing - Veben",
  description: "Veben Pricing page. Choose the plan that fits your team's needs.",
};

export default function PricingPage() {
  return (
    <MarketingLayout wide>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Pricing</h1>
        <p className="text-lg text-muted-foreground text-center max-w-2xl mx-auto">
          Choose the plan that fits your team's needs. Scale as you grow.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:max-w-4xl mx-auto">
          <div className="bg-card rounded-xl p-8 border border-border flex flex-col">
            <h3 className="text-2xl font-bold mb-6">Free</h3>
            <p className="text-muted-foreground mb-6">
              Ideal for individuals and small projects
            </p>
            <ul className="list-disc list-inside text-muted-foreground mb-6">
              <li>1 private Blueprint</li>
              <li>Basic deviation tracking</li>
              <li>Email support</li>
            </ul>
            <a href="/signup" className="w-full block text-center py-3 px-6 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 mt-auto">
              Get Started Free
            </a>
            <p className="text-sm text-muted-foreground mt-4">
              Upgrade anytime to access advanced features.
            </p>
          </div>

          <div className="bg-card rounded-xl p-8 border border-border flex flex-col">
            <h3 className="text-2xl font-bold mb-6">Pro</h3>
            <p className="text-muted-foreground mb-6">
              Perfect for growing teams
            </p>
            <ul className="list-disc list-inside text-muted-foreground mb-6">
              <li>Unlimited Blueprints</li>
              <li>Advanced deviation analytics</li>
              <li>Team collaboration tools</li>
              <li>Priority support</li>
            </ul>
            <a href="/signup" className="w-full block text-center py-3 px-6 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 mt-auto">
              Start Pro Trial
            </a>
            <p className="text-sm text-muted-foreground mt-4">
              14-day money-back guarantee
            </p>
          </div>
        </div>
      </div>
    </MarketingLayout>
  );
}