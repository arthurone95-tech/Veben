import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ProjectsCard } from "@/components/settings/projects-card";
import { DEFAULT_PROJECT_KEY } from "@/components/shared/project-default";

const PROJECTS = [
  { id: "p1", name: "Acme" },
  { id: "p2", name: "Globex" },
];

/** Opens the select popup and activates an option (mouse guard in Base UI). */
function openAndSelect(label: string) {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  const option = screen.getByText("Globex");
  fireEvent.pointerDown(option);
  fireEvent.click(option);
}

describe("ProjectsCard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = "veben-default-project=; path=/; max-age=0";
  });

  it("renders the default-project picker with the project list", () => {
    render(<ProjectsCard projects={PROJECTS} />);
    expect(screen.getByRole("combobox", { name: "Default project" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Default project" }));
    expect(screen.getByText("No default project")).toBeInTheDocument();
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByText("Globex")).toBeInTheDocument();
  });

  it("shows the stored default once selected", () => {
    document.cookie = "veben-default-project=p1; path=/; max-age=3600";
    render(<ProjectsCard projects={PROJECTS} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Default project" }));
    expect(screen.getByRole("combobox", { name: "Default project" })).toHaveTextContent("Acme");
  });

  it("persists the choice and confirms it", () => {
    render(<ProjectsCard projects={PROJECTS} />);
    openAndSelect("Default project");
    expect(window.localStorage.getItem(DEFAULT_PROJECT_KEY)).toBe("p2");
    expect(document.cookie).toContain("veben-default-project");
    expect(screen.getByText("Default project updated.")).toBeInTheDocument();
  });

  it("can clear the default back to none", () => {
    document.cookie = "veben-default-project=p1; path=/; max-age=3600";
    render(<ProjectsCard projects={PROJECTS} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Default project" }));
    const option = screen.getByText("No default project");
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    expect(window.localStorage.getItem(DEFAULT_PROJECT_KEY)).toBeNull();
  });

  it("shows a hint when there are no projects", () => {
    render(<ProjectsCard projects={[]} />);
    expect(screen.getByText(/Create a project first/)).toBeInTheDocument();
  });
});