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

import { createHash } from "node:crypto";

const ARCHIVE = Buffer.from("the candidate archive");
const CANDIDATE = createHash("sha256").update(ARCHIVE).digest("hex");
const RELEASE = "b".repeat(64);
const APPS = { "code-oss": "Code - OSS", cursor: "Cursor" };
const record = (overrides = {}) => {
  const product = overrides.product ?? "code-oss";
  return {
    candidateSha256: CANDIDATE,
    releaseSetSha256: RELEASE,
    sourceCommit: "c".repeat(40),
    fixtureSha256: null,
    command: ["npm", "run", "x"],
    exitStatus: 0,
    startedAt: "2026-11-16T01:00:00Z",
    endedAt: "2026-11-16T01:01:00Z",
    product,
    versions: {
      editor: "1.138.0",
      node: "24.19.0",
      electron: "42.11.18",
      os: "linux",
      arch: "x64",
    },
    context: "trusted",
    bounds: {},
    cleanup: "complete",
    logs: [],
    result: "pass",
    detail: {
      runtime: { appName: APPS[product] ?? null, buildKey: `build-${product}` },
    },
    ...overrides,
  };
};
/** A record that matches its row's product and context. */
const forRow = ({ product, context, preCandidate }, overrides = {}) =>
  record({
    product,
    context,
    ...(preCandidate ? { candidateSha256: null } : {}),
    ...(product === "vscode-web" || product === null
      ? {
          versions: {
            editor: null,
            node: null,
            electron: null,
            os: "linux",
            arch: "x64",
          },
          detail: {},
        }
      : {}),
    ...(context === "trust-off"
      ? {
          detail: {
            runtime: {
              appName: APPS[product] ?? null,
              buildKey: `build-${product}`,
            },
            // The lane's own detail, inside the record's.
            detail: {
              startup: ["*"],
              turnedOn: { launch: { dialog: null } },
              hostRestarted: { launch: { dialog: null } },
            },
          },
        }
      : {}),
    ...overrides,
  });

test("every product needs every per-product row; shared rows once", () => {
  const rows = requiredRows(["p"]);
  assert.deepEqual(rows.filter(({ id }) => id.startsWith("p ")).length, 10);
  assert.ok(
    rows.some(
      ({ path, context }) =>
        path === "hosts/p/trust-off.json" && context === "trust-off",
    ),
  );
  assert.ok(rows.some(({ path }) => path === "hosts/web/web.json"));
  assert.ok(
    rows.find(({ path }) => path === "refusal/bun-lock.json").preCandidate,
  );
  assert.equal(requiredRows().length, 26);
});

test("a row passes only with valid, passing evidence for the candidate and release set", () => {
  const context = { candidate: CANDIDATE, releaseSha256: RELEASE };
  const row = requiredRows().find(({ id }) => id === "code-oss restricted");
  const good = forRow(row);
  assert.equal(rowStatus(row, good, context).status, "pass");
  assert.equal(rowStatus(row, good, context).buildKey, "build-code-oss");
  assert.deepEqual(rowStatus(row, undefined, context).problems, [
    "no evidence",
  ]);
  assert.equal(rowStatus(row, undefined, context).status, "open");
  assert.equal(rowStatus(row, null, context).status, "fail");
  assert.deepEqual(
    rowStatus(row, forRow(row, { result: "fail", exitStatus: 1 }), context)
      .problems,
    ["result fail"],
  );
  assert.deepEqual(
    rowStatus(row, forRow(row, { releaseSetSha256: "d".repeat(64) }), context)
      .problems,
    ["another release set"],
  );
  assert.deepEqual(
    rowStatus(row, forRow(row, { candidateSha256: "e".repeat(64) }), context)
      .problems,
    ["another candidate"],
  );
  assert.match(
    rowStatus(row, forRow(row, { context: "cloud" }), context).problems.join(),
    /context is invalid/,
  );
  // Review F2: a record of another product or context is not the row's.
  assert.deepEqual(
    rowStatus(row, forRow(row, { context: "trusted" }), context).problems,
    ['context "trusted", not "restricted"'],
  );
  const cursor = requiredRows().find(({ id }) => id === "cursor restricted");
  assert.deepEqual(rowStatus(cursor, good, context).problems, [
    'product "code-oss", not "cursor"',
    'the editor identified as "Code - OSS"',
  ]);
  // Review F1: the running editor must identify as the row's product.
  assert.deepEqual(
    rowStatus(row, forRow(row, { detail: {} }), context).problems,
    ["the editor identified as null", "no editor build identity"],
  );
  assert.deepEqual(
    rowStatus(
      row,
      forRow(row, { versions: { ...good.versions, electron: null } }),
      context,
    ).problems,
    ["incomplete editor versions"],
  );
  assert.equal(
    rowStatus(row, forRow(row, { detail: {} }), context).buildKey,
    null,
  );
  // A desktop record without a build identity cannot escape the
  // distinct-build check.
  for (const buildKey of [undefined, "", 7])
    assert.deepEqual(
      rowStatus(
        row,
        forRow(row, {
          detail: { runtime: { appName: "Code - OSS", buildKey } },
        }),
        context,
      ).problems,
      ["no editor build identity"],
    );
  // Rows without an editor ignore the runtime; pre-candidate rows may omit it.
  const web = requiredRows().find(({ id }) => id === "web refusal");
  assert.equal(rowStatus(web, forRow(web), context).status, "pass");
  // Review S3: a trust-off record needs every phase the lane drives.
  const off = requiredRows().find(({ id }) => id === "cursor trust-off");
  const full = forRow(off);
  assert.equal(rowStatus(off, full, context).status, "pass");
  const { startup, turnedOn, hostRestarted, ...earlier } = full.detail.detail;
  assert.deepEqual(
    rowStatus(
      off,
      forRow(off, { detail: { ...full.detail, detail: earlier } }),
      context,
    ).problems,
    [
      "no activation at the editor's start",
      "no turnedOn phase",
      "no hostRestarted phase",
    ],
  );
  assert.deepEqual(
    rowStatus(
      off,
      forRow(off, {
        detail: {
          ...full.detail,
          detail: { ...full.detail.detail, startup: ["onCommand"] },
        },
      }),
      context,
    ).problems,
    ["no activation at the editor's start"],
  );
  const pre = requiredRows().find(({ id }) => id === "Bun lock refusal");
  assert.equal(rowStatus(pre, forRow(pre), context).status, "pass");
  assert.equal(
    rowStatus(pre, forRow(pre, { candidateSha256: CANDIDATE }), context).status,
    "pass",
  );
  assert.equal(
    rowStatus(pre, forRow(pre, { candidateSha256: "e".repeat(64) }), context)
      .status,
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
      typeof content === "string" || Buffer.isBuffer(content)
        ? content
        : JSON.stringify(content),
    );
  }
  return root;
}

