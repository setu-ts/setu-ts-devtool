// The D04 evidence checker (plans/d04-release.md, "Egress, stress, crash, and
// cleanup exercises" and "CI and executable qualification commands"):
// every required row must exist, validate against the evidence schema, pass,
// and name the candidate and the release set. Missing evidence is an open
// row, never a skip. Writes evidence/acceptance.json.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateEvidence } from "./evidence.mjs";

export const RELEASE = ".tmp/release/d04";
/** The qualified desktop products; each needs every per-product row. */
export const PRODUCTS = ["code-oss", "cursor"];

/** The editor each desktop product must identify as. */
export const APP_NAMES = {
  "code-oss": "Code - OSS",
  cursor: "Cursor",
};

/** Every required row, with the product and context its record must name. */
export function requiredRows(products = PRODUCTS) {
  const rows = [];
  const desktop = (product, context) => ({
    product,
    context,
    appName: APP_NAMES[product] ?? null,
  });
  for (const product of products) {
    for (const fixture of [
      "d04-deno",
      "d04-node",
      "d04-deno-ws",
      "d04-node-ws",
    ])
      rows.push({
        id: `${product} trusted ${fixture}`,
        path: `hosts/${product}/trusted-${fixture}.json`,
        ...desktop(product, "trusted"),
      });
    rows.push({
      id: `${product} restricted`,
      path: `hosts/${product}/restricted.json`,
      ...desktop(product, "restricted"),
    });
    rows.push({
      id: `${product} virtual`,
      path: `hosts/${product}/virtual.json`,
      ...desktop(product, "virtual"),
    });
    // Workspace Trust off: the product must refuse by itself.
    rows.push({
      id: `${product} trust-off`,
      path: `hosts/${product}/trust-off.json`,
      ...desktop(product, "trust-off"),
    });
    rows.push({
      id: `${product} normal cleanup`,
      path: `process/${product}-normal.json`,
      ...desktop(product, "trusted"),
    });
    for (const fixture of ["d04-deno", "d04-node"])
      rows.push({
        id: `${product} egress ${fixture}`,
        path: `network/${product}-trusted-${fixture}.json`,
        ...desktop(product, "trusted"),
      });
  }
  // The plan runs crash and stress on Code OSS, the locally available product.
  for (const fixture of ["d04-deno-ws", "d04-node-ws"])
    rows.push({
      id: `code-oss crash ${fixture}`,
      path: `process/code-oss-crash-${fixture}.json`,
      ...desktop("code-oss", "trusted"),
    });
  rows.push({
    id: "code-oss stress",
    path: "stress/code-oss.json",
    ...desktop("code-oss", "trusted"),
  });
  rows.push({
    id: "web refusal",
    path: "hosts/web/web.json",
    product: "vscode-web",
    context: "web",
    appName: null,
  });
  for (const [id, file] of [
    ["nested npm workspace refusal", "nested-npm-workspace"],
    ["Bun lock refusal", "bun-lock"],
  ])
    rows.push({
      id,
      path: `refusal/${file}.json`,
      product: null,
      context: "refusal",
      appName: null,
      preCandidate: true,
    });
  return rows;
}

/** One row's status: pass, fail (with problems) or open (no evidence). */
export function rowStatus(row, record, { candidate, releaseSha256 }) {
  if (record === undefined)
    return { ...row, status: "open", problems: ["no evidence"] };
  if (record === null)
    return { ...row, status: "fail", problems: ["unreadable evidence"] };
  const problems = validateEvidence(record);
  if (record.result !== "pass") problems.push(`result ${record.result}`);
  if (record.releaseSetSha256 !== releaseSha256)
    problems.push("another release set");
  if (
    row.preCandidate
      ? record.candidateSha256 !== null && record.candidateSha256 !== candidate
      : record.candidateSha256 !== candidate
  )
    problems.push("another candidate");
  // The record must be the row's own product and context (review F2).
  if (record.product !== row.product)
    problems.push(
      `product ${JSON.stringify(record.product)}, not ${JSON.stringify(row.product)}`,
    );
  if (record.context !== row.context)
    problems.push(
      `context ${JSON.stringify(record.context)}, not ${JSON.stringify(row.context)}`,
    );
  if (row.appName !== null) {
    const runtime = record.detail?.runtime ?? null;
    if (runtime?.appName !== row.appName)
      problems.push(
        `the editor identified as ${JSON.stringify(runtime?.appName ?? null)}`,
      );
    if (
      !record.versions?.electron ||
      !record.versions?.node ||
      !record.versions?.editor
    )
      problems.push("incomplete editor versions");
    // Every desktop record names its build, so the distinct-build check
    // below cannot skip it.
    if (typeof runtime?.buildKey !== "string" || runtime.buildKey === "")
      problems.push("no editor build identity");
  }
  // A trust-off record must hold every phase the lane drives (review S3):
  // a record from an earlier harness lacks them.
  if (row.context === "trust-off") {
    // The lane's own detail, inside the record's (host-lanes.mjs).
    const detail = record.detail?.detail ?? {};
    if (!detail.startup?.includes?.("*"))
      problems.push("no activation at the editor's start");
    for (const phase of ["turnedOn", "hostRestarted"])
      if (detail[phase]?.launch === undefined)
        problems.push(`no ${phase} phase`);
  }
  return {
    ...row,
    status: problems.length ? "fail" : "pass",
    problems,
    sourceCommit: record.sourceCommit ?? null,
    buildKey: record.detail?.runtime?.buildKey ?? null,
  };
}

