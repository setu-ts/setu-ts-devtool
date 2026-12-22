import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  REPLICAS,
  compareReplicas,
  extract,
  listFiles,
  replicaBuild,
  replicaEnvironment,
  reproduce,
  step,
} from "../../scripts/release/reproduce-vsix.mjs";

async function scratch(run) {
  const root = await mkdtemp(join(tmpdir(), "reproduce-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** A committed repository with two tracked files and one ignored. */
async function repository(root) {
  const repo = join(root, "repo");
  await mkdir(join(repo, "d"), { recursive: true });
  const git = (...args) =>
    spawnSync("git", ["-C", repo, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
        GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
      },
    });
  git("init", "-q");
  await writeFile(join(repo, "a.txt"), "a");
  await writeFile(join(repo, "d/b.txt"), "b");
  await writeFile(join(repo, ".gitignore"), ".tmp/\n");
  git("add", ".");
  git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "x",
  );
  return repo;
}

test("a step returns output and throws on failure", () => {
  assert.equal(
    step("x", [], {}, () => ({ status: 0, stdout: "out" })),
    "out",
  );
  assert.equal(
    step("x", [], {}, () => ({ status: 0 })),
    "",
  );
  assert.throws(
    () => step("x", ["a"], {}, () => ({ status: 2, stderr: "bad" })),
    /x a exited with 2: bad/,
  );
  assert.throws(
    () => step("x", [], {}, () => ({ status: null, signal: "SIGKILL" })),
    /exited with SIGKILL/,
  );
  assert.throws(
    () => step("x", [], {}, () => ({ error: new Error("ENOENT") })),
    /failed to run: ENOENT/,
  );
});

test("replicas run in a fixed environment with the commit time", () => {
  assert.deepEqual(
    replicaEnvironment(1700000000, { PATH: "/b", HOME: "/h", SECRET: "x" }),
    {
      PATH: "/b",
      HOME: "/h",
      TZ: "UTC",
      LC_ALL: "C",
      SOURCE_DATE_EPOCH: "1700000000",
      PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
      NO_COLOR: "1",
    },
  );
  assert.equal(replicaEnvironment(1, {}).PATH, "");
  assert.equal(replicaEnvironment(1).TZ, "UTC");
});

test("an extraction holds exactly HEAD's tracked files", () =>
  scratch(async (root) => {
    const repo = await repository(root);
    await writeFile(join(repo, "untracked.txt"), "u");
    const dir = join(root, "replica");
    await mkdir(dir);
    await writeFile(join(dir, "stale.txt"), "old");
    await extract(repo, dir);
    assert.deepEqual(await listFiles(dir), [".gitignore", "a.txt", "d/b.txt"]);
    await assert.rejects(
      extract(join(root, "missing"), dir),
      /git archive failed/,
    );
  }));

/** A fake replica package-vsix module recording what it was asked. */
function fakePackage(calls, { hash = "h".repeat(64), mismatch = false } = {}) {
  return {
    CANONICAL: "out.vsix",
    sha256: (data) => `sha:${data}`,
    verifySourceManifest: async () => {
      calls.push("verify");
      if (mismatch)
        throw new Error("Replica file a.txt differs from the source manifest");
    },
    packageVsix: async (options) => {
      calls.push(`package:${options.status()}`);
      options.build(options.root);
      options.vsce("/staging", "/out");
      await writeFile(join(options.root, "out.vsix"), "zip");
      return hash;
    },
    releaseBuild: (root, run) =>
      run("node", ["scripts/build.mjs", "--framework=published"], {
        cwd: root,
      }),
    runVsce: (staging, file, options) =>
      options.spawn(process.execPath, [options.vsce, "package"], {
        env: options.env,
      }),
    readEntries: async () => new Map([["extension/package.json", "{}"]]),
  };
}

test("a replica is verified, then installed, prepared, built and packaged", () =>
  scratch(async (root) => {
    const calls = [];
    const commands = [];
    const run = (command, args, options) => {
      commands.push({
        command: command === process.execPath ? "node" : command,
        args,
        env: options.env,
      });
      return { status: 0, stdout: "" };
    };
    const result = await replicaBuild(
      root,
      { commitTime: 42, files: [] },
      {
        frameworkCheckout: "/framework",
        run,
        importModule: async () => fakePackage(calls),
        resolveFrom: (_, name) => join(root, "node_modules", name, "index.js"),
      },
    );
    assert.deepEqual(calls, ["verify", "package:"]);
    assert.deepEqual(
      commands.map(({ command, args }) => [command, args[0]]),
      [
        ["npm", "ci"],
        ["node", "scripts/prepare-framework.mjs"],
        ["node", "scripts/release/prepare-published-framework.mjs"],
        ["node", "scripts/build.mjs"],
        ["node", join(root, "node_modules/@vscode/vsce/vsce")],
      ],
    );
    assert.ok(commands.every(({ env }) => env.SOURCE_DATE_EPOCH === "42"));
    assert.equal(commands[1].args[1], "/framework");
    assert.deepEqual(result.entries, [
      { name: "extension/package.json", sha256: "sha:{}" },
    ]);
    // A replica that differs from the manifest is refused before any install.
    const refused = [];
    await assert.rejects(
      replicaBuild(
        root,
        { commitTime: 1 },
        {
          frameworkCheckout: "/f",
          run: (...args) => (refused.push(args), { status: 0 }),
          importModule: async () => fakePackage([], { mismatch: true }),
        },
      ),
      /differs from the source manifest/,
    );
    assert.deepEqual(refused, []);
    // Archive libraries from outside the replica (the canonical checkout's
    // node_modules) are refused before packaging.
    const outside = [];
    await assert.rejects(
      replicaBuild(
        root,
        { commitTime: 1, files: [] },
        {
          frameworkCheckout: "/f",
          run: () => ({ status: 0, stdout: "" }),
          importModule: async () => fakePackage(outside),
          resolveFrom: (_, name) => `/elsewhere/node_modules/${name}/index.js`,
        },
      ),
      /yauzl resolves outside the replica/,
    );
    assert.deepEqual(outside, ["verify"]);
  }));

test("by default the replica's own modules are imported and resolved", () =>
  scratch(async (root) => {
    const dir = join(root, "replica");
    await mkdir(join(dir, "scripts/release"), { recursive: true });
    await writeFile(
      join(dir, "scripts/release/source-manifest.mjs"),
      await readFile("scripts/release/source-manifest.mjs"),
    );
    // A stand-in packager; its archive libraries are the replica's.
    await writeFile(
      join(dir, "scripts/release/package-vsix.mjs"),
      `export const CANONICAL = "out.vsix";
export const sha256 = () => "s";
export const packageVsix = async () => "h";
export const readEntries = async () => new Map();
`,
    );
    for (const name of ["yauzl", "yazl"]) {
      await mkdir(join(dir, "node_modules", name), { recursive: true });
      await writeFile(join(dir, "node_modules", name, "index.js"), "");
    }
    await writeFile(join(dir, "out.vsix"), "zip");
    const manifest = { commitTime: 1, files: [] };
    const files = await listFiles(dir);
    for (const path of files)
      manifest.files.push({
        path,
        sha256: createHash("sha256")
          .update(await readFile(join(dir, path)))
          .digest("hex"),
      });
    const result = await replicaBuild(dir, manifest, {
      frameworkCheckout: "/f",
      run: () => ({ status: 0, stdout: "" }),
    });
    assert.equal(result.sha256, "h");
  }));

test("replicas compare entry by entry", () => {
  const a = {
    entries: [
      { name: "x", sha256: "1" },
      { name: "y", sha256: "2" },
    ],
  };
  assert.deepEqual(compareReplicas(a, a), []);
  assert.deepEqual(
    compareReplicas(a, {
      entries: [
        { name: "x", sha256: "1" },
        { name: "y", sha256: "3" },
        { name: "z", sha256: "4" },
      ],
    }),
    ["y", "z"],
  );
});

test("the proof refuses a dirty tree and compares both replicas", () =>
  scratch(async (root) => {
    const repo = await repository(root);
    const pkg = await import("../../scripts/release/package-vsix.mjs");
    const built = [];
    const build = async (dir, manifest) => {
      built.push({ dir, files: await listFiles(dir), head: manifest.head });
      return {
        dir,
        sha256: "s",
        entries: [
          {
            name: "e",
            sha256:
              built.length === 1 ? "1" : process.env.REPRO_DIFF ? "2" : "1",
          },
        ],
      };
    };
    const result = await reproduce(repo, {
      frameworkCheckout: "/f",
      pkg,
      build,
    });
    assert.equal(result.identical, true);
    assert.equal(result.files, 3);
    assert.deepEqual(
      built.map(({ dir }) => dir),
      REPLICAS.map((replica) => join(repo, replica)),
    );
    assert.deepEqual(built[0].files, [".gitignore", "a.txt", "d/b.txt"]);
    process.env.REPRO_DIFF = "1";
    try {
      built.length = 0;
      const different = await reproduce(repo, {
        frameworkCheckout: "/f",
        pkg,
        build,
      });
      assert.equal(different.identical, false);
      assert.deepEqual(different.differing, ["e"]);
    } finally {
      delete process.env.REPRO_DIFF;
    }
    await writeFile(join(repo, "a.txt"), "changed");
    await assert.rejects(
      reproduce(repo, { frameworkCheckout: "/f", pkg, build }),
      /not clean/,
    );
    assert.equal(await readFile(join(repo, "a.txt"), "utf8"), "changed");
  }));
