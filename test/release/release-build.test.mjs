import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PUBLISHED,
  buildMode,
  publishedFramework,
  releaseNotices,
} from "../../scripts/release/release-build.mjs";
import {
  packageTreeSha256,
  releaseDigest,
} from "../../scripts/release/published-framework.mjs";
import { release } from "./release-set.mjs";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

test("the build takes exactly one framework mode, and a release build no test flags", () => {
  assert.equal(buildMode(["--framework=local", "--tests"]), "local");
  assert.equal(buildMode(["--framework=published"]), "published");
  assert.throws(() => buildMode([]), /exactly one/);
  assert.throws(
    () => buildMode(["--framework=local", "--framework=published"]),
    /exactly one/,
  );
  assert.throws(() => buildMode(["--framework=checkout"]), /exactly one/);
  assert.throws(
    () => buildMode(["--framework=published", "--dev", "--integration"]),
    /takes no --dev, --integration/,
  );
});

test("release notices name each package by version, registry URL and integrity", () => {
  const text = releaseNotices(
    [
      {
        name: "@setu-ts/common",
        version: "0.12.0",
        resolved: "https://r/c.tgz",
        integrity: "sha512-x",
        license: "MIT\n\n",
      },
    ],
    "jsonc MIT\n",
  );
  assert.equal(
    text,
    "@setu-ts/common@0.12.0\nhttps://r/c.tgz\nsha512-x\n\nMIT\n\njsonc-parser\njsonc MIT\n",
  );
});

/** A root holding a verified published preparation; `change` breaks one part. */
async function preparedRoot(change = async () => {}) {
  const root = await mkdtemp(join(tmpdir(), "release-build-"));
  const dir = join(root, PUBLISHED);
  await mkdir(join(dir), { recursive: true });
  await mkdir(join(root, "scripts"), { recursive: true });
  await mkdir(join(root, "node_modules/jsonc-parser"), { recursive: true });
  await mkdir(join(root, "node_modules/@setu-ts/common/dist"), {
    recursive: true,
  });
  await writeFile(
    join(root, "node_modules/@setu-ts/common/dist/index.js"),
    "export {}",
  );
  await writeFile(
    join(root, "scripts/framework-release.json"),
    JSON.stringify(release),
  );
  await writeFile(
    join(root, "scripts/framework-pin.json"),
    JSON.stringify({ commit: release.commit, deno: release.deno }),
  );
  const entry = (name) => {
    const p = release.packages.find((x) => x.name === name);
    return { version: p.version, resolved: p.resolved, integrity: p.integrity };
  };
  await writeFile(
    join(root, "package-lock.json"),
    JSON.stringify({
      packages: {
        "node_modules/@setu-ts/common": entry("@setu-ts/common"),
        "node_modules/@setu-ts/diagnostics-plugin": entry(
          "@setu-ts/diagnostics-plugin",
        ),
      },
    }),
  );
  await writeFile(
    join(root, "node_modules/jsonc-parser/LICENSE.md"),
    "jsonc MIT",
  );
  const files = {
    "client.cjs": "module.exports={}",
    "recipes.json": "{}",
    "licenses.json": JSON.stringify([
      { ...release.packages[0], license: "MIT" },
    ]),
  };
  for (const [file, text] of Object.entries(files))
    await writeFile(join(dir, file), text);
  const provenance = {
    kind: "published",
    commit: release.commit,
    releaseSha256: releaseDigest(release),
    clientSha256: sha256(files["client.cjs"]),
    recipesSha256: sha256(files["recipes.json"]),
    licensesSha256: sha256(files["licenses.json"]),
    commonSha256: await packageTreeSha256(
      join(root, "node_modules/@setu-ts/common"),
    ),
  };
  await writeFile(join(dir, "provenance.json"), JSON.stringify(provenance));
  await change(root, dir, provenance);
  return root;
}

test("a verified preparation yields aliases into it, its catalog and its notices", async () => {
  const root = await preparedRoot();
  try {
    const result = await publishedFramework(root);
    assert.equal(
      result.alias["@setu-ts/diagnostics-plugin"],
      join(root, PUBLISHED, "client.cjs"),
    );
    assert.equal(
      result.alias["@setu-ts/common"],
      join(root, "node_modules/@setu-ts/common/dist/index.js"),
    );
    assert.equal(result.recipes, join(root, PUBLISHED, "recipes.json"));
    assert.match(
      result.notices,
      /^@setu-ts\/common@0\.12\.0\nhttps:\/\/registry\.npmjs\.org\//,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a local, stale, out-of-step or altered preparation is refused", async () => {
  const cases = [
    [
      async (_, dir, p) =>
        writeFile(
          join(dir, "provenance.json"),
          JSON.stringify({ ...p, kind: "local" }),
        ),
      /is "local", not published/,
    ],
    [
      async (_, dir) => writeFile(join(dir, "provenance.json"), "{}"),
      /is null, not published/,
    ],
    [
      async (_, dir, p) =>
        writeFile(
          join(dir, "provenance.json"),
          JSON.stringify({ ...p, commit: "d".repeat(40) }),
        ),
      /another commit/,
    ],
    [
      async (_, dir, p) =>
        writeFile(
          join(dir, "provenance.json"),
          JSON.stringify({ ...p, releaseSha256: "0".repeat(64) }),
        ),
      /another release set/,
    ],
    [
      async (root) => writeFile(join(root, "package-lock.json"), "{}"),
      /lock has no @setu-ts\/common/,
    ],
    [
      async (_, dir) => writeFile(join(dir, "client.cjs"), "changed"),
      /client\.cjs does not match/,
    ],
    [
      async (_, dir) => writeFile(join(dir, "recipes.json"), "[]"),
      /recipes\.json does not match/,
    ],
    // The aliased helper is checked, not only the lock's metadata.
    [
      async (root) =>
        writeFile(
          join(root, "node_modules/@setu-ts/common/dist/index.js"),
          "export const changed = 1",
        ),
      /installed @setu-ts\/common does not match/,
    ],
    [
      async (root) =>
        writeFile(
          join(root, "scripts/framework-pin.json"),
          JSON.stringify({ commit: "e".repeat(40), deno: "2.9.6" }),
        ),
      /release commit is not the pin/,
    ],
  ];
  for (const [change, pattern] of cases) {
    const root = await preparedRoot(change);
    try {
      await assert.rejects(publishedFramework(root), pattern);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
