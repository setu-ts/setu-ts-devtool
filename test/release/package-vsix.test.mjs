import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CANONICAL,
  EPOCH,
  STAGED,
  assertClean,
  assertPublishedProvenance,
  canonicalize,
  gitStatus,
  packageVsix,
  projectManifest,
  readEntries,
  releaseBuild,
  runVsce,
  sha256,
  sourceManifest,
  stage,
  toolEnvironment,
  verifySourceManifest,
  writeCanonical,
} from "../../scripts/release/package-vsix.mjs";
import { auditVsix } from "../../scripts/release/audit-vsix.mjs";
import { rawZip } from "./zip.mjs";
import { manifest, provenance, validFiles } from "./valid.mjs";

async function scratch(run) {
  const root = await mkdtemp(join(tmpdir(), "package-vsix-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** A source root holding the staged allowlist, built from the valid files. */
async function sourceRoot(root) {
  const files = validFiles();
  const from = (name) =>
    files.get("extension/" + name.replace("README", "readme"));
  for (const name of STAGED) {
    await mkdir(join(root, name, ".."), { recursive: true });
    await writeFile(join(root, name), from(name));
  }
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      ...manifest,
      displayName: "Setu-TS Devtool",
      description: "Test.",
      categories: ["Other"],
      private: true,
      scripts: { build: "x" },
      devDependencies: { x: "1" },
      c8: {},
    }),
  );
}

test("a clean tree passes; any change or untracked file refuses", () => {
  assertClean("");
  assertClean("\n");
  assert.throws(
    () => assertClean(" M src/a.ts\n"),
    /not clean:\n M src\/a\.ts/,
  );
  assert.throws(() => assertClean("?? new.txt\n"), /\?\? new\.txt/);
});

test("only published provenance may be packaged", () => {
  assertPublishedProvenance(provenance);
  assert.throws(() => assertPublishedProvenance({ kind: "local" }), /"local"/);
  assert.throws(() => assertPublishedProvenance(undefined), /null/);
});

test("the packaged package.json keeps only manifest keys, in a fixed order", () => {
  const text = projectManifest({
    scripts: {},
    main: "./m.cjs",
    activationEvents: ["*"],
    version: "1",
    publisher: "p",
    name: "n",
    engines: {},
    devDependencies: {},
  });
  assert.deepEqual(Object.keys(JSON.parse(text)), [
    "name",
    "publisher",
    "version",
    "engines",
    "main",
    "activationEvents",
  ]);
  assert.ok(text.endsWith("}\n"));
  assert.throws(() => projectManifest({ name: "n" }), /lacks publisher/);
});

test("staging copies exactly the allowlist into a fresh root and refuses links", () =>
  scratch(async (root) => {
    const source = join(root, "src");
    const staging = join(root, "staging");
    await sourceRoot(source);
    await mkdir(staging);
    await writeFile(join(staging, "stale.txt"), "old");
    await stage(source, staging);
    const listed = [];
    const walk = async (dir, prefix) => {
      for (const entry of await readdir(dir, { withFileTypes: true }))
        if (entry.isDirectory())
          await walk(join(dir, entry.name), prefix + entry.name + "/");
        else listed.push(prefix + entry.name);
    };
    await walk(staging, "");
    assert.deepEqual(listed.sort(), [...STAGED, "package.json"].sort());
    const staged = JSON.parse(
      await readFile(join(staging, "package.json"), "utf8"),
    );
    assert.equal(staged.scripts, undefined);
    assert.equal(staged.private, undefined);
    await rm(join(source, "dist/supervisor.mjs"));
    await symlink("/etc/hostname", join(source, "dist/supervisor.mjs"));
    await assert.rejects(stage(source, staging), /not a regular file/);
    await rm(join(source, "dist/supervisor.mjs"));
    await assert.rejects(stage(source, staging), /ENOENT/);
  }));

test("the tool environment is fixed, passing only PATH, HOME and SOURCE_DATE_EPOCH", () => {
  assert.deepEqual(toolEnvironment({ PATH: "/bin", HOME: "/h", SECRET: "x" }), {
    PATH: "/bin",
    HOME: "/h",
    TZ: "UTC",
    LC_ALL: "C",
  });
  assert.deepEqual(toolEnvironment({ SOURCE_DATE_EPOCH: "1" }), {
    PATH: "",
    HOME: "",
    TZ: "UTC",
    LC_ALL: "C",
    SOURCE_DATE_EPOCH: "1",
  });
  assert.equal(toolEnvironment().TZ, "UTC");
});

