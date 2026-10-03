import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PricingPage } from "@/components/pricing/pricing-page";

vi.mock("next/navigation", () => ({}));

const actions = vi.hoisted(() => ({
  createCheckoutAction: vi.fn(),
  createPortalAction: vi.fn(),
}));

vi.mock("@/lib/actions/billing", () => actions);

describe("PricingPage", () => {
  beforeEach(() => {
    actions.createCheckoutAction.mockReset();
    actions.createPortalAction.mockReset();
  });

  const baseProps = {
    isSignedIn: false,
    plan: "free" as const,
    subscriptionStatus: null,
    checkoutState: null as "success" | "cancelled" | null,
    proPrice: { amount: 2900, currency: "usd", interval: "month" },
    proEnabled: true,
  };

  it("shows accurate Free vs Pro information", () => {
    render(<PricingPage {...baseProps} />);
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.getByText("Pro")).toBeInTheDocument();
    expect(screen.getByText(/Unlimited workspaces and projects/i)).toBeInTheDocument();
    expect(screen.getByText(/Everything in Free/i)).toBeInTheDocument();
    expect(screen.getByText("$29.00")).toBeInTheDocument();
    expect(screen.getAllByText(/\/ month/i)).toHaveLength(2);
  });

  it("sends an anonymous visitor to signup for the Pro CTA", () => {
    render(<PricingPage {...baseProps} />);
    // Nothing happens on this page for an anonymous visitor, so the CTA is a
    // real link rather than a button.
    const upgrade = screen.getByRole("link", { name: /upgrade to pro/i });
    expect(upgrade).toHaveAttribute("href", "/signup");
  });

  it("offers checkout for a signed-in Free user once Pro is enabled", () => {
    render(<PricingPage {...baseProps} isSignedIn plan="free" />);
    const upgrade = screen.getByRole("button", { name: /upgrade to pro/i });
    expect(upgrade).toBeEnabled();
    expect(upgrade.closest("a")).toBeNull();
  });

  it("shows the manage-billing state for an existing Pro subscriber", () => {
    render(
      <PricingPage {...baseProps} isSignedIn plan="pro" subscriptionStatus="active" />,
    );
    expect(screen.getByText(/You are on the Pro plan/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /manage billing/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /upgrade to pro/i })).not.toBeInTheDocument();
  });

  it("disables the upgrade when Pro billing is not configured", () => {
    render(<PricingPage {...baseProps} isSignedIn plan="free" proEnabled={false} proPrice={null} />);
    const upgrade = screen.getByRole("button", { name: /coming soon/i });
    expect(upgrade).toBeDisabled();
  });
});