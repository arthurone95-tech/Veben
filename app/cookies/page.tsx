import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Cookie Settings - Veben",
  description: "How Veben uses cookies and how you can manage them.",
};

export default function CookiesPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Cookie Settings</h1>
        <p className="text-lg text-muted-foreground text-center max-w-2xl mx-auto">
          How Veben uses cookies and local storage, and how you can manage them.
        </p>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Essential cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Required for core functionality such as authentication, session security, and request
            integrity. These cannot be disabled while you use the site.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Analytics cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Help us understand how visitors use Veben so we can improve it. When you are signed in,
            you can turn usage analytics off at any time under{" "}
            <span className="font-medium text-foreground">Settings &rarr; Data &amp; privacy</span>.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Functionality cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            Remember your preferences across visits, such as your theme, sidebar state, and selected
            workspace or project. They contain no third-party tracking information.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-xl font-semibold mb-4">Managing cookies</h2>
          <p className="text-muted-foreground max-w-2xl">
            You can delete or block cookies at any time through your browser settings. Blocking
            essential cookies will prevent you from signing in and using the app. For details about
            the data we store and your rights, see our{" "}
            <a
              href="/privacy"
              className="text-primary underline underline-offset-4 hover:text-foreground"
            >
              Privacy Policy
            </a>
            .
          </p>
        </section>
      </div>
    </MarketingLayout>
  );
}
