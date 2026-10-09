// @vitest-environment jsdom
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  FoundationInspectView,
  FoundationViolationListRow,
} from "@/lib/actions/foundation";

/**
 * Parity between the two places one Foundation violation can be opened:
 *
 *   Surface A - the Inspect dialog on Drift (FoundationInspectDialog)
 *   Surface B - the expanded row on the Foundation Violations page
 *                (FoundationCycleCard, "View details")
 *
 * These tests do not pin either surface's layout. Each asserts that a specific
 * fact is present on BOTH, so removing it from one surface, or adding a fact to
 * one without the other, fails here.
 */

const inspectMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/foundation", () => ({
  getFoundationInspectAction: (...args: unknown[]) => inspectMock(...args),
  getFoundationLifecycleAction: vi.fn(async () => ({ state: "events", events: [] })),
  resolveFoundationViolationAction: vi.fn(async () => ({ ok: true })),
}));

import { FoundationInspectDialog } from "@/components/inspect/foundation-inspect-dialog";
import { FoundationCycleCard } from "@/components/foundation/foundation-cycle-card";

const FULL_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const FIRST_SHA = "f00dfeedcafebabe1111222233334444aaaabbbb";
const LATEST_SHA = "9999888877776666555544443333222211110000";

const MATCHED = ["src/billing/charge.ts", "src/billing/refund.ts"];
const EXAMINED = ["src/billing/charge.ts", "src/billing/index.ts"];

const OPEN_VIEW: FoundationInspectView = {
  id: "v1",
  rule: "Never call the payment provider outside the billing module",
  status: "open",
  cycle: 1,
  isRuleActive: true,
  verdict: "violated",
  method: "ai",
  evaluator: "foundation-evaluator-v2",
  summary: "charge.ts calls the provider SDK directly.",
  matchedFiles: MATCHED,
  examinedPaths: EXAMINED,
  detectedAt: new Date().toISOString(),
  firstCommitSha: FIRST_SHA,
  latestCommitSha: LATEST_SHA,
  branches: [{ name: "release/2026-10", commitSha: FULL_SHA, readable: true }],
  coverageComplete: false,
  unknownBecause: "rate limited",
  evidenceCommits: [{ sha: "bbbbbbb1234567", message: "Inline the refund call" }],
  commit: {
    sha: FULL_SHA,
    message: "Call the provider from the charge handler",
    author: "Ada Lovelace",
    branch: "feature/fast-charge",
  },
  diffs: [{ path: "src/billing/charge.ts", status: "modified", patch: "+provider.charge(amount)" }],
  diffsUnavailable: null,
  closure: null,
  resolution: null,
};

function rowFor(view: FoundationInspectView): FoundationViolationListRow {
  return {
    id: view.id,
    rule: view.rule,
    status: view.status,
    cycle: view.cycle,
    isRuleActive: view.isRuleActive,
    createdAt: view.detectedAt,
    detection: {
      method: view.method,
      verdict: view.verdict,
      summary: view.summary,
      matchedFiles: view.matchedFiles,
      detectedAt: view.detectedAt,
      firstCommitSha: view.firstCommitSha,
      latestCommitSha: view.latestCommitSha,
      latestCommitMessage: view.commit?.message ?? null,
      examinedPaths: view.examinedPaths,
    },
    resolution: view.resolution,
  };
}

/** The text each surface shows for one violation. */
async function textOnBothSurfaces(view: FoundationInspectView) {
  inspectMock.mockResolvedValue(view);

  render(
    <FoundationInspectDialog
      violationId={view.id}
      projectId="p1"
      rule={view.rule}
      open
      onOpenChange={() => {}}
    />,
  );
  await screen.findByText(view.rule);
  const dialogText = document.body.textContent ?? "";
  cleanup();

  render(<FoundationCycleCard cycle={rowFor(view)} projectId="p1" showActions />);
  fireEvent.click(screen.getByRole("button", { name: /view details/i }));
  // The recorded evidence loads when the row opens.
  await screen.findByTestId("recorded-evidence");
  await waitFor(() => {
    expect(screen.queryByText(/Reading the recorded evidence/)).toBeNull();
  });
  const rowText = document.body.textContent ?? "";
  cleanup();

  return { dialogText, rowText };
}

afterEach(() => {
  cleanup();
  inspectMock.mockReset();
});

describe("Foundation violation facts are the same on both surfaces", () => {
  it("shows the recorded evidence of an open violation on both", async () => {
    const { dialogText, rowText } = await textOnBothSurfaces(OPEN_VIEW);

    const facts: Record<string, string> = {
      rule: OPEN_VIEW.rule,
      summary: OPEN_VIEW.summary!,
      verdict: "violated",
      "evaluator": OPEN_VIEW.evaluator!,
      "matched file": MATCHED[1],
      "examined path": EXAMINED[1],
      "offending commit sha": FULL_SHA,
      "offending commit message": OPEN_VIEW.commit!.message,
      "commit author": OPEN_VIEW.commit!.author,
      "commit branch": OPEN_VIEW.commit!.branch,
      "first breaching commit": FIRST_SHA.slice(0, 7),
      "latest breaching commit": LATEST_SHA.slice(0, 7),
      "commit cited by the evaluator": OPEN_VIEW.evidenceCommits[0].message,
      "diff path": "src/billing/charge.ts",
      "diff patch": "+provider.charge(amount)",
      "branch examined": "release/2026-10",
      "coverage reason": "rate limited",
      "detected time": "Detected",
    };

    for (const [name, text] of Object.entries(facts)) {
      expect(dialogText, `${name} missing from the Inspect dialog`).toContain(text);
      expect(rowText, `${name} missing from the violations-page row`).toContain(text);
    }
  });

  it("states why the diff is missing on both when GitHub could not be read", async () => {
    const view: FoundationInspectView = {
      ...OPEN_VIEW,
      diffs: [],
      diffsUnavailable: "GitHub is not connected for this workspace, so the commit diff cannot be read.",
    };
    const { dialogText, rowText } = await textOnBothSurfaces(view);

    expect(dialogText).toContain(view.diffsUnavailable!);
    expect(rowText).toContain(view.diffsUnavailable!);
  });

  it("shows a resolved cycle's proof on both", async () => {
    const view: FoundationInspectView = {
      ...OPEN_VIEW,
      status: "resolved",
      closure: { method: "current_state", note: null, resolvedAt: new Date().toISOString() },
      resolution: {
        method: "current_state",
        resolvedBy: "current_state",
        resolvedAt: new Date().toISOString(),
        note: null,
        resolutionCommitSha: null,
        humanProof: null,
        automaticProof: {
          mode: "default-branch",
          ref: "main",
          verifiedCommit: "c0ffee0123456789",
          verifiedTree: "7e0e0123456789ab",
          ancestry: "descendant",
          detectionCommitSha: FULL_SHA,
          pathsExamined: 42,
          pathsSample: ["src/billing/gateway.ts"],
          contentReads: 7,
          note: "Checked the default branch tip.",
          decidedAt: null,
        },
      },
    };
    const { dialogText, rowText } = await textOnBothSurfaces(view);

    for (const text of [
      "c0ffee0", // verified commit, short
      "descendant", // relation to detection
      "Paths examined42", // label and value, so a stray "42" cannot satisfy it
      "src/billing/gateway.ts", // proof path sample
      "Checked the default branch tip.", // proof note
    ]) {
      expect(dialogText, `${text} missing from the Inspect dialog`).toContain(text);
      expect(rowText, `${text} missing from the violations-page row`).toContain(text);
    }
  });

  it("shows who recorded a dismissal, and the reason, on both", async () => {
    const view: FoundationInspectView = {
      ...OPEN_VIEW,
      status: "resolved",
      closure: {
        method: "human_dismissed",
        note: "Generated file, not our code.",
        resolvedAt: new Date().toISOString(),
      },
      resolution: {
        method: "human_dismissed",
        resolvedBy: "user:abc",
        resolvedAt: new Date().toISOString(),
        note: "Generated file, not our code.",
        resolutionCommitSha: null,
        automaticProof: null,
        humanProof: { resolvedBy: "user:abc", reasonLength: 30, decidedAt: null },
      },
    };
    const { dialogText, rowText } = await textOnBothSurfaces(view);

    for (const text of ["Generated file, not our code.", "user:abc", "false positive"]) {
      expect(dialogText, `${text} missing from the Inspect dialog`).toContain(text);
      expect(rowText, `${text} missing from the violations-page row`).toContain(text);
    }
  });

  it("does not read the diff until the row is expanded", () => {
    render(<FoundationCycleCard cycle={rowFor(OPEN_VIEW)} projectId="p1" showActions />);
    expect(inspectMock).not.toHaveBeenCalled();
  });
});
