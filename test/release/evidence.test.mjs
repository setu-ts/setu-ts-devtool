import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEvidence } from "../../scripts/release/evidence.mjs";

const record = {
  candidateSha256: "a".repeat(64),
  releaseSetSha256: "b".repeat(64),
  sourceCommit: "c".repeat(40),
  fixtureSha256: null,
  command: ["npm", "run", "audit:vsix"],
  exitStatus: 0,
  startedAt: "2026-11-12T10:00:00.000Z",
  endedAt: "2026-11-12T10:00:01Z",
  product: "code-oss",
  versions: {
    editor: "1.138.0",
    node: "24.22.1",
    electron: null,
    os: "Linux 7.3.3",
    arch: "x64",
  },
  context: "trusted",
  bounds: { p95LatencyMs: 120 },
  cleanup: "complete",
  logs: ["hosts/code-oss/trusted.log"],
  result: "pass",
};

test("a complete record validates", () => {
  assert.deepEqual(validateEvidence(record), []);
  assert.deepEqual(
    validateEvidence({
      ...record,
      fixtureSha256: "d".repeat(64),
      product: null,
    }),
    [],
  );
});

test("missing, invalid and unknown fields are each reported", () => {
  assert.deepEqual(validateEvidence(null), ["record is not an object"]);
  assert.deepEqual(validateEvidence([]), ["record is not an object"]);
  const { cleanup: _, ...missing } = record;
  assert.deepEqual(validateEvidence(missing), ["cleanup is missing"]);
  for (const [field, value] of [
    ["candidateSha256", "A".repeat(64)],
    ["sourceCommit", "c".repeat(39)],
    ["command", []],
    ["command", [""]],
    ["exitStatus", 0.5],
    ["startedAt", "2026-11-12 10:00"],
    ["product", ""],
    ["versions", null],
    ["versions", { ...record.versions, node: 24 }],
    ["context", "cloud"],
    ["bounds", []],
    ["bounds", { rss: Infinity }],
    ["cleanup", "maybe"],
    ["logs", ["/abs/log"]],
    ["logs", ["../escape.log"]],
    ["logs", ["a/../../b"]],
    ["result", "skip"],
    // Strings only: RegExp.test would coerce these to matching text.
    ["sourceCommit", ["c".repeat(40)]],
    ["releaseSetSha256", ["b".repeat(64)]],
    ["candidateSha256", ["a".repeat(64)]],
    ["logs", [null]],
    // The pattern alone accepts impossible dates and times.
    ["startedAt", "2026-99-99T99:99:99Z"],
    ["startedAt", "2026-02-30T10:00:00Z"],
    ["endedAt", "2026-11-12T24:00:00.000Z"],
  ])
    assert.deepEqual(
      validateEvidence({ ...record, [field]: value }),
      [`${field} is invalid`],
      `${field}: ${JSON.stringify(value)}`,
    );
  assert.deepEqual(validateEvidence({ ...record, secret: "x" }), [
    "secret is not an evidence field",
  ]);
});

test("time order and a passing exit status are enforced", () => {
  assert.deepEqual(
    validateEvidence({ ...record, endedAt: "2026-11-12T09:59:59Z" }),
    ["endedAt precedes startedAt"],
  );
  assert.deepEqual(validateEvidence({ ...record, exitStatus: 1 }), [
    "a passing record has a non-zero exit status",
  ]);
  assert.deepEqual(
    validateEvidence({ ...record, exitStatus: 1, result: "fail" }),
    [],
  );
});

test("only a refusal record may precede the candidate, and detail is an object", () => {
  assert.deepEqual(
    validateEvidence({
      ...record,
      candidateSha256: null,
      context: "refusal",
      detail: { stage: "discovery" },
    }),
    [],
  );
  assert.deepEqual(validateEvidence({ ...record, candidateSha256: null }), [
    "only a refusal record may precede the candidate",
  ]);
  for (const detail of [null, [], "x"])
    assert.deepEqual(validateEvidence({ ...record, detail }), [
      "detail is invalid",
    ]);
});
