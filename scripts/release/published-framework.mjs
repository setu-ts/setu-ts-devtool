// Checks behind published-framework preparation (plans/d04-release.md, "Build
// and provenance design"). Pure functions over parsed files; the orchestration
// in prepare-published-framework.mjs supplies the files and the processes.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export const PACKAGES = [
  "@setu-ts/common",
  "@setu-ts/diagnostics-plugin",
  "@setu-ts/kernel",
  "@setu-ts/runtime",
  "@setu-ts/testing",
  "@setu-ts/secrets-plugin",
  "@setu-ts/cli",
];
/** What `setu new --help` must list; a new template needs a plan review. */
export const TEMPLATES = [
  "none",
  "rest",
  "microservice",
  "class-based",
  "full-stack",
];
export const STYLED = ["rest", "microservice"];
export const STYLES = ["functional", "class-based"];
/** The starter the CLI refuses to instrument, and how it says so. */
export const REFUSED = {
  template: "full-stack",
  status: 2,
  text: "The devtool therefore cannot be enabled",
  /** `setu devtool enable` on a starter-composed project. */
  enableText: "This project's createApp is async",
};

const REGISTRY = "https://registry.npmjs.org/";
const SEMVER = /^\d+\.\d+\.\d+$/;

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/**
 * A digest of an installed package directory: every file's relative path and
 * content hash, sorted. Links are refused rather than followed.
 */
export async function packageTreeSha256(dir) {
  const files = [];
  const walk = async (at, prefix) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path, name);
      else if (entry.isFile()) files.push([name, sha256(await readFile(path))]);
      else throw new Error(`${path} is not a regular file`);
    }
  };
  await walk(dir, "");
  files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256(JSON.stringify(files));
}

/** Canonical JSON: object keys sorted at every depth. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export const releaseDigest = (release) => sha256(canonicalJson(release));

/** The committed release set: exactly these packages at one version. */
export function checkRelease(release, pin) {
  const problems = [];
  if (release?.commit !== pin.commit)
    problems.push("release commit is not the pin");
  if (release?.deno !== pin.deno)
    problems.push("release Deno is not the pin's");
  for (const key of ["node", "npm", "tsx", "deno", "editor"])
    if (!SEMVER.test(release?.[key] ?? ""))
      problems.push(`release ${key} is not an exact version`);
  // Fixtures resolve as of the release set's last publish, so a later
  // registry release (tsx 4.23.16) cannot change them.
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(
      release?.resolvedBefore ?? "",
    ) ||
    Number.isNaN(Date.parse(release.resolvedBefore))
  )
    problems.push("release resolvedBefore is not an exact UTC time");
  const names = (release?.packages ?? []).map(({ name }) => name);
  if (JSON.stringify(names) !== JSON.stringify(PACKAGES))
    problems.push("release packages are not the release set");
  const versions = new Set(
    (release?.packages ?? []).map(({ version }) => version),
  );
  if (versions.size !== 1 || !SEMVER.test([...versions][0]))
    problems.push("release packages do not share one exact version");
  for (const entry of release?.packages ?? []) {
    const base = entry.name.split("/")[1];
    if (
      entry.resolved !==
      `${REGISTRY}${entry.name}/-/${base}-${entry.version}.tgz`
    )
      problems.push(`${entry.name} does not resolve from the npm registry`);
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity ?? ""))
      problems.push(`${entry.name} has no sha512 integrity`);
  }
  if (problems.length) throw new Error(problems.join("; "));
  return [...versions][0];
}

/**
 * Every framework package an npm lock installs is the release's, from the
 * registry, with the release's integrity; `required` must all be present.
 */
export function checkLock(lock, release, required) {
  const byName = new Map(release.packages.map((entry) => [entry.name, entry]));
  const problems = [];
  const seen = new Set();
  for (const [path, entry] of Object.entries(lock?.packages ?? {})) {
    const match = /(?:^|\/)node_modules\/(@setu-ts\/[^/]+)$/.exec(path);
    if (!match) continue;
    const wanted = byName.get(match[1]);
    seen.add(match[1]);
    if (
      !wanted ||
      entry.version !== wanted.version ||
      entry.resolved !== wanted.resolved ||
      entry.integrity !== wanted.integrity ||
      entry.link
    )
      problems.push(`${path} is not the release's ${match[1]}`);
  }
  for (const name of required)
    if (!seen.has(name)) problems.push(`the lock has no ${name}`);
  if (problems.length) throw new Error(problems.join("; "));
}

/** Tool versions as their own commands print them. */
export function checkTools(printed, release) {
  const problems = [];
  if (printed.node.trim() !== `v${release.node}`)
    problems.push(`Node ${printed.node.trim()} is not ${release.node}`);
  if (printed.npm.trim() !== release.npm)
    problems.push(`npm ${printed.npm.trim()} is not ${release.npm}`);
  if (!printed.deno.startsWith(`deno ${release.deno} `))
    problems.push(`Deno is not ${release.deno}`);
  if (problems.length) throw new Error(problems.join("; "));
}

/** The template names the published help lists, in order. */
export function helpTemplates(help) {
  const section = /^Templates:\n((?: {2}\S.*\n?)+)/m.exec(help)?.[1] ?? "";
  return section
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.trim().split(/\s+/)[0].replace("(none)", "none"));
}

/** One scaffold per template and applicable style. */
export function scaffoldMatrix(templates = TEMPLATES) {
  const matrix = [];
  for (const template of templates)
    for (const style of STYLED.includes(template)
      ? [undefined, ...STYLES]
      : [undefined])
      matrix.push({
        template,
        style,
        name: `${template}-${style ?? "default"}`,
      });
  return matrix;
}

