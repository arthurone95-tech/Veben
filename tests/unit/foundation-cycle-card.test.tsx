import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationCycleCard } from "@/components/foundation/foundation-cycle-card";
import type {
  FoundationResolutionView,
  FoundationViolationListRow,
} from "@/lib/actions/foundation";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/foundation", () => ({
  getFoundationLifecycleAction: vi.fn(),
  resolveFoundationViolationAction: vi.fn(),
}));

const RULE = "Do not commit raw credentials.";

function cycle(overrides: Partial<FoundationViolationListRow> = {}): FoundationViolationListRow {
  return {
    id: "v1",
    rule: RULE,
    status: "open",
    cycle: 1,
    isRuleActive: true,
    createdAt: "2026-09-20T10:00:00.000Z",
    detection: {
      method: "deterministic",
      verdict: "violated",
      summary: "A credential literal was committed.",
      matchedFiles: ["config/secrets.ts"],
      detectedAt: "2026-09-20T10:00:00.000Z",
      firstCommitSha: "aaaaaaa111",
      latestCommitSha: "bbbbbbb222",
      latestCommitMessage: "Add config",
      examinedPaths: ["config/secrets.ts", "config/prod.ts"],
    },
    resolution: null,
    ...overrides,
  };
}

function automaticProof(): FoundationResolutionView {
  return {
    method: "current_state",
    resolvedBy: "current_state",
    resolvedAt: "2026-09-21T10:00:00.000Z",
    note: "The forbidden condition is absent from the verified current state.",
    resolutionCommitSha: "ccccccc333",
    automaticProof: {
      mode: "full",
      ref: "refs/heads/main",
      verifiedCommit: "ccccccc333",
      verifiedTree: "tree123",
      ancestry: "descendant",
      detectionCommitSha: "aaaaaaa111",
      pathsExamined: 42,
      pathsSample: ["config/secrets.ts"],
      contentReads: 1,
      note: "The forbidden condition is absent from the verified current state.",
      decidedAt: "2026-09-21T10:00:00.000Z",
    },
    humanProof: null,
  };
}

function humanProof(
  method: "human" | "human_dismissed",
): FoundationResolutionView {
  return {
    method,
    resolvedBy: "user:user1",
    resolvedAt: "2026-09-21T10:00:00.000Z",
    note: "The rule does not apply to this directory.",
    resolutionCommitSha: null,
    automaticProof: null,
    humanProof: {
      resolvedBy: "user:user1",
      reasonLength: 40,
      decidedAt: "2026-09-21T10:00:00.000Z",
    },
  };
}

