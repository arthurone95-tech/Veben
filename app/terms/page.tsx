import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Terms of Service - Veben",
  description: "Veben Terms of Service. Terms governing use of the Veben service.",
};

export default function TermsPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Terms of Service</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Acceptance of Terms</h2>
          <p className="text-muted-foreground max-w-2xl">
            By accessing or using Veben (the &quot;Service&quot;), you agree to be bound by
            these Terms of Service, all applicable laws and regulations, and
            agree that you are compliant with any applicable local laws. If you
            disagree with any part of these terms, you may not access the Service.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Use License</h2>
          <ol className="list-decimal pl-6 text-muted-foreground space-y-2">
            <li>
              Permission is granted to temporarily download one copy of the materials
              (information or software) on Veben&apos;s website for personal, non-commercial
              transitory viewing only. This is the grant of a license, not a transfer of
              title, and under this license you may not:
            </li>
          </ol>
          <ul className="list-disc pl-6 text-muted-foreground space-y-1">
            <li>modify or copy the materials;</li>
            <li>use the materials for any commercial purpose, or for any public display
              (commercial or non-commercial);</li>
            <li>attempt to reverse engineer any software contained on Veben&apos;s website;</li>
            <li>remove any copyright or other proprietary notations from the materials; or</li>
            <li>transfer the materials to another person or &quot;mirror&quot; the materials on any
              other server.</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Intellectual Property</h2>
          <p className="text-muted-foreground max-w-2xl">
            Veben and its original content, features, and functionality are owned by
            Veben and are protected by international copyright, trademark, patent,
            and other intellectual property laws.
          </p>
          <p className="text-muted-foreground mt-4">
            The Service is limited to viewing and receiving the Service. You may not
            use the Service for any other purpose. You may not reproduce, distribute,
            modify, create derivative works of, publicly display, publicly perform,
            publicly publish, license, transfer, or sell any Software, services,
            or information obtained from the Service.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Links to Third-Party Sites</h2>
          <p className="text-muted-foreground max-w-2xl">
            Our Service may contain links to third-party websites or services that are
            not owned or controlled by Veben. Veben has no control over, and assumes
            no liability for, the content, privacy policies, or practices of any
            third-party websites or services. You further acknowledge and agree that
            Veben shall not be responsible or liable, directly or indirectly, for any
            damage or loss caused or alleged to be caused by or in connection with
            use of or reliance on any such content, goods, or services available on
            or through any such websites or services.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Termination</h2>
          <p className="text-muted-foreground max-w-2xl">
            Veben may terminate your access to the Service immediately, without prior
            notice or liability, for any reason whatsoever, including, without
            limitation, if you breach the Terms.
          </p>
          <p className="text-muted-foreground mt-4">
            Upon termination, your right to use the Service will immediately cease.
            If you purchased a subscription, please refer to the billing section for
            information on refunds and pro-rata cancellation.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Limitation of Liability</h2>
          <p className="text-muted-foreground max-w-2xl">
            Veben and its owners and licensors shall not be liable for any indirect,
              incidental, special, consequential, or punitive damages, including without
              limitation, loss of profits, data, use, or other intangible losses, or
              any other damages, whether in action in contract, tort (including
              negligence), or otherwise, even if Veben has been advised of the possibility
              of such damages.
          </p>
          <p className="text-muted-foreground mt-4">
            In no event shall Veben&apos;s total liability to you for all damages,
            losses, and causes of action (whether in contract, tort (including
            negligence), or otherwise) exceed the amount of, if any, fees you have
            paid Veben in the twelve (12) months prior to the cause of action.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Governing Law</h2>
          <p className="text-muted-foreground max-w-2xl">
            These Terms and any separate agreements by which I provide Services to
            you shall be governed by and construed in accordance with the laws of
            San Francisco, California, U.S.A.
          </p>
        </section>

        <div className="mt-8 pt-8 border-t border-border text-sm text-muted-foreground">
          <p>Effective date: September 2026</p>
          <p>© {new Date().getFullYear()} Veben. All rights reserved.</p>
          <div className="mt-2 flex justify-center">
            <a href="/privacy" className="underline text-primary hover:text-foreground mr-4">
              Privacy Policy
            </a>
          </div>
        </div>
      </div>
    </MarketingLayout>
  );
}