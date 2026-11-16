// The D04 evidence checker (plans/d04-release.md, "Egress, stress, crash, and
// cleanup exercises" and "CI and executable qualification commands"):
// every required row must exist, validate against the evidence schema, pass,
// and name the candidate and the release set. Missing evidence is an open
// row, never a skip. Writes evidence/acceptance.json.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateEvidence } from "./evidence.mjs";

export const RELEASE = ".tmp/release/d04";
/** The qualified desktop products; each needs every per-product row. */
export const PRODUCTS = ["code-oss", "vscode"];

/** Every required row: id, evidence path, and whether it may precede the candidate. */
export function requiredRows(products = PRODUCTS) {
  const rows = [];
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
      });
    rows.push({
      id: `${product} restricted`,
      path: `hosts/${product}/restricted.json`,
    });
    rows.push({
      id: `${product} virtual`,
      path: `hosts/${product}/virtual.json`,
    });
    rows.push({
      id: `${product} normal cleanup`,
      path: `process/${product}-normal.json`,
    });
    for (const fixture of ["d04-deno", "d04-node"])
      rows.push({
        id: `${product} egress ${fixture}`,
        path: `network/${product}-trusted-${fixture}.json`,
      });
  }
  // The plan runs crash and stress on Code OSS, the locally available product.
  rows.push({
    id: "code-oss crash d04-deno-ws",
    path: "process/code-oss-crash-d04-deno-ws.json",
  });
  rows.push({
    id: "code-oss crash d04-node-ws",
    path: "process/code-oss-crash-d04-node-ws.json",
  });
  rows.push({ id: "code-oss stress", path: "stress/code-oss.json" });
  rows.push({ id: "web refusal", path: "hosts/web/web.json" });
  rows.push({
    id: "nested npm workspace refusal",
    path: "refusal/nested-npm-workspace.json",
    preCandidate: true,
  });
  rows.push({
    id: "Bun lock refusal",
    path: "refusal/bun-lock.json",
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
  return {
    ...row,
    status: problems.length ? "fail" : "pass",
    problems,
    sourceCommit: record.sourceCommit ?? null,
  };
}

/**
 * The acceptance record from the evidence tree. `read(path)` returns the
 * parsed JSON, undefined when absent, or null when it cannot be parsed.
 */
export async function acceptance(read, { products = PRODUCTS } = {}) {
  const sum = await read("setu-ts-devtool-0.0.1.sha256", "text");
  const candidate =
    /^([0-9a-f]{64})  setu-ts-devtool-0\.0\.1\.vsix\n$/.exec(sum ?? "")?.[1] ??
    null;
  const provenance = await read("framework-provenance.json");
  const releaseSha256 = provenance?.releaseSha256 ?? null;
  const problems = [];
  if (candidate === null) problems.push("no candidate checksum");
  if (releaseSha256 === null) problems.push("no framework provenance");
  const audit = await read("package-audit.json");
  if (audit?.result !== "pass" || audit?.sha256 !== candidate)
    problems.push("the package audit did not pass for the candidate");
  const reproduced = await read("reproducibility.json");
  if (!reproduced?.identical || reproduced?.a?.sha256 !== candidate)
    problems.push("reproducibility is not proven for the candidate");
  const rows = [];
  for (const row of requiredRows(products))
    rows.push(
      rowStatus(row, await read(`evidence/${row.path}`), {
        candidate,
        releaseSha256,
      }),
    );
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