describe("FoundationCycleCard", () => {
  describe("detection block", () => {
    it("always shows what the scan found", () => {
      render(<FoundationCycleCard cycle={cycle()} projectId="p1" />);

      // The summary, the method and the matched file all stay visible - the
      // collapsed row carries the summary and the method, the expanded block
      // names the file. What changed is that they are no longer stated twice:
      // opening the details used to repeat the collapsed row verbatim above the
      // evidence, which pushed the evidence down.
      expect(screen.getByText("A credential literal was committed.")).toBeInTheDocument();
      expect(screen.getByText("deterministic")).toBeInTheDocument();
      expect(screen.getByTestId("detection-block")).toHaveTextContent("config/secrets.ts");
    });

    it("separates the first breaching commit from the latest commit seen", () => {
      render(<FoundationCycleCard cycle={cycle()} projectId="p1" />);

      // Without these labels the newer commit reads as the breaching one, so
      // both must remain present and distinct. The first is labelled in the
      // collapsed row; the latest needs the expanded block, because the row has
      // no room for it.
      expect(screen.getByText("First breach")).toBeInTheDocument();
      expect(screen.getByText("aaaaaaa")).toBeInTheDocument();

      const detection = screen.getByTestId("detection-block");
      expect(detection).toHaveTextContent("Latest breach seen at");
      expect(detection).toHaveTextContent("bbbbbbb");
      // The first commit is not repeated here.
      expect(detection).not.toHaveTextContent("aaaaaaa");
    });

    it("offers the examined paths as evidence", () => {
      render(<FoundationCycleCard cycle={cycle()} projectId="p1" />);

      expect(screen.getByText(/Detection evidence \(2 paths examined\)/)).toBeInTheDocument();
    });

    it("shows a cycle number only when the rule has breached before", () => {
      const { unmount } = render(<FoundationCycleCard cycle={cycle()} projectId="p1" />);
      expect(screen.queryByTestId("cycle-badge")).not.toBeInTheDocument();
      unmount();

      render(<FoundationCycleCard cycle={cycle({ cycle: 3 })} projectId="p1" />);
      expect(screen.getByTestId("cycle-badge")).toHaveTextContent("Cycle 3");
    });
  });

  describe("resolution block", () => {
    it("is absent when the cycle carries no resolution", () => {
      render(<FoundationCycleCard cycle={cycle()} projectId="p1" />);

      expect(screen.queryByTestId("resolution-block")).not.toBeInTheDocument();
      expect(screen.queryByTestId("resolution-legacy")).not.toBeInTheDocument();
    });

    it("shows the actual proof for an automatic resolution", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "resolved", resolution: automaticProof() })}
          projectId="p1"
        />,
      );

      const block = screen.getByTestId("resolution-block");
      expect(within(block).getByTestId("resolution-automatic")).toBeInTheDocument();
      expect(block).toHaveTextContent("Verified against the repository's current state");
      expect(block).toHaveTextContent("ccccccc");
      expect(block).toHaveTextContent("tree123");
      expect(block).toHaveTextContent("42");
    });

    it("states that nothing was machine-verified for a human resolution", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "resolved", resolution: humanProof("human") })}
          projectId="p1"
        />,
      );

      const block = screen.getByTestId("resolution-block");
      expect(within(block).getByTestId("resolution-human")).toBeInTheDocument();
      // Mandatory: this row carries no verification columns, so the absence
      // must be stated rather than left for a reader to infer.
      expect(within(block).getByTestId("no-machine-verification")).toHaveTextContent(
        "No repository state was examined",
      );
      expect(block).toHaveTextContent("Decided by a person");
      expect(block).toHaveTextContent("The rule does not apply to this directory.");
    });

    it("says a dismissal was a wrong detection, not a fix", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "resolved", resolution: humanProof("human_dismissed") })}
          projectId="p1"
        />,
      );

      const block = screen.getByTestId("resolution-block");
      expect(within(block).getByTestId("resolution-dismissed")).toBeInTheDocument();
      expect(block).toHaveTextContent("Dismissed as a false positive");
      expect(within(block).getByTestId("no-machine-verification")).toBeInTheDocument();
    });

    it("never presents a human decision with a verification proof", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "resolved", resolution: humanProof("human") })}
          projectId="p1"
        />,
      );

      expect(screen.queryByTestId("resolution-automatic")).not.toBeInTheDocument();
    });

    it("names a proofless earlier closure instead of calling it resolved", () => {
      render(<FoundationCycleCard cycle={cycle({ status: "satisfied" })} projectId="p1" />);

      const legacy = screen.getByTestId("resolution-legacy");
      expect(legacy).toHaveTextContent("Closed by an earlier scan");
      expect(legacy).toHaveTextContent("No verification proof was recorded");
    });

    it("keeps detection and resolution in separate blocks", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "resolved", resolution: humanProof("human") })}
          projectId="p1"
        />,
      );

      const detection = screen.getByTestId("detection-block");
      const resolution = screen.getByTestId("resolution-block");
      // A resolution never edits a detection column, so merging them would imply
      // a person re-established the breach they closed.
      expect(detection).not.toContainElement(resolution);
      expect(resolution).not.toContainElement(detection);
    });
  });

  describe("superseded cycles", () => {
    it("explains that a deleted rule stops alerting but stays as history", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "superseded", isRuleActive: null, resolution: null })}
          projectId="p1"
        />,
      );

      expect(screen.getByTestId("foundation-cycle-superseded")).toBeInTheDocument();
      expect(screen.getByText(/superseded/)).toBeInTheDocument();
      expect(screen.getByText(/no longer an active alert/)).toBeInTheDocument();
      // The rule text is retained on the row, so history stays readable.
      expect(screen.getByText(RULE)).toBeInTheDocument();
    });

    it("offers no decision on a superseded cycle", () => {
      render(
        <FoundationCycleCard
          cycle={cycle({ status: "superseded", isRuleActive: null })}
          projectId="p1"
          showActions
        />,
      );

      expect(screen.queryByRole("button", { name: /^Resolve violation/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Dismiss/ })).not.toBeInTheDocument();
    });
  });

  it("marks a paused rule without changing the recorded detection", () => {
    render(<FoundationCycleCard cycle={cycle({ isRuleActive: false })} projectId="p1" />);

    expect(screen.getByText(/currently paused/)).toBeInTheDocument();
    // Pausing changes nothing about what was recorded.
    expect(screen.getByText("A credential literal was committed.")).toBeInTheDocument();
    expect(screen.getByTestId("detection-block")).toHaveTextContent("config/secrets.ts");
  });
});

