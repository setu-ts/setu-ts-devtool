// Deterministic VSIX packaging (plans/d04-release.md, "Deterministic VSIX and
// exact contents"). VSCE writes the VSIX metadata from a fresh staging root;
// the archive is then rewritten in lexical entry order with a fixed timestamp
// and mode. The independent auditor is scripts/release/audit-vsix.mjs.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import yauzl from "yauzl";
import yazl from "yazl";

/** Files copied into the staging root; nothing else is packaged. */
export const STAGED = [
  "README.md",
  "dist/THIRD_PARTY_NOTICES.txt",
  "dist/extension.cjs",
  "dist/supervisor.mjs",
  "dist/webview/main.js",
  "dist/webview/style.css",
];

/** The extension manifest keys the packaged package.json keeps. */
export const MANIFEST_KEYS = [
  "name",
  "displayName",
  "description",
  "publisher",
  "version",
  "license",
  "preview",
  "repository",
  "engines",
  "main",
  "activationEvents",
  "extensionKind",
  "categories",
  "capabilities",
  "contributes",
];

/**
 * 1980-01-01 00:00 in local time: yazl encodes the DOS timestamp from local
 * date fields, so a local date gives the same bytes in every time zone.
 */
export const EPOCH = new Date(1980, 0, 1, 0, 0, 0, 0);
export const MODE = 0o100644;
export const CANONICAL = ".tmp/release/d04/setu-ts-devtool-0.0.1.vsix";
export const PUBLISHED_PROVENANCE = ".tmp/framework-published/provenance.json";
/** Bounds on what canonicalization reads back from VSCE's archive. */
const MAX_ENTRIES = 64;
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** Refuses any change, staged or not, and any untracked file. */
export function assertClean(porcelain) {
  const lines = porcelain.split("\n").filter((line) => line !== "");
  if (lines.length > 0)
    throw new Error(
      "The source tree is not clean:\n" + lines.slice(0, 10).join("\n"),
    );
}

/** Only a published-framework build may be packaged. */
export function assertPublishedProvenance(provenance) {
  if (provenance?.kind !== "published")
    throw new Error(
      "Packaging needs published framework provenance, not " +
        JSON.stringify(provenance?.kind ?? null),
    );
}

/** The packaged package.json: manifest keys only, in a fixed order. */
export function projectManifest(manifest) {
  const projected = {};
  for (const key of MANIFEST_KEYS)
    if (manifest[key] !== undefined) projected[key] = manifest[key];
  for (const key of ["name", "publisher", "version", "main", "engines"])
    if (projected[key] === undefined)
      throw new Error(`package.json lacks ${key}`);
  return JSON.stringify(projected, null, 2) + "\n";
}

/** Copies the allowlist into a fresh staging root; refuses non-regular files. */
export async function stage(root, staging) {
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  for (const file of STAGED) {
    const source = join(root, file);
    const stats = await lstat(source);
    if (!stats.isFile())
      throw new Error(`${file} is not a regular file; refusing to stage it`);
    await mkdir(dirname(join(staging, file)), { recursive: true });
    await copyFile(source, join(staging, file));
  }
  const manifest = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  await writeFile(join(staging, "package.json"), projectManifest(manifest));
}

/** Fixed environment for tools whose output must not depend on the caller. */
export function toolEnvironment(env = process.env) {
  return {
    PATH: env.PATH ?? "",
    HOME: env.HOME ?? "",
    TZ: "UTC",
    LC_ALL: "C",
    ...(env.SOURCE_DATE_EPOCH === undefined
      ? {}
      : { SOURCE_DATE_EPOCH: env.SOURCE_DATE_EPOCH }),
  };
}