/**
 * The acceptance record from the evidence tree. `read(path)` returns the
 * parsed JSON, undefined when absent, or null when it cannot be parsed.
 */
export async function acceptance(read, { products = PRODUCTS } = {}) {
  const sum = await read("setu-ts-devtool-0.0.2.sha256", "text");
  const recorded =
    /^([0-9a-f]{64})  setu-ts-devtool-0\.0\.2\.vsix\n$/.exec(sum ?? "")?.[1] ??
    null;
  // The archive itself is hashed; the .sha256 file must agree (review F2).
  const archive = await read("setu-ts-devtool-0.0.2.vsix", "buffer");
  const candidate = archive
    ? createHash("sha256").update(archive).digest("hex")
    : null;
  const provenance = await read("framework-provenance.json");
  const releaseSha256 = provenance?.releaseSha256 ?? null;
  const problems = [];
  if (candidate === null) problems.push("no candidate archive");
  else if (recorded !== candidate)
    problems.push("the .sha256 file does not match the archive");
  if (releaseSha256 === null) problems.push("no framework provenance");
  const audit = await read("package-audit.json");
  if (audit?.result !== "pass" || audit?.sha256 !== candidate)
    problems.push("the package audit did not pass for the candidate");
  const reproduced = await read("reproducibility.json");
  if (reproduced?.identical !== true || reproduced?.a?.sha256 !== candidate)
    problems.push("reproducibility is not proven for the candidate");
  const rows = [];
  for (const row of requiredRows(products))
    rows.push(
      rowStatus(row, await read(`evidence/${row.path}`), {
        candidate,
        releaseSha256,
      }),
    );
  // Two products that report one build count once (plan; review F1).
  const builds = new Map();
  for (const row of rows)
    if (row.buildKey && row.product)
      builds.set(
        row.buildKey,
        new Set([...(builds.get(row.buildKey) ?? []), row.product]),
      );
  for (const [key, owners] of builds)
    if (owners.size > 1)
      problems.push(`${[...owners].join(" and ")} report one build (${key})`);
  const counts = { pass: 0, fail: 0, open: 0 };
  for (const row of rows) counts[row.status]++;
  return {
    candidate,
    releaseSha256,
    package: {
      audit: audit?.result ?? null,
      reproducible: reproduced?.identical === true,
    },
    counts,
    releasable: problems.length === 0 && counts.fail === 0 && counts.open === 0,
    problems,
    rows,
  };
}

/** Reads a file under the release directory for acceptance(). */
export function reader(root) {
  return async (path, kind = "json") => {
    let text;
    try {
      if (kind === "buffer") return await readFile(join(root, RELEASE, path));
      text = await readFile(join(root, RELEASE, path), "utf8");
    } catch {
      return undefined;
    }
    if (kind === "text") return text;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
}

/* c8 ignore start -- thin CLI over the tested functions */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const result = await acceptance(reader(root));
  await writeFile(
    join(root, RELEASE, "evidence/acceptance.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  for (const row of result.rows)
    if (row.status !== "pass")
      console.log(
        `${row.status.toUpperCase()} ${row.id}: ${row.problems.join("; ")}`,
      );
  for (const problem of result.problems) console.log(`FAIL ${problem}`);
  console.log(
    `${result.releasable ? "releasable" : "NOT releasable"}: ${result.counts.pass} pass, ${result.counts.fail} fail, ${result.counts.open} open (${result.candidate})`,
  );
  if (!result.releasable) process.exitCode = 1;
}
/* c8 ignore stop */