function exact(spec, name, version, runtime) {
  const deno = new RegExp(
    `^npm:${name.replace("/", "\\/")}@\\^?${version.replaceAll(".", "\\.")}$`,
  );
  const node = new RegExp(`^\\^?${version.replaceAll(".", "\\.")}$`);
  if (runtime === "deno" ? deno.test(spec) : node.test(spec))
    return runtime === "deno" ? `npm:${name}@${version}` : version;
  throw new Error(
    `${name} is ${JSON.stringify(spec)}, not ${version} or ^${version}`,
  );
}

const SECTIONS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

/**
 * The package an import-map key names. Since 0.14.1 a Deno project also maps
 * the specifier `npm:@setu-ts/cli` itself, which its tasks run.
 */
const packageOf = (key, runtime) =>
  runtime === "deno" ? key.replace(/^npm:/, "") : key;
const isFramework = (key, spec, runtime) =>
  packageOf(key, runtime).startsWith("@setu-ts/") ||
  String(spec).includes("@setu-ts/");

/**
 * Rewrites every framework specifier the CLI wrote (a caret range) to the
 * exact release version; refuses any other specifier. Returns the new object.
 */
export function rewriteSpecifiers(manifest, runtime, version) {
  const copy = structuredClone(manifest);
  const maps =
    runtime === "deno"
      ? [copy.imports ?? {}]
      : SECTIONS.map((key) => copy[key] ?? {});
  for (const map of maps)
    for (const [key, spec] of Object.entries(map)) {
      if (!isFramework(key, spec, runtime)) continue;
      const name = packageOf(key, runtime);
      if (!PACKAGES.includes(name))
        throw new Error(`${key} is not a release package`);
      map[key] = exact(spec, name, version, runtime);
    }
  return copy;
}

/** Framework specifiers that are not the exact release version. */
export function inexactSpecifiers(manifest, runtime, version) {
  const maps =
    runtime === "deno"
      ? [manifest.imports ?? {}]
      : SECTIONS.map((key) => manifest[key] ?? {});
  const found = [];
  for (const map of maps)
    for (const [key, spec] of Object.entries(map))
      if (
        isFramework(key, spec, runtime) &&
        spec !==
          (runtime === "deno"
            ? `npm:${packageOf(key, runtime)}@${version}`
            : version)
      )
        found.push(`${key}@${spec}`);
  return found;
}

/** A Deno config that resolves only through its existing lock. */
export function freezeDenoConfig(config) {
  if (config.nodeModulesDir !== "auto")
    throw new Error("A Deno fixture must set nodeModulesDir to auto");
  return { ...config, lock: { frozen: true } };
}

/** Distinct values in first-seen order. */
const distinct = (values) => [...new Set(values)];

/**
 * The catalog from generated files only. `variants` maps one rendering to its
 * accepted variants (the raw text and its `deno fmt` form), as the source-pin
 * preparation does for Deno entries and runners.
 */
export function deriveCatalog(generated, commit, variants) {
  const single = (values, label) => {
    const set = distinct(values);
    if (set.length !== 1) throw new Error(`The scaffolds disagree on ${label}`);
    return set[0];
  };
  return {
    commit,
    standalone: distinct(generated.deno.standalone.flatMap(variants)),
    member: distinct(generated.deno.member.flatMap(variants)),
    runner: distinct(generated.deno.runner.flatMap(variants)),
    rootTask: single(generated.deno.rootTask, "the Deno root task"),
    tasks: distinct(generated.deno.tasks).sort(),
    siblingTasks: distinct(generated.deno.siblingTasks).sort(),
    node: {
      standalone: distinct(generated.node.standalone),
      member: distinct(generated.node.member),
      runner: distinct(generated.node.runner),
      rootScript: single(generated.node.rootScript, "the Node root script"),
      devScript: single(generated.node.devScript, "the Node dev script"),
      siblingScripts: distinct(generated.node.siblingScripts).sort(),
    },
  };
}

/** Names of the catalog entries that differ; arrays compare as sets. */
export function catalogDifferences(derived, local) {
  const same = (a, b) =>
    Array.isArray(a) && Array.isArray(b)
      ? JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
      : JSON.stringify(a) === JSON.stringify(b);
  const keys = [
    "commit",
    "standalone",
    "member",
    "runner",
    "rootTask",
    "tasks",
    "siblingTasks",
  ];
  const nodeKeys = [
    "standalone",
    "member",
    "runner",
    "rootScript",
    "devScript",
    "siblingScripts",
  ];
  return [
    ...keys.filter((key) => !same(derived[key], local[key])),
    ...nodeKeys
      .filter((key) => !same(derived.node?.[key], local.node?.[key]))
      .map((key) => `node.${key}`),
    ...Object.keys(local)
      .filter((key) => ![...keys, "node"].includes(key))
      .map((key) => `unexpected ${key}`),
  ];
}

/** A workspace copy whose member listens for diagnostics on another port. */
export function reallocateMember(manifest, entry, member, port) {
  const copy = structuredClone(manifest);
  const found = copy.members?.find(({ name }) => name === member);
  if (!found || found.devtoolPort === undefined)
    throw new Error(`${member} is not an instrumented member`);
  found.devtoolPort = port;
  const placeholder = "  port: 49191,";
  if (entry.split(placeholder).length !== 2)
    throw new Error(`${member}'s entry has no single port placeholder`);
  return {
    manifest: copy,
    entry: entry.replace(placeholder, `  port: ${port},`),
  };
}