test("a VSCE failure, exit or signal stops packaging", () => {
  const calls = [];
  const spawn =
    (status, extra = {}) =>
    (command, args, options) => {
      calls.push({ command, args, options });
      return { status, stderr: "bad manifest", ...extra };
    };
  runVsce("/s", "/o.vsix", {
    spawn: spawn(0),
    node: "/n",
    vsce: "/v",
    env: {},
  });
  assert.deepEqual(calls[0].args, [
    "/v",
    "package",
    "--no-dependencies",
    "--skip-license",
    "--allow-star-activation",
    "--out",
    "/o.vsix",
  ]);
  assert.equal(calls[0].options.cwd, "/s");
  assert.deepEqual(calls[0].options.stdio, ["ignore", "pipe", "pipe"]);
  assert.throws(
    () => runVsce("/s", "/o", { spawn: spawn(1) }),
    /vsce exited with 1: bad manifest/,
  );
  assert.throws(
    () =>
      runVsce("/s", "/o", {
        spawn: spawn(null, { signal: "SIGKILL", stderr: undefined }),
      }),
    /vsce exited with SIGKILL: $/,
  );
  assert.throws(
    () =>
      runVsce("/s", "/o", {
        spawn: spawn(null, { error: new Error("ENOENT") }),
      }),
    /vsce failed to run: ENOENT/,
  );
});

test("reading refuses directories, duplicates, too many and oversize entries", async () => {
  const entries = await readEntries(rawZip([{ name: "a", data: "1" }]));
  assert.equal(entries.get("a").toString(), "1");
  await assert.rejects(
    readEntries(rawZip([{ name: "d/", data: "" }])),
    /directory entry d\//,
  );
  await assert.rejects(
    readEntries(
      rawZip([
        { name: "a", data: "1" },
        { name: "a", data: "2" },
      ]),
    ),
    /duplicate entry a/,
  );
  await assert.rejects(
    readEntries(
      rawZip(
        Array.from({ length: 65 }, (_, i) => ({ name: `f${i}`, data: "" })),
      ),
    ),
    /too many entries/,
  );
  await assert.rejects(
    readEntries(
      rawZip([{ name: "big", data: Buffer.alloc(8 * 1024 * 1024 + 1) }]),
    ),
    /big is too large/,
  );
  await assert.rejects(
    readEntries(Buffer.from("junk")),
    /end of central directory/i,
  );
  const corrupt = rawZip([{ name: "a", data: "hello", method: 0 }]);
  corrupt[30 + 1] = 0x58; // the stored body no longer matches its CRC
  await assert.rejects(readEntries(corrupt), /a: CRC-32 mismatch/);
});

test("canonicalization removes order, time and mode variance", async () => {
  const one = rawZip([
    { name: "b", data: "2", time: 1234, date: 0x5000, mode: 0o100755 },
    { name: "a", data: "1", time: 99, date: 0x4000, mode: 0o100600, method: 0 },
  ]);
  const two = rawZip([
    { name: "a", data: "1", time: 7, date: 0x3000, mode: 0o100664 },
    { name: "b", data: "2", time: 8, date: 0x3001, mode: 0o100644 },
  ]);
  assert.notEqual(sha256(one), sha256(two));
  const canonical = await canonicalize(one);
  assert.deepEqual(canonical, await canonicalize(two));
  assert.deepEqual(canonical, await canonicalize(canonical));
  assert.equal(EPOCH.getFullYear(), 1980);
});

