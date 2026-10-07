import { describe, expect, it } from "vitest";
import { buildAsBuiltSnapshotRows } from "@/lib/utils/as-built-snapshots";

const FULL_A = "abcdef1234567890abcdef1234567890abcdef12";
const SHORT_A = FULL_A.slice(0, 7);

const SNAP = (id: string, commitSha: string, capturedAt = new Date("2026-09-05T10:00:00Z")) => ({
  id,
  projectId: "p1",
  commitSha,
  deploymentId: null,
  metadata: {},
  source: "production",
  sourceRef: null,
  capturedAt,
});

const DEP = (id: string, commitSha: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId: "p1",
  externalId: id,
  commitSha,
  state: "READY" as const,
  environment: "production",
  url: `https://${id}.example.com`,
  deployedAt: new Date("2026-09-05T11:00:00Z"),
  createdAt: new Date("2026-09-05T10:00:00Z"),
  ...extra,
});

describe("buildAsBuiltSnapshotRows · full/short SHA deployment linking (Round 3 #2/#7)", () => {
  it("links a snapshot to the deployment whose short SHA matches the full commit", () => {
    const rows = buildAsBuiltSnapshotRows(
      [SNAP("s1", FULL_A)],
      [],
      [DEP("dpl_1", SHORT_A)],
    );
    expect(rows[0].deployed).toBe(true);
    expect(rows[0].state).toBe("READY");
    expect(rows[0].environment).toBe("production");
    expect(rows[0].url).toBe("https://dpl_1.example.com");
    expect(rows[0].deployedAt).toBe("2026-09-05T11:00:00.000Z");
  });

  it("treats a snapshot without a matching deployment as a manual capture", () => {
    const rows = buildAsBuiltSnapshotRows(
      [SNAP("s1", FULL_A)],
      [],
      [DEP("other", "9999999999999999999999999999999999999999")],
    );
    expect(rows[0].deployed).toBe(false);
    expect(rows[0].state).toBe("manual");
    expect(rows[0].url).toBeNull();
    expect(rows[0].deployedAt).toBeNull();
  });

  it("uses the most recent matching deployment from the (deployedAt desc) pool", () => {
    const older = DEP("dpl_old", SHORT_A, { deployedAt: new Date("2026-09-01T00:00:00Z") });
    const newer = DEP("dpl_new", SHORT_A, { deployedAt: new Date("2026-09-04T00:00:00Z") });
    const rows = buildAsBuiltSnapshotRows([SNAP("s1", FULL_A)], [], [newer, older]);
    expect(rows[0].url).toBe("https://dpl_new.example.com");
  });

  it("attaches the first (id desc) deviation row per snapshot and maps its band", () => {
    const rows = buildAsBuiltSnapshotRows(
      [SNAP("s1", FULL_A)],
      [
        { id: "dev_new", snapshotId: "s1", score: 0.62, thresholdExceeded: true, method: "lexical", triggeredInspectionId: null },
        { id: "dev_old", snapshotId: "s1", score: 0.1, thresholdExceeded: false, method: "lexical", triggeredInspectionId: null },
      ],
      [],
    );
    expect(rows[0].deviation).toBe(0.62);
    expect(rows[0].deviationId).toBe("dev_new");
    expect(rows[0].band).toBe("major");
  });

  it("ignores deviations for other snapshots", () => {
    const rows = buildAsBuiltSnapshotRows(
      [SNAP("s1", FULL_A)],
      [{ id: "dev_other", snapshotId: "s2", score: 0.9, thresholdExceeded: true, method: "lexical", triggeredInspectionId: null }],
      [],
    );
    expect(rows[0].deviation).toBeNull();
    expect(rows[0].band).toBeNull();
  });
});