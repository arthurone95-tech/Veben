import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { ProjectsPage } from "@/components/projects/projects-page";
import * as projectsActions from "@/lib/actions/projects";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/projects", () => ({
  createProjectAction: vi.fn(),
  updateProjectRepoAction: vi.fn(),
}));

type CreateResult = Awaited<ReturnType<typeof projectsActions.createProjectAction>>;

function deferred() {
  let resolve!: (value: CreateResult) => void;
  const promise = new Promise<CreateResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setup() {
  const props: ComponentProps<typeof ProjectsPage> = {
    workspaces: [{ id: "ws1", name: "Workspace One" }],
    workspaceId: "ws1",
    projects: [
      {
        id: "p1",
        name: "Existing App",
        repoUrl: "https://github.com/example/repo",
        blueprintVersion: 1,
        isLocked: true,
        latestScore: 0.12,
        latestBand: "minor",
        latestAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    query: "",
  };
  render(<ProjectsPage {...props} />);
  return props;
}

describe("ProjectsPage · double-submit protection", () => {
  const createMock = vi.mocked(projectsActions.createProjectAction);

  beforeEach(() => {
    createMock.mockReset();
  });

  it("calls createProjectAction exactly once when Create is fired twice back-to-back", async () => {
    const { promise, resolve } = deferred();
    createMock.mockReturnValue(promise);

    setup();

    fireEvent.click(screen.getByRole("button", { name: /new project/i }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "QA App" } });

    // Two form submissions before the first resolves (exercises the client-side
    // guard regardless of the disabled state of the submit button).
    const form = document.querySelector("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    fireEvent.submit(form!);

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith({
      workspaceId: "ws1",
      name: "QA App",
      repoUrl: undefined,
    });

    await act(async () => {
      resolve({ ok: true, project: { id: "p2", name: "QA App" } });
      await promise;
    });
  });

  it("shows the server validation error when creation is rejected", async () => {
    createMock.mockResolvedValue({ ok: false, error: "Project name is required." });

    setup();

    fireEvent.click(screen.getByRole("button", { name: /new project/i }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    fireEvent.submit(document.querySelector("form")!);

    expect(await screen.findByText("Project name is required.")).toBeInTheDocument();
  });
});
describe("ProjectsPage rows", () => {
  it("opens the project from the row itself, with no dedicated button", () => {
    // A "Open project" button in a last column meant the obvious click on the row
    // did nothing, so leaving the page you were reading took deliberate aiming.
    render(
      <ProjectsPage
        workspaces={[{ id: "ws1", name: "Workspace One" }]}
        workspaceId="ws1"
        projects={[
          {
            id: "p1",
            name: "Existing App",
            repoUrl: null,
            blueprintVersion: 1,
            isLocked: true,
            latestScore: 0.2,
            latestBand: "on-track",
            latestAt: new Date().toISOString(),
          },
        ]}
        query=""
      />,
    );

    expect(screen.queryByRole("button", { name: /open project/i })).not.toBeInTheDocument();
    // The name is a real anchor, so the row is keyboard reachable and announced
    // as a link; the row click is only the fast path.
    expect(screen.getByRole("link", { name: "Existing App" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
  });

  it("keeps the row details the user needs before opening", () => {
    render(
      <ProjectsPage
        workspaces={[{ id: "ws1", name: "Workspace One" }]}
        workspaceId="ws1"
        projects={[
          {
            id: "p1",
            name: "Existing App",
            repoUrl: null,
            blueprintVersion: 1,
            isLocked: true,
            latestScore: 0.2,
            latestBand: "on-track",
            latestAt: new Date().toISOString(),
          },
        ]}
        query=""
      />,
    );

    expect(screen.getByText("v1")).toBeInTheDocument();
    expect(screen.getByText("locked")).toBeInTheDocument();
  });
});