test("real VSCE output from different roots and mtimes is byte-identical once canonical", () =>
  scratch(async (root) => {
    const archives = [];
    for (const [index, time] of [
      [0, new Date("2001-02-03T04:05:06Z")],
      [1, new Date("2025-06-07T08:09:10Z")],
    ]) {
      const source = join(root, `source-${index}`);
      await sourceRoot(source);
      for (const file of STAGED) await utimes(join(source, file), time, time);
      const staging = join(root, `elsewhere-${index}`, "staging");
      await stage(source, staging);
      const out = join(root, `raw-${index}.vsix`);
      runVsce(staging, out);
      archives.push(await readFile(out));
    }
    // VSCE stamps the current time and its own modes; canonical bytes do not
    // depend on them, on file mtimes or on the source directory.
    const [a, b] = await Promise.all(
      archives.map((archive) => canonicalize(archive)),
    );
    assert.equal(sha256(a), sha256(b));
    // VSCE 4.0.0's layout is what the independent auditor expects.
    assert.deepEqual((await auditVsix(a, { provenance })).failures, []);
  }));

test("the source manifest lists HEAD, its time and every tracked file", () =>
  scratch(async (root) => {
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
    await writeFile(join(repo, "d", "b.txt"), "b");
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
    assert.equal(gitStatus(repo), "");
    const manifest = await sourceManifest(repo);
    assert.match(manifest.head, /^[0-9a-f]{40}$/);
    assert.equal(
      manifest.commitTime,
      Date.parse("2026-01-02T03:04:05Z") / 1000,
    );
    assert.deepEqual(manifest.files, [
      { path: "a.txt", sha256: sha256("a") },
      { path: "d/b.txt", sha256: sha256("b") },
    ]);
    const list = async () => ["d/b.txt", "a.txt"];
    await verifySourceManifest(repo, manifest, list);
    await writeFile(join(repo, "a.txt"), "changed");
    await assert.rejects(
      verifySourceManifest(repo, manifest, list),
      /a\.txt differs/,
    );
    await assert.rejects(
      verifySourceManifest(repo, manifest, async () => ["a.txt"]),
      /file set differs/,
    );
    await writeFile(join(repo, "new.txt"), "");
    assert.throws(() => assertClean(gitStatus(repo)), /\?\? new\.txt/);
    assert.throws(() => gitStatus(join(root, "missing")), /git status failed/);
  }));

test("packaging checks cleanliness and provenance before building", () =>
  scratch(async (root) => {
    await sourceRoot(root);
    await writeFile(join(root, "provenance.json"), JSON.stringify(provenance));
    let built = 0;
    const build = async (at) => {
      built++;
      await sourceRoot(at);
    };
    const base = { root, provenance: join(root, "provenance.json"), build };
    await assert.rejects(
      packageVsix({ ...base, status: () => " M x\n" }),
      /not clean/,
    );
    // By default the tree's own git status is read; outside a repository
    // that fails before anything is built.
    await assert.rejects(packageVsix(base));
    assert.equal(built, 0);
    await writeFile(
      join(root, "local.json"),
      JSON.stringify({ kind: "local" }),
    );
    await assert.rejects(
      packageVsix({
        ...base,
        status: () => "",
        provenance: join(root, "local.json"),
      }),
      /not "local"/,
    );
    assert.equal(built, 0);
    await assert.rejects(
      packageVsix({ ...base, status: () => "", build: undefined }),
      /No release build/,
    );
    await assert.rejects(
      packageVsix({
        ...base,
        status: () => "",
        vsce: () => {
          throw new Error("vsce exited with 1");
        },
      }),
      /vsce exited/,
    );
    const hash = await packageVsix({
      ...base,
      status: () => "",
      vsce: (staging, file) => runVsce(staging, file),
    });
    assert.equal(built, 2);
    const archive = await readFile(join(root, CANONICAL));
    assert.equal(sha256(archive), hash);
    assert.deepEqual(archive, await writeCanonical(await readEntries(archive)));
    assert.deepEqual(await readdir(join(root, ".tmp/release/d04")), [
      "setu-ts-devtool-0.0.2.vsix",
    ]);
  }));

test("the release build runs the published mode and fails closed", () => {
  const calls = [];
  releaseBuild("/r", (command, args, options) => {
    calls.push({ command, args, cwd: options.cwd });
    return { status: 0 };
  });
  assert.deepEqual(calls, [
    {
      command: process.execPath,
      args: ["scripts/build.mjs", "--framework=published"],
      cwd: "/r",
    },
  ]);
  assert.throws(
    () => releaseBuild("/r", () => ({ status: 1 })),
    /release build failed/,
  );
});
