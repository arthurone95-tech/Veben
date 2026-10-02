import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FoundationResolutionDialog,
  MIN_REASON_LENGTH,
} from "@/components/foundation/foundation-resolution-dialog";

const { resolveFoundationViolationAction, refresh } = vi.hoisted(() => ({
  resolveFoundationViolationAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/foundation", () => ({ resolveFoundationViolationAction }));

const RULE = "Do not commit raw credentials.";

function renderDialog(
  kind: "resolved" | "dismissed" = "resolved",
  overrides: { projectId?: string } = {},
) {
  return render(
    <FoundationResolutionDialog
      violationId="v1"
      rule={RULE}
      projectId={overrides.projectId ?? "p1"}
      kind={kind}
      open
      onOpenChange={vi.fn()}
    />,
  );
}

function reasonBox() {
  return screen.getByLabelText("Reason");
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /Resolve violation|Dismiss violation/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveFoundationViolationAction.mockResolvedValue({ ok: true, method: "human" });
});

describe("FoundationResolutionDialog", () => {
  it("enforces exactly the reason floor the engine enforces", async () => {
    // The client constant is a convenience; the server is the authority. If these
    // two ever disagree, the form either blocks a valid reason or sends an
    // invalid one, so the equality is asserted directly.
    const { MIN_RESOLUTION_REASON_LENGTH } = await import(
      "@/lib/engine/foundation-human-resolution"
    );
    expect(MIN_REASON_LENGTH).toBe(MIN_RESOLUTION_REASON_LENGTH);
  });

  it("labels the reason field and describes what the decision means", () => {
    renderDialog();

    expect(reasonBox()).toBeInTheDocument();
    expect(
      screen.getByText(/Veben will not re-verify the repository/),
    ).toBeInTheDocument();
  });

  it("describes a dismissal as a wrong detection, not a fix", () => {
    renderDialog("dismissed");

    expect(screen.getByText(/the detection was wrong/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss violation" })).toBeInTheDocument();
  });

  it("cannot submit a reason below the floor", () => {
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "too short" } });

    expect(screen.getByRole("button", { name: /Resolve violation/ })).toBeDisabled();
    expect(resolveFoundationViolationAction).not.toHaveBeenCalled();
  });

  it("counts down the characters still required", () => {
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "abc" } });

    expect(screen.getByText(/7 more characters/)).toBeInTheDocument();
  });

  it("submits the trimmed reason and the resolved intent", async () => {
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "  Fixed by hand in config  " } });
    submit();

    await waitFor(() =>
      expect(resolveFoundationViolationAction).toHaveBeenCalledWith(
        "v1",
        "Fixed by hand in config",
        "resolved",
      ),
    );
  });

  it("submits the dismissed intent for a false positive", async () => {
    renderDialog("dismissed");
    fireEvent.change(reasonBox(), { target: { value: "The rule does not apply here" } });
    submit();

    await waitFor(() =>
      expect(resolveFoundationViolationAction).toHaveBeenCalledWith(
        "v1",
        "The rule does not apply here",
        "dismissed",
      ),
    );
  });

  it("shows the server's reason message when the reason is refused", async () => {
    resolveFoundationViolationAction.mockResolvedValue({
      ok: false,
      code: "invalid",
      error: "A reason must be at least 10 characters.",
    });
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "long enough reason" } });
    submit();

    // Announced, not merely coloured: the banner is an alert region.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A reason must be at least 10 characters.");
  });

  it("explains a lost race and does not offer a blind retry", async () => {
    resolveFoundationViolationAction.mockResolvedValue({
      ok: false,
      code: "conflict",
      error: "This violation is no longer open, so it was not resolved again.",
    });
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });
    submit();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("no longer open");
    // The action stands; the decision is not re-sent against a closed cycle.
    expect(resolveFoundationViolationAction).toHaveBeenCalledTimes(1);
  });

  it("does not confirm or deny a violation from another project", async () => {
    resolveFoundationViolationAction.mockResolvedValue({
      ok: false,
      code: "unauthorized",
      error: "Project not found.",
    });
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });
    submit();

    // The server's own wording is not echoed back: "not found" and "no access"
    // would tell a caller whether the row exists in another project.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("did not find that violation in the selected project");
    expect(alert).not.toHaveTextContent("Project not found");
  });

  it("reports a thrown call without leaking anything from it", async () => {
    resolveFoundationViolationAction.mockRejectedValue(new Error("DATABASE_URL=secret"));
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });
    submit();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not record that decision right now.");
    expect(alert).not.toHaveTextContent("secret");
  });

  it("refreshes the route after a recorded decision", async () => {
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });
    submit();

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("disables the controls while the decision is in flight", async () => {
    let release: (value: unknown) => void = () => {};
    resolveFoundationViolationAction.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderDialog();
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });
    submit();

    await waitFor(() => expect(reasonBox()).toBeDisabled());
    expect(screen.getByRole("button", { name: /Resolving/ })).toBeDisabled();
    release({ ok: true, method: "human" });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("refuses a decision after the project changed under an open dialog", async () => {
    const { rerender } = render(
      <FoundationResolutionDialog
        violationId="v1"
        rule={RULE}
        projectId="p1"
        kind="resolved"
        open
        onOpenChange={vi.fn()}
      />,
    );
    fireEvent.change(reasonBox(), { target: { value: "Fixed by hand" } });

    // A project switch while the dialog is open.
    rerender(
      <FoundationResolutionDialog
        violationId="v1"
        rule={RULE}
        projectId="p2"
        kind="resolved"
        open
        onOpenChange={vi.fn()}
      />,
    );
    submit();

    // The previous project's violation id is never sent to the action.
    expect(resolveFoundationViolationAction).not.toHaveBeenCalled();
  });
});
