import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectShell } from "@/components/dashboard/project-shell";

/**
 * Regression cover for the confusion this layout exists to prevent: during a
 * soft navigation the old page stays mounted for a moment after the URL has
 * already changed, so Project A's numbers must never appear under Project B's
 * name.
 */
let pathname = "/projects/p1/drift";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const PROJECTS = [
  { id: "p1", name: "Alpha Project" },
  { id: "p2", name: "Beta Project" },
];

function renderShell(projectId: string, children: React.ReactNode = <p>Alpha numbers</p>) {
  return render(
    <ProjectShell
      projectId={projectId}
      projectName={PROJECTS.find((p) => p.id === projectId)?.name ?? projectId}
      projects={PROJECTS}
    >
      {children}
    </ProjectShell>,
  );
}

afterEach(() => {
  pathname = "/projects/p1/drift";
  vi.clearAllMocks();
});

describe("ProjectShell", () => {
  it("renders the children when the URL and the payload agree", () => {
    pathname = "/projects/p1/drift";
    renderShell("p1");

    expect(screen.queryByTestId("project-switch-loading")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha numbers")).toBeInTheDocument();
  });

  it("names the project in the breadcrumb", () => {
    pathname = "/projects/p1/drift";
    renderShell("p1");

    expect(screen.getByRole("link", { name: "Alpha Project" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
  });

  it("labels the section in the breadcrumb", () => {
    pathname = "/projects/p1/as-built/snapshots";
    renderShell("p1");

    expect(screen.getByText("As-Built")).toBeInTheDocument();
  });

  it("calls the project root Project Overview rather than leaving it blank", () => {
    pathname = "/projects/p1";
    renderShell("p1");

    expect(screen.getByText("Project Overview")).toBeInTheDocument();
  });

  it("hides the previous project's content while the URL points at another project", () => {
    // The URL has already moved to Beta but the payload is still Alpha's.
    pathname = "/projects/p2/drift";
    renderShell("p1");

    expect(screen.getByTestId("project-switch-loading")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Alpha numbers")).not.toBeInTheDocument();
  });

  it("shows the new project's content once the payload catches up", () => {
    pathname = "/projects/p2/drift";
    renderShell("p2", <p>Beta numbers</p>);

    expect(screen.queryByTestId("project-switch-loading")).not.toBeInTheDocument();
    expect(screen.getByText("Beta numbers")).toBeInTheDocument();
  });

  it("offers the switcher on every project page", () => {
    pathname = "/projects/p1/history";
    renderShell("p1");

    expect(screen.getByRole("combobox", { name: /current project/i })).toHaveTextContent(
      "Alpha Project",
    );
  });
});