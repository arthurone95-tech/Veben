import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";

describe("PageBreadcrumb", () => {
  it("renders parent crumbs as links and the current crumb as plain text", () => {
    render(
      <PageBreadcrumb
        items={[
          { label: "Blueprint", href: "/blueprint" },
          { label: "Revision Diff" },
        ]}
      />,
    );

    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Blueprint" })).toHaveAttribute("href", "/blueprint");
    expect(screen.getByText("Revision Diff")).toBeInTheDocument();
  });
});