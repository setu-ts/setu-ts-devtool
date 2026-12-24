import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// c8 lists unexecuted files through glob and minimatch. With versions that do
// not fit together it drops them silently, and the per-file gate with them.
test("the per-file coverage gate fails a source file that no test runs", async () => {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/coverage-tool-"));
  try {
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src/used.mjs"), "export const used = 1;\n");
    await writeFile(
      join(root, "src/unused.mjs"),
      "export const unused = () => 1;\n",
    );
    await writeFile(join(root, "run.mjs"), 'import "./src/used.mjs";\n');
    await writeFile(
      join(root, "c8.json"),
      JSON.stringify({
        all: true,
        src: ["src"],
        include: ["src/**/*.mjs"],
        reporter: ["text"],
        tempDirectory: "raw",
        checkCoverage: true,
        perFile: true,
        lines: 90,
      }),
    );
    const result = spawnSync(
      process.execPath,
      [
        resolve("node_modules/c8/bin/c8.js"),
        "--config",
        "c8.json",
        process.execPath,
        "run.mjs",
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /lines \(0%\).*src\/unused\.mjs/);
    assert.doesNotMatch(result.stderr, /src\/used\.mjs/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
