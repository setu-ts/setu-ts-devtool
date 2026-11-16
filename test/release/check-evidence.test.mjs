import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  acceptance,
  reader,
  requiredRows,
  rowStatus,
} from "../../scripts/release/check-evidence.mjs";

const CANDIDATE = "a".repeat(64);
const RELEASE = "b".repeat(64);
const record = (overrides = {}) => ({
  candidateSha256: CANDIDATE,
  releaseSetSha256: RELEASE,
  sourceCommit: "c".repeat(40),
  fixtureSha256: null,
  command: ["npm", "run", "x"],
  exitStatus: 0,
  startedAt: "2026-11-16T01:00:00Z",
  endedAt: "2026-11-16T01:01:00Z",
  product: "code-oss",
  versions: {
    editor: "1.138.0",
    node: null,
    electron: null,
    os: "linux",
    arch: "x64",
  },
  context: "trusted",
  bounds: {},
  cleanup: "complete",
  logs: [],
  result: "pass",
  ...overrides,
});

test("every product needs every per-product row; shared rows once", () => {
  const rows = requiredRows(["p"]);
  assert.deepEqual(rows.filter(({ id }) => id.startsWith("p ")).length, 9);
  assert.ok(rows.some(({ path }) => path === "hosts/web/web.json"));
  assert.ok(
    rows.find(({ path }) => path === "refusal/bun-lock.json").preCandidate,
  );
  assert.equal(requiredRows().length, 24);
});

test("a row passes only with valid, passing evidence for the candidate and release set", () => {
  const context = { candidate: CANDIDATE, releaseSha256: RELEASE };
  const row = { id: "r", path: "x.json" };
  assert.equal(rowStatus(row, record(), context).status, "pass");
  assert.deepEqual(rowStatus(row, undefined, context).problems, [
    "no evidence",
  ]);
  assert.equal(rowStatus(row, undefined, context).status, "open");
  assert.equal(rowStatus(row, null, context).status, "fail");
  assert.deepEqual(
    rowStatus(row, record({ result: "fail", exitStatus: 1 }), context).problems,
    ["result fail"],
  );
  assert.deepEqual(
    rowStatus(row, record({ releaseSetSha256: "d".repeat(64) }), context)
      .problems,
    ["another release set"],
  );
  assert.deepEqual(
    rowStatus(row, record({ candidateSha256: "e".repeat(64) }), context)
      .problems,
    ["another candidate"],
  );
  assert.match(
    rowStatus(row, record({ context: "cloud" }), context).problems.join(),
    /context is invalid/,
  );
  const pre = { ...row, preCandidate: true };
  assert.equal(
    rowStatus(
      pre,
      record({ candidateSha256: null, context: "refusal" }),
      context,
    ).status,
    "pass",
  );
  assert.equal(
    rowStatus(pre, record({ candidateSha256: "e".repeat(64) }), context).status,
    "fail",
  );
});

async function tree(files) {
  const root = await mkdtemp(join(tmpdir(), "evidence-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, ".tmp/release/d04", path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(
      full,
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  return root;
}

test("acceptance is releasable only when the package and every row pass", async () => {
  const base = {
    "setu-ts-devtool-0.0.1.sha256": `${CANDIDATE}  setu-ts-devtool-0.0.1.vsix\n`,
    "framework-provenance.json": { releaseSha256: RELEASE },
    "package-audit.json": { result: "pass", sha256: CANDIDATE },
    "reproducibility.json": { identical: true, a: { sha256: CANDIDATE } },
  };
  for (const { path, preCandidate } of requiredRows(["p"]))
    base[`evidence/${path}`] = record(
      preCandidate ? { candidateSha256: null, context: "refusal" } : {},
    );
  const root = await tree(base);
  try {
    const passed = await acceptance(reader(root), { products: ["p"] });
    assert.equal(passed.releasable, true);
    assert.deepEqual(passed.counts, { pass: 15, fail: 0, open: 0 });
    const withVsCode = await acceptance(reader(root), { products: ["p", "q"] });
    assert.equal(withVsCode.releasable, false);
    assert.equal(withVsCode.counts.open, 9);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  const broken = await tree({
    "setu-ts-devtool-0.0.1.sha256": "garbage",
    "package-audit.json": { result: "fail" },
    "evidence/hosts/p/restricted.json": "{",
  });
  try {
    const result = await acceptance(reader(broken), { products: ["p"] });
    assert.deepEqual(result.problems, [
      "no candidate checksum",
      "no framework provenance",
      "the package audit did not pass for the candidate",
      "reproducibility is not proven for the candidate",
    ]);
    assert.equal(
      result.rows.find(({ id }) => id === "p restricted").status,
      "fail",
    );
  } finally {
    await rm(broken, { recursive: true, force: true });
  }
});