test("acceptance is releasable only when the package and every row pass", async () => {
  const base = {
    "setu-ts-devtool-0.0.1.vsix": ARCHIVE,
    "setu-ts-devtool-0.0.1.sha256": `${CANDIDATE}  setu-ts-devtool-0.0.1.vsix\n`,
    "framework-provenance.json": { releaseSha256: RELEASE },
    "package-audit.json": { result: "pass", sha256: CANDIDATE },
    "reproducibility.json": { identical: true, a: { sha256: CANDIDATE } },
  };
  for (const row of requiredRows()) base[`evidence/${row.path}`] = forRow(row);
  const root = await tree(base);
  try {
    const passed = await acceptance(reader(root));
    assert.deepEqual(passed.problems, []);
    assert.equal(passed.releasable, true);
    assert.deepEqual(passed.counts, { pass: 26, fail: 0, open: 0 });
    const codeOnly = await acceptance(reader(root), {
      products: ["code-oss"],
    });
    assert.deepEqual(codeOnly.counts, { pass: 16, fail: 0, open: 0 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  // Review F1: rows of another product run on the Code - OSS build count once.
  const same = { ...base };
  for (const row of requiredRows(["cursor"]))
    if (row.product === "cursor")
      same[`evidence/${row.path}`] = forRow(row, {
        detail: {
          runtime: {
            appName: "Cursor",
            buildKey: "build-code-oss",
          },
        },
      });
  const shared = await tree(same);
  try {
    const result = await acceptance(reader(shared));
    assert.equal(result.releasable, false);
    assert.deepEqual(result.problems, [
      "code-oss and cursor report one build (build-code-oss)",
    ]);
  } finally {
    await rm(shared, { recursive: true, force: true });
  }
  // Only a Boolean true proves reproducibility.
  const stringly = await tree({
    ...base,
    "reproducibility.json": { identical: "false", a: { sha256: CANDIDATE } },
  });
  try {
    const result = await acceptance(reader(stringly));
    assert.equal(result.releasable, false);
    assert.deepEqual(result.problems, [
      "reproducibility is not proven for the candidate",
    ]);
  } finally {
    await rm(stringly, { recursive: true, force: true });
  }
  // Review F2: the archive is hashed; a .sha256 naming it is not enough.
  const swapped = await tree({
    ...base,
    "setu-ts-devtool-0.0.1.vsix": "other",
  });
  try {
    const result = await acceptance(reader(swapped));
    assert.equal(result.releasable, false);
    assert.ok(
      result.problems.includes("the .sha256 file does not match the archive"),
    );
  } finally {
    await rm(swapped, { recursive: true, force: true });
  }
  const broken = await tree({
    "setu-ts-devtool-0.0.1.sha256": "garbage",
    "package-audit.json": { result: "fail" },
    "evidence/hosts/code-oss/restricted.json": "{",
  });
  try {
    const result = await acceptance(reader(broken));
    assert.deepEqual(result.problems, [
      "no candidate archive",
      "no framework provenance",
      "the package audit did not pass for the candidate",
      "reproducibility is not proven for the candidate",
    ]);
    assert.equal(
      result.rows.find(({ id }) => id === "code-oss restricted").status,
      "fail",
    );
  } finally {
    await rm(broken, { recursive: true, force: true });
  }
});
