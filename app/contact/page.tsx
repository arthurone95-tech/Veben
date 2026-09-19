import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Contact - Veben",
  description: "Get in touch with the Veben team.",
};

const REPO_URL = "https://github.com/arthurone95-tech/Veben";

export default function ContactPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Contact</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Get in Touch</h2>
          <p className="text-muted-foreground max-w-2xl">
            Have questions, feedback, or want to discuss a potential collaboration? We&apos;d love
            to hear from you.
          </p>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-semibold">Email</h2>
          <p className="text-muted-foreground max-w-2xl">
            For general questions, feedback, and partnership enquiries, email us directly. We aim to
            reply within a couple of business days.
          </p>
          <p>
            <a
              href="mailto:vebenhq@gmail.com"
              className="font-medium text-primary underline underline-offset-4 hover:text-foreground"
            >
              vebenhq@gmail.com
            </a>
          </p>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-semibold">Bugs and Feature Requests</h2>
          <p className="text-muted-foreground max-w-2xl">
            For bugs, technical issues, and feature suggestions, use our public GitHub tracker so
            everything stays visible and searchable.
          </p>
          <ul className="space-y-2 text-muted-foreground">
            <li>
              <a
                href={`${REPO_URL}/issues`}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline underline-offset-4 hover:text-foreground"
              >
                Open an issue
              </a>
            </li>
            <li>
              <a
                href={`${REPO_URL}/discussions`}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline underline-offset-4 hover:text-foreground"
              >
                Join the discussions
              </a>
            </li>
          </ul>
        </section>
      </div>
    </MarketingLayout>
  );
}
