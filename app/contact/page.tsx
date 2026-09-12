import { Button } from "@/components/ui/button";
import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Contact - Veben",
  description: "Veben Contact page. Get in touch with us.",
};

export default function ContactPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Contact</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Get in Touch</h2>
          <p className="text-muted-foreground max-w-2xl">
            Have questions, feedback, or want to discuss a potential collaboration?
            We&apos;d love to hear from you.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Message Us</h2>
          <p className="text-muted-foreground">Direct message: hello@veben.app</p>
          <form className="mt-6 space-y-6">
            <div>
              <label className="text-sm text-muted-foreground mb-2 block">Name</label>
              <input
                type="text"
                className="w-full rounded-xl border border-border px-4 py-3 focus:ring-2 focus:ring-primary"
                required
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-2 block">Email</label>
              <input
                type="email"
                className="w-full rounded-xl border border-border px-4 py-3 focus:ring-2 focus:ring-primary"
                required
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-2 block">Subject</label>
              <input
                type="text"
                className="w-full rounded-xl border border-border px-4 py-3 focus:ring-2 focus:ring-primary"
                required
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-2 block">Message</label>
              <textarea
                className="w-full rounded-xl border border-border px-4 py-3 focus:ring-2 focus:ring-primary min-h-[200px]"
                required
              ></textarea>
            </div>
            <Button type="submit" className="w-full">
              Send Message
            </Button>
          </form>
        </section>
      </div>
    </MarketingLayout>
  );
}