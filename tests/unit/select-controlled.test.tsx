import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { WorkspaceSwitcherInline } from "@/components/projects/workspace-switcher-inline";

const nav = vi.hoisted(() => ({
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("next/navigation", () => nav);

const PROJECTS = [
  { id: "p1", name: "Acme" },
  { id: "p2", name: "Globex" },
];

const WORKSPACES = [
  { id: "w1", name: "Personal" },
  { id: "w2", name: "Client work" },
];

function errorSpy() {
  return vi.spyOn(console, "error").mockImplementation(() => {});
}

/** True when any logged error is the uncontrolled/controlled transition React warns about. */
function hasUncontrolledWarning(spy: ReturnType<typeof errorSpy>) {
  return spy.mock.calls.some((call) =>
    typeof call[0] === "string" && /uncontrolled|controlled/i.test(call[0]),
  );
}

describe("Base UI Select controlled value (docs/14 select warning)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ProjectPicker does not flip uncontrolled->controlled when the project id resolves", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams("ws=w1"));
    const error = errorSpy();

    const { rerender } = render(
      <ProjectPicker projects={PROJECTS} value={null} basePath="/blueprint" />,
    );
    rerender(<ProjectPicker projects={PROJECTS} value="p1" basePath="/blueprint" />);

    expect(hasUncontrolledWarning(error)).toBe(false);
  });

  it("WorkspaceSwitcherInline does not warn when workspaces load after mount", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));
    const error = errorSpy();

    const { rerender } = render(
      <WorkspaceSwitcherInline workspaces={[]} value={null} onChange={vi.fn()} />,
    );
    rerender(
      <WorkspaceSwitcherInline
        workspaces={WORKSPACES}
        value="w1"
        onChange={vi.fn()}
      />,
    );

    expect(hasUncontrolledWarning(error)).toBe(false);
  });
});