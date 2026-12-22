// Two-extraction reproducibility (plans/d04-release.md, "Deterministic VSIX
// and exact contents"). The canonical tree must be clean; its source manifest
// (HEAD, commit time, every tracked file's hash) is checked against two
// `git archive HEAD` extractions in different directories, each of which then
// installs, prepares both framework sets, builds the release and packages it
// under TZ=UTC, LC_ALL=C and SOURCE_DATE_EPOCH=<commit time>. The two archives
// must match byte for byte and entry by entry.
//
// Only this orchestrator hands a replica its verified manifest, in-process,
// by importing the replica's own packaging module: there is no command-line
// flag that skips the canonical clean-tree check.
import { spawnSync } from "node:child_process";
import { mkdir, readdir, rm, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REPLICAS = [".tmp/repro-a", ".tmp/repro-b"];

/** Runs a step; throws with its output tail unless it exits 0. */
export function step(command, args, options, run = spawnSync) {
  const result = run(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 1_800_000,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error)
    throw new Error(`${command} failed to run: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} exited with ${result.status ?? result.signal}: ${`${result.stderr ?? ""}${result.stdout ?? ""}`.slice(-1500)}`,
    );
  return result.stdout ?? "";
}

/** The fixed environment every replica step runs in. */
export function replicaEnvironment(commitTime, env = process.env) {
  return {
    PATH: env.PATH ?? "",
    HOME: env.HOME ?? "",
    TZ: "UTC",
    LC_ALL: "C",
    SOURCE_DATE_EPOCH: String(commitTime),
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
    NO_COLOR: "1",
  };
}

/** A fresh extraction of HEAD (tracked files only) at `dir`. */
export async function extract(root, dir, run = spawnSync) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const archive = run("git", ["-C", root, "archive", "--format=tar", "HEAD"], {
    maxBuffer: 256 * 1024 * 1024,
  });
  if (archive.status !== 0) throw new Error("git archive failed");
  step(
    "tar",
    ["-xf", "-", "-C", dir],
    {
      input: archive.stdout,
      encoding: "buffer",
      stdio: ["pipe", "pipe", "pipe"],
    },
    run,
  );
}

/** Every regular file under `dir`, relative and sorted. */
export async function listFiles(dir) {
  const found = [];
  const walk = async (at) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) await walk(path);
      else found.push(relative(dir, path));
    }
  };
  await walk(dir);
  return found.sort();
}

/**
 * One replica: verify the extraction against the manifest, then install,
 * prepare, build and package. The manifest check imports no third-party
 * module; the replica's own package-vsix module is loaded only after its
 * `npm ci`, and its archive libraries must resolve inside the replica.
 */
export async function replicaBuild(
  dir,
  manifest,
  {
    frameworkCheckout,
    run = spawnSync,
    importModule = (path) => import(pathToFileURL(path).href),
    resolveFrom = (from, name) => createRequire(from).resolve(name),
  },
) {
  const checker = await importModule(
    join(dir, "scripts/release/source-manifest.mjs"),
  );
  await checker.verifySourceManifest(dir, manifest, listFiles);
  const env = replicaEnvironment(manifest.commitTime);
  const node = process.execPath;
  step(
    "npm",
    ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: dir, env },
    run,
  );
  const packager = join(dir, "scripts/release/package-vsix.mjs");
  for (const name of ["yauzl", "yazl"])
    if (!resolveFrom(packager, name).startsWith(resolve(dir) + sep))
      throw new Error(`The replica's ${name} resolves outside the replica`);
  const pkg = await importModule(packager);
  step(
    node,
    ["scripts/prepare-framework.mjs", frameworkCheckout],
    { cwd: dir, env },
    run,
  );
  step(
    node,
    ["scripts/release/prepare-published-framework.mjs"],
    { cwd: dir, env },
    run,
  );
  const hash = await pkg.packageVsix({
    root: dir,
    // The extraction matched the canonical manifest above; it has no .git.
    status: () => "",
    build: (root) =>
      pkg.releaseBuild(root, (command, args, options) =>
        run(command, args, { ...options, env }),
      ),
    vsce: (staging, file) =>
      pkg.runVsce(staging, file, {
        vsce: join(dir, "node_modules/@vscode/vsce/vsce"),
        env,
        spawn: run,
      }),
  });
  const archive = await readFile(join(dir, pkg.CANONICAL));
  const entries = [...(await pkg.readEntries(archive))].map(([name, data]) => ({
    name,
    sha256: pkg.sha256(data),
  }));
  return { dir, sha256: hash, entries };
}

/** Entry-by-entry comparison; returns the names that differ. */
export function compareReplicas(a, b) {
  const names = [
    ...new Set([...a.entries, ...b.entries].map(({ name }) => name)),
  ].sort();
  const hash = (replica, name) =>
    replica.entries.find((entry) => entry.name === name)?.sha256 ?? null;
  return names.filter((name) => hash(a, name) !== hash(b, name));
}

/** The whole proof; returns both replicas and the verdict. */
export async function reproduce(
  root,
  { frameworkCheckout, pkg, build = replicaBuild, replicas = REPLICAS },
) {
  pkg.assertClean(pkg.gitStatus(root));
  const manifest = await pkg.sourceManifest(root);
  const results = [];
  for (const replica of replicas) {
    const dir = resolve(root, replica);
    await extract(root, dir);
    results.push(await build(dir, manifest, { frameworkCheckout }));
  }
  const [a, b] = results;
  const differing = compareReplicas(a, b);
  return {
    head: manifest.head,
    commitTime: manifest.commitTime,
    files: manifest.files.length,
    a: { dir: a.dir, sha256: a.sha256 },
    b: { dir: b.dir, sha256: b.sha256 },
    identical: a.sha256 === b.sha256 && differing.length === 0,
    differing,
    entries: a.entries,
  };
}

/* c8 ignore start -- thin CLI over the tested functions */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const root = process.cwd();
    const frameworkCheckout = resolve(
      process.argv[2] ?? ".tmp/framework-checkout",
    );
    const pkg = await import("./package-vsix.mjs");
    const result = await reproduce(root, { frameworkCheckout, pkg });
    const { writeFile } = await import("node:fs/promises");
    await mkdir(resolve(root, ".tmp/release/d04"), { recursive: true });
    await writeFile(
      resolve(root, ".tmp/release/d04/reproducibility.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    console.log(
      `${result.identical ? "identical" : "DIFFERENT"} ${result.a.sha256} ${result.b.sha256}`,
    );
    if (!result.identical) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
/* c8 ignore stop */