/** Runs `vsce package` in the staging root; throws on any failure. */
export function runVsce(staging, out, options = {}) {
  const {
    node = process.execPath,
    vsce = resolve("node_modules/@vscode/vsce/vsce"),
    spawn = spawnSync,
    env = toolEnvironment(),
  } = options;
  const result = spawn(
    node,
    [
      vsce,
      "package",
      "--no-dependencies",
      "--skip-license",
      // Activating at startup is deliberate: the extension must see the
      // Workspace Trust setting this run of the editor started with (S1).
      "--allow-star-activation",
      "--out",
      out,
    ],
    {
      cwd: staging,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  if (result.error)
    throw new Error(`vsce failed to run: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(
      `vsce exited with ${result.status ?? result.signal}: ` +
        String(result.stderr ?? "").slice(-2000),
    );
}

/** Reads every file entry; refuses directories, duplicates and oversize. */
export function readEntries(buffer) {
  return new Promise((resolveEntries, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const entries = new Map();
      const fail = (failure) => {
        zip.close();
        reject(failure);
      };
      zip.on("error", reject);
      zip.on("end", () => resolveEntries(entries));
      zip.on("entry", (entry) => {
        if (entry.fileName.endsWith("/"))
          return fail(new Error(`directory entry ${entry.fileName}`));
        if (entries.has(entry.fileName))
          return fail(new Error(`duplicate entry ${entry.fileName}`));
        if (entries.size >= MAX_ENTRIES)
          return fail(new Error("too many entries"));
        if (entry.uncompressedSize > MAX_ENTRY_BYTES)
          return fail(new Error(`entry ${entry.fileName} is too large`));
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          const chunks = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", fail);
          stream.on("end", () => {
            const data = Buffer.concat(chunks);
            if (crc32(data) !== entry.crc32)
              return fail(new Error(`${entry.fileName}: CRC-32 mismatch`));
            entries.set(entry.fileName, data);
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

/** Writes entries in lexical order with the fixed timestamp, mode and DEFLATE. */
export function writeCanonical(entries) {
  const zip = new yazl.ZipFile();
  for (const name of [...entries.keys()].sort())
    zip.addBuffer(entries.get(name), name, {
      mtime: EPOCH,
      mode: MODE,
      compress: true,
    });
  zip.end();
  return new Promise((resolveBuffer, reject) => {
    const chunks = [];
    zip.outputStream.on("data", (chunk) => chunks.push(chunk));
    zip.outputStream.on("error", reject);
    zip.outputStream.on("end", () => resolveBuffer(Buffer.concat(chunks)));
  });
}

export async function canonicalize(buffer) {
  return writeCanonical(await readEntries(buffer));
}

function git(root, args, run = spawnSync) {
  const result = run("git", ["-C", root, ...args], {
    encoding: "buffer",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(
      `git ${args[0]} failed: ${String(result.stderr ?? "").trim()}`,
    );
  return result.stdout;
}

export function gitStatus(root, run) {
  return git(
    root,
    ["status", "--porcelain=v1", "--untracked-files=all"],
    run,
  ).toString("utf8");
}

/** HEAD, its commit time and the hash of every tracked file. */
export async function sourceManifest(root, run) {
  const [head, time] = git(root, ["log", "-1", "--format=%H %ct"], run)
    .toString("utf8")
    .trim()
    .split(" ");
  const files = git(root, ["ls-files", "-z"], run)
    .toString("utf8")
    .split("\0")
    .filter((path) => path !== "")
    .sort();
  const hashes = [];
  for (const path of files)
    hashes.push({ path, sha256: sha256(await readFile(join(root, path))) });
  return { head, commitTime: Number(time), files: hashes };
}

/** A replica tree must hold exactly the files the manifest lists. */
export async function verifySourceManifest(root, manifest, listFiles) {
  const present = (await listFiles(root)).sort();
  const expected = manifest.files.map(({ path }) => path);
  if (JSON.stringify(present) !== JSON.stringify(expected))
    throw new Error("Replica file set differs from the source manifest");
  for (const { path, sha256: hash } of manifest.files)
    if (sha256(await readFile(join(root, path))) !== hash)
      throw new Error(`Replica file ${path} differs from the source manifest`);
}

/**
 * Clean tree → published provenance → release build → staging → VSCE →
 * canonical archive. Returns the archive's SHA-256.
 */
export async function packageVsix(options = {}) {
  const {
    root = process.cwd(),
    out = join(root, CANONICAL),
    provenance = join(root, PUBLISHED_PROVENANCE),
    status = () => gitStatus(root),
    build,
    vsce = (staging, file) => runVsce(staging, file),
  } = options;
  assertClean(status());
  assertPublishedProvenance(JSON.parse(await readFile(provenance, "utf8")));
  if (typeof build !== "function")
    throw new Error("No release build is configured");
  await rm(join(root, "dist"), { recursive: true, force: true });
  await build(root);
  const work = join(dirname(out), "work");
  const staging = join(work, "staging");
  await stage(root, staging);
  const raw = join(work, "vsce.vsix");
  vsce(staging, raw);
  const canonical = await canonicalize(await readFile(raw));
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, canonical);
  await rm(work, { recursive: true, force: true });
  return sha256(canonical);
}

/** The release build: published framework only (scripts/build.mjs). */
export function releaseBuild(root, run = spawnSync) {
  const result = run(
    process.execPath,
    ["scripts/build.mjs", "--framework=published"],
    { cwd: root, stdio: "inherit", env: toolEnvironment() },
  );
  if (result.status !== 0) throw new Error("The release build failed");
}

/* c8 ignore start -- thin CLI over the tested functions */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const hash = await packageVsix({ build: (root) => releaseBuild(root) });
    console.log(`${hash}  ${CANONICAL}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
/* c8 ignore stop */
