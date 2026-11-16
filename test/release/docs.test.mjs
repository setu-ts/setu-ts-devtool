import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const read = (path) => readFile(path, "utf8");

test("the validation record names one candidate and carries all eighteen ledger rows", async () => {
  const text = await read("docs/d04-validation.md");
  const candidates = new Set(
    [...text.matchAll(/`([0-9a-f]{64})`/g)].map(([, hash]) => hash),
  );
  assert.equal(candidates.size, 1, "exactly one full candidate digest");
  const [candidate] = candidates;
  for (let id = 1; id <= 18; id++) {
    const row = new RegExp(
      `^\\| S${String(id).padStart(2, "0")} \\|.*\\| \`${candidate.slice(0, 8)}\` \\|`,
      "m",
    );
    assert.match(text, row, `S${id} names the candidate`);
  }
  // When this machine holds the release records, they must agree.
  const sum = await read(".tmp/release/d04/setu-ts-devtool-0.0.1.sha256").catch(
    () => null,
  );
  if (sum !== null) assert.equal(sum.slice(0, 64), candidate);
});

test("the packaged README carries no digest", async () => {
  assert.doesNotMatch(await read("README.md"), /\b[0-9a-f]{64}\b/);
});

test("workflow actions are pinned to full commit hashes", async () => {
  for (const file of await readdir(".github/workflows")) {
    const text = await read(`.github/workflows/${file}`);
    for (const [, action, ref] of text.matchAll(/uses: ([\w./-]+)@(\S+)/g))
      assert.match(ref, /^[0-9a-f]{40}$/, `${file}: ${action}@${ref}`);
  }
  const ci = await read(".github/workflows/ci.yml");
  assert.match(ci, /^ {2}linux:$/m);
  assert.match(ci, /^ {2}release-static:$/m);
});

test("every document and plan is in the formatter's lists", async () => {
  const scripts = JSON.parse(await read("package.json")).scripts;
  const documents = [
    ...(await readdir("docs"))
      .filter((name) => name.endsWith(".md"))
      .map((name) => `docs/${name}`),
    ...(await readdir("plans"))
      .filter((name) => name.endsWith(".md"))
      .map((name) => `plans/${name}`),
    "README.md",
    "ROADMAP.md",
  ];
  const missing = documents.filter(
    (path) =>
      path !== "docs/framework-addons.md" &&
      !scripts["format:check"].split(" ").includes(path),
  );
  assert.deepEqual(missing, []);
  assert.equal(
    scripts.format.replace("--write", "--check"),
    scripts["format:check"],
  );
});
