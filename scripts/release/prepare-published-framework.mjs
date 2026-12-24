// Published-framework preparation (plans/d04-release.md, "Build and provenance
// design"). Installs the pinned CLI from its lock, builds the helper from the
// npm package, generates the qualification fixtures with the public `setu`
// bin, derives the recipe catalog from them, freezes each fixture's own lock,
// proves the launch preflight accepts them, and writes published provenance.
// Each step is an exported function; the CLI at the bottom only sequences them.
import { spawnSync } from "node:child_process";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  REFUSED,
  TEMPLATES,
  catalogDifferences,
  checkLock,
  checkRelease,
  checkTools,
  deriveCatalog,
  freezeDenoConfig,
  helpTemplates,
  inexactSpecifiers,
  packageTreeSha256,
  reallocateMember,
  releaseDigest,
  rewriteSpecifiers,
  scaffoldMatrix,
  sha256,
} from "./published-framework.mjs";
import { validateEvidence } from "./evidence.mjs";

export const OUT = ".tmp/framework-published";
export const FIXTURES = ".tmp/release-fixtures";
export const EVIDENCE = ".tmp/release/d04/evidence";
export const PORT = 49191;
/**
 * Template projects only give up their files, so their ports are free to
 * choose. The CLI refuses one that anything holds, so they start below the
 * range Linux hands to outgoing connections (32768 up).
 */
export const TEMPLATE_PORT = 29191;
/** The fixtures the plan names: standalone and workspace, on both runtimes. */
export const FIXTURE_NAMES = [
  "d04-deno",
  "d04-deno-ws",
  "d04-node",
  "d04-node-ws",
];

/** Runs a command; throws with its output tail unless it exits 0. */
export function exec(command, args, options = {}, run = spawnSync) {
  const result = run(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 600_000,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error)
    throw new Error(`${command} failed to run: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} exited with ${result.status ?? result.signal}: ` +
        `${result.stderr ?? ""}${result.stdout ?? ""}`.slice(-2000),
    );
  return result.stdout ?? "";
}

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, value) =>
  writeFile(path, JSON.stringify(value, null, 2) + "\n");
const text = async (path) =>
  (await readFile(path, "utf8")).replace(/\r\n/g, "\n");

/** The fixed environment for every install and CLI run. */
export function preparationEnvironment(npmEnvironment, env = process.env) {
  return {
    PATH: env.PATH ?? "",
    HOME: env.HOME ?? "",
    TZ: "UTC",
    LC_ALL: "C",
    NO_COLOR: "1",
    DENO_NO_UPDATE_CHECK: "1",
    ...npmEnvironment,
  };
}

/** Copies the committed CLI manifest and lock, then `npm ci` installs it. */
export async function installCli(root, release, env, run = exec) {
  const target = join(root, OUT, "cli");
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const file of ["package.json", "package-lock.json"])
    await cp(join(root, "scripts/release/cli", file), join(target, file));
  const raw = await readFile(join(target, "package-lock.json"));
  checkLock(JSON.parse(raw.toString("utf8")), release, [
    "@setu-ts/cli",
    "@setu-ts/common",
    "@setu-ts/runtime",
  ]);
  run("npm", ["ci", "--prefix", target, "--ignore-scripts"], {
    cwd: root,
    env,
  });
  for (const name of ["@setu-ts/cli", "@setu-ts/common", "@setu-ts/runtime"]) {
    const installed = await readJson(
      join(target, "node_modules", name, "package.json"),
    );
    if (installed.version !== release.packages[0].version)
      throw new Error(`npm ci installed ${name}@${installed.version}`);
  }
  return {
    bin: join(target, "node_modules/@setu-ts/cli/dist/bin.js"),
    lockSha256: sha256(raw),
  };
}

/**
 * The checkout's installed @setu-ts/common must equal the copy the CLI's
 * `npm ci` installed from the verified lock; returns its digest, which the
 * release build checks before aliasing it.
 */
export async function verifiedCommon(root) {
  const installed = await packageTreeSha256(
    join(root, "node_modules/@setu-ts/common"),
  );
  const verified = await packageTreeSha256(
    join(root, OUT, "cli/node_modules/@setu-ts/common"),
  );
  if (installed !== verified)
    throw new Error(
      "The installed @setu-ts/common differs from the verified release package",
    );
  return installed;
}

/** The public helper, bundled from the installed npm package. */
export async function buildClient(root, release) {
  checkLock(await readJson(join(root, "package-lock.json")), release, [
    "@setu-ts/common",
    "@setu-ts/diagnostics-plugin",
  ]);
  const outfile = join(root, OUT, "client.cjs");
  const result = await build({
    stdin: {
      contents:
        'export { createDiagnosticsClient } from "@setu-ts/diagnostics-plugin";',
      resolveDir: root,
    },
    absWorkingDir: root,
    outfile,
    bundle: true,
    metafile: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    logLevel: "silent",
  });
  const inputs = Object.keys(result.metafile.inputs).filter(
    (path) => path !== "<stdin>",
  );
  const outside = inputs.filter(
    (path) =>
      !/^node_modules\/@setu-ts\/(?:common|diagnostics-plugin)\/dist\//.test(
        path,
      ),
  );
  if (outside.length)
    throw new Error(
      `The helper bundles code outside the release: ${outside[0]}`,
    );
  for (const output of Object.values(result.metafile.outputs))
    for (const { path } of output.imports)
      if (!builtinModules.includes(path.replace(/^node:/, "")))
        throw new Error(`The helper imports ${path}`);
  const licenses = [];
  for (const name of ["@setu-ts/common", "@setu-ts/diagnostics-plugin"]) {
    const entry = release.packages.find((p) => p.name === name);
    const license = await readFile(
      join(root, "node_modules", name, "LICENSE"),
      "utf8",
    );
    licenses.push({ ...entry, license });
  }
  return { sha256: sha256(await readFile(outfile)), licenses };
}

/** `setu new --help` must list exactly the templates the plan knows. */
export function checkHelp(cli, env, run = exec) {
  const listed = helpTemplates(
    run(process.execPath, [cli, "new", "--help"], { env }),
  );
  if (JSON.stringify(listed) !== JSON.stringify(TEMPLATES))
    throw new Error(`The CLI lists templates ${listed.join(", ")}`);
}

/** The plan's four fixtures, from the public bin only. */
export function scaffoldFixtures(cli, dir, env, run = exec) {
  const setu = (...args) =>
    run(process.execPath, [cli, ...args], { cwd: dir, env });
  const port = ["--devtool", "--devtool-port", String(PORT)];
  for (const runtime of ["deno", "node"]) {
    setu(
      "new",
      `d04-${runtime}`,
      "--runtime",
      runtime,
      ...port,
      "--yes",
      "--dir",
      ".",
    );
    setu(
      "new",
      `d04-${runtime}-ws`,
      "--workspace",
      "--runtime",
      runtime,
      "--port",
      "23100",
      "--yes",
      "--dir",
      ".",
    );
    setu(
      "generate",
      "app",
      "api",
      ...port,
      "--port",
      "23101",
      "--dir",
      `d04-${runtime}-ws`,
    );
    setu(
      "generate",
      "app",
      "worker",
      "--port",
      "23102",
      "--depends-on",
      "api",
      "--dir",
      `d04-${runtime}-ws`,
    );
  }
}

/** The refusal a starter-composed template gives, by command. */
const refusal = (result, command) =>
  command === "new"
    ? result.status === REFUSED.status &&
      String(result.stderr).includes(REFUSED.text)
    : result.status === 1 && String(result.stderr).includes(REFUSED.enableText);

/**
 * Every template on both runtimes, enabled both ways a user can: `setu new
 * --devtool`, and `setu devtool enable` on a project created without it,
 * standalone and as a workspace member. Workspace members are enabled at
 * distinct ports. Returns the refusals, which must be the starter's only.
 */
export function scaffoldTemplates(cli, dir, env, spawn = spawnSync) {
  const refused = [];
  const setu = (args, expectRefusal) => {
    const result = spawn(process.execPath, [cli, ...args], {
      cwd: dir,
      env,
      encoding: "utf8",
      timeout: 600_000,
    });
    if (expectRefusal && !refusal(result, args[0]))
      // The starter must refuse: success would leave it without an entry,
      // and the catalog comparison alone would not notice.
      throw new Error(
        `setu ${args.join(" ")} exited with ${result.status} instead of the starter's refusal: ${String(result.stderr).slice(-500)}`,
      );
    if (expectRefusal) {
      const target =
        args[0] === "new"
          ? args[1]
          : args[2].startsWith("--")
            ? args[args.indexOf("--dir") + 1]
            : args[2];
      refused.push({
        command: args.slice(0, args[0] === "new" ? 1 : 2).join(" "),
        target,
        text: String(result.stderr).trim().split("\n")[0],
      });
      return false;
    }
    if (result.status !== 0)
      throw new Error(
        `setu ${args.join(" ")} exited with ${result.status}: ${String(result.stderr).slice(-500)}`,
      );
    return true;
  };
  const port = (offset) => ["--devtool-port", String(TEMPLATE_PORT + offset)];
  for (const runtime of ["deno", "node"]) {
    for (const { template, style, name } of scaffoldMatrix()) {
      const shape = [
        ...(template === "none" ? [] : ["--template", template]),
        ...(style === undefined ? [] : ["--style", style]),
      ];
      const starter = template === REFUSED.template;
      setu(
        [
          "new",
          `${runtime}-${name}`,
          "--runtime",
          runtime,
          ...shape,
          "--devtool",
          ...port(0),
          "--yes",
          "--dir",
          ".",
        ],
        starter,
      );
      setu(
        [
          "new",
          `${runtime}-${name}-enabled`,
          "--runtime",
          runtime,
          ...shape,
          "--yes",
          "--dir",
          ".",
        ],
        false,
      );
      setu(
        [
          "devtool",
          "enable",
          ...port(0),
          "--dir",
          `${runtime}-${name}-enabled`,
        ],
        starter,
      );
    }
    const ws = `${runtime}-ws`;
    setu(
      [
        "new",
        ws,
        "--workspace",
        "--runtime",
        runtime,
        "--port",
        "23200",
        "--yes",
        "--dir",
        ".",
      ],
      false,
    );
    let offset = 0;
    for (const { template, style, name } of scaffoldMatrix()) {
      const member = `m-${name}`;
      setu(
        [
          "generate",
          "app",
          member,
          ...(template === "none" ? [] : ["--template", template]),
          ...(style === undefined ? [] : ["--style", style]),
          "--dir",
          ws,
        ],
        false,
      );
      setu(
        ["devtool", "enable", member, ...port(offset++), "--dir", ws],
        template === REFUSED.template,
      );
    }
  }
  return refused;
}

/** An entry at the catalog placeholder, as entryMatches compares it. */
export const atPlaceholder = (entry) =>
  entry.replace(/\n {2}port: \d+, \/\/ IPv4/, "\n  port: 49191, // IPv4");

const exists = (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

/**
 * Reads the catalog sources out of the generated trees. Every template
 * project must render a development entry unless `refused` (from
 * scaffoldTemplates) names it.
 */
export async function collectGenerated(
  fixtures,
  templates,
  refused = [],
  expected = expectedTemplates(),
) {
  const excused = new Set(refused.map(({ target }) => target));
  const checked = new Set();
  const require = (found, path) => {
    checked.add(relative(templates, path));
    if (!found && !excused.has(basename(path)))
      throw new Error(`${path} rendered no development entry`);
  };
  const deno = {
    standalone: [],
    member: [],
    runner: [],
    rootTask: [],
    tasks: [],
    siblingTasks: [],
  };
  const node = {
    standalone: [],
    member: [],
    runner: [],
    rootScript: [],
    devScript: [],
    siblingScripts: [],
  };
  const sources = [];
  const read = async (path) => {
    sources.push(path);
    return text(path);
  };
  const json = async (path) => JSON.parse(await read(path));
  /** One project's entry and dev task or scripts; false when it has no entry. */
  const project = async (at, runtime, member) => {
    if (!(await exists(join(at, "main.dev.ts")))) return false;
    const entry = await read(join(at, "main.dev.ts"));
    if (runtime === "deno") {
      deno[member ? "member" : "standalone"].push(atPlaceholder(entry));
      deno.tasks.push((await json(join(at, "deno.json"))).tasks?.dev);
    } else {
      node[member ? "member" : "standalone"].push(atPlaceholder(entry));
      node.devScript.push((await json(join(at, "package.json"))).scripts?.dev);
    }
    return true;
  };
  const workspace = async (at, runtime, strict) => {
    if (runtime === "deno") {
      deno.runner.push(await read(join(at, "scripts/dev.ts")));
      deno.rootTask.push((await json(join(at, "deno.json"))).tasks?.dev);
    } else {
      node.runner.push(await read(join(at, "scripts/dev.mjs")));
      node.rootScript.push((await json(join(at, "package.json"))).scripts?.dev);
    }
    for (const member of (await readdir(join(at, "apps"))).sort()) {
      const path = join(at, "apps", member);
      const found = await project(path, runtime, true);
      if (strict) require(found, path);
      // The runner starts an unselected member's `start`, instrumented or not.
      if (runtime === "deno")
        deno.siblingTasks.push(
          (await json(join(path, "deno.json"))).tasks?.start,
        );
      if (!found && runtime === "node")
        node.siblingScripts.push(
          (await json(join(path, "package.json"))).scripts?.["start:dev"],
        );
    }
  };
  for (const name of (await readdir(templates)).sort()) {
    const at = join(templates, name);
    const runtime = name.startsWith("deno-") ? "deno" : "node";
    if (name.endsWith("-ws")) await workspace(at, runtime, true);
    else require(await project(at, runtime, false), at);
  }
  // A project the CLI reported creating but never wrote is missing too.
  for (const path of expected)
    if (!checked.has(path) && !excused.has(basename(path)))
      throw new Error(`${join(templates, path)} was not generated`);
  for (const runtime of ["deno", "node"]) {
    await project(join(fixtures, `d04-${runtime}`), runtime, false);
    // The fixture workspaces keep an uninstrumented sibling on purpose.
    await workspace(join(fixtures, `d04-${runtime}-ws`), runtime, false);
  }
  for (const [label, values] of [
    ...Object.entries(deno),
    ...Object.entries(node),
  ])
    if (
      values.length === 0 ||
      values.some((value) => typeof value !== "string")
    )
      throw new Error(`A scaffold rendered no ${label}`);
  return { generated: { deno, node }, sources };
}

/** Every project scaffoldTemplates generates, relative to its directory. */
export function expectedTemplates() {
  const paths = [];
  for (const runtime of ["deno", "node"])
    for (const { name } of scaffoldMatrix())
      paths.push(
        `${runtime}-${name}`,
        `${runtime}-${name}-enabled`,
        `${runtime}-ws/apps/m-${name}`,
      );
  return paths;
}

/** Where the overlay lands: each fixture's instrumented project. */
export const OVERLAY_TARGETS = [
  "d04-deno",
  "d04-node",
  "d04-deno-ws/apps/api",
  "d04-node-ws/apps/api",
];

/**
 * Copies the fixed overlay over the CLI-owned controllers seam only; the
 * entry, tasks, scripts and runner stay CLI output. Returns what it wrote.
 */
export async function applyOverlay(root, fixtures) {
  const sources = [
    ["test/fixtures/release/app-overlay.ts", "src/controllers/index.ts"],
    [
      "test/fixtures/release/hostile-labels.json",
      "src/controllers/hostile-labels.json",
    ],
    ["test/fixtures/release/plugins-overlay.ts", "src/plugins/index.ts"],
  ];
  const written = [];
  for (const target of OVERLAY_TARGETS)
    for (const [from, to] of sources) {
      const path = join(fixtures, target, to);
      if (to.endsWith("index.ts") && !(await exists(path)))
        throw new Error(`${target} has no ${to} seam to overlay`);
      const data = await readFile(join(root, from));
      await writeFile(path, data);
      written.push({ path: relative(fixtures, path), sha256: sha256(data) });
    }
  for (const target of OVERLAY_TARGETS) {
    const path = join(fixtures, target, "setu.config.ts");
    const data = Buffer.from(approveLabels(await readFile(path, "utf8")));
    await writeFile(path, data);
    written.push({ path: relative(fixtures, path), sha256: sha256(data) });
  }
  return written;
}

/** The generated lines the label patch replaces; each must appear exactly once. */
const CONFIG_IMPORT =
  "import { registerGeneratedRoutes } from './src/controllers/index.ts';";
const CONFIG_DIAGNOSTICS =
  "...(devtool?.diagnostics !== undefined ? { diagnostics: devtool.diagnostics } : {}),";

/**
 * Patches a generated setu.config.ts so the application approves its hostile
 * route paths as labels. Approval is the application's decision; the entry,
 * which preflight compares, is untouched. Refuses unless each generated line
 * appears exactly once.
 */
export function approveLabels(config) {
  for (const line of [CONFIG_IMPORT, CONFIG_DIAGNOSTICS])
    if (config.split(line).length !== 2)
      throw new Error(
        `setu.config.ts does not hold exactly one ${JSON.stringify(line.slice(0, 40))}`,
      );
  return config
    .replace(
      CONFIG_IMPORT,
      "import { registerGeneratedRoutes, D04_HOSTILE_ROUTES } from './src/controllers/index.ts';",
    )
    .replace(
      CONFIG_DIAGNOSTICS,
      "// D04 fixture overlay: the application approves its hostile route labels.\n    ...(devtool?.diagnostics !== undefined\n      ? { diagnostics: { ...devtool.diagnostics, labels: { ...devtool.diagnostics.labels, routes: [...D04_HOSTILE_ROUTES] } } }\n      : {}),",
    );
}

/** The source-pin preparation's Deno variants: raw and `deno fmt` output. */
export function denoVariants(run = exec) {
  return (rendering) => [
    ...new Set([
      rendering,
      run(
        "deno",
        [
          "fmt",
          "--no-config",
          "--single-quote",
          "--line-width",
          "100",
          "--ext",
          "ts",
          "-",
        ],
        {
          input: rendering,
          stdio: ["pipe", "pipe", "pipe"],
        },
      ).replace(/\r\n/g, "\n"),
    ]),
  ];
}

/** Every manifest under a fixture, outside installed dependencies. */
export async function manifests(dir) {
  const found = [];
  const walk = async (at) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.name === "deno.json" || entry.name === "package.json")
        found.push(path);
    }
  };
  await walk(dir);
  return found.sort();
}

/** Rewrites each manifest's framework specifiers to the exact release. */
export async function pinFixture(dir, version) {
  for (const path of await manifests(dir)) {
    const runtime = path.endsWith("deno.json") ? "deno" : "node";
    const pinned = rewriteSpecifiers(await readJson(path), runtime, version);
    const left = inexactSpecifiers(pinned, runtime, version);
    if (left.length) throw new Error(`${path} still names ${left.join(", ")}`);
    await writeJson(path, pinned);
  }
}

/** The release's integrity for each framework package a deno.lock records. */
export function checkDenoLock(lock, release) {
  const byName = new Map(release.packages.map((p) => [p.name, p]));
  const problems = [];
  let found = 0;
  for (const [key, entry] of Object.entries(lock?.npm ?? {})) {
    const match = /^(@setu-ts\/[^@]+)@([^_]+)/.exec(key);
    if (!match) continue;
    found++;
    const wanted = byName.get(match[1]);
    if (
      !wanted ||
      match[2] !== wanted.version ||
      entry.integrity !== wanted.integrity
    )
      problems.push(`deno.lock ${key} is not the release's`);
  }
  if (found === 0) problems.push("deno.lock records no framework package");
  if (problems.length) throw new Error(problems.join("; "));
}

/** Installs a fixture once, freezes its own lock and returns its hash. */
export async function freezeFixture(dir, runtime, release, env, run = exec) {
  if (runtime === "deno") {
    run("deno", ["install"], { cwd: dir, env });
    const lock = await readFile(join(dir, "deno.lock"));
    checkDenoLock(JSON.parse(lock.toString("utf8")), release);
    await writeJson(
      join(dir, "deno.json"),
      freezeDenoConfig(await readJson(join(dir, "deno.json"))),
    );
    return { lock: "deno.lock", lockSha256: sha256(lock) };
  }
  // As of the release set's publication: the scaffold's ranges (tsx ^4.20.0)
  // would otherwise float with every later registry release.
  run(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      `--before=${release.resolvedBefore}`,
    ],
    { cwd: dir, env },
  );
  const lock = await readFile(join(dir, "package-lock.json"));
  const parsed = JSON.parse(lock.toString("utf8"));
  checkLock(parsed, release, [
    "@setu-ts/common",
    "@setu-ts/kernel",
    "@setu-ts/runtime",
  ]);
  const tsx = parsed.packages?.["node_modules/tsx"]?.version;
  if (tsx !== release.tsx)
    throw new Error(`The fixture installed tsx ${tsx}, not ${release.tsx}`);
  if (!(await stat(join(dir, "node_modules/.bin/tsx")).catch(() => null)))
    throw new Error("The fixture's install did not hoist tsx to its root");
  return { lock: "package-lock.json", lockSha256: sha256(lock) };
}

/** Bundles the product's discovery and preflight against the release catalog. */
export async function launchChecker(root) {
  const outfile = join(root, OUT, "launch-check.cjs");
  await build({
    stdin: {
      contents:
        'export { discover } from "./src/discovery/discover.ts"; export { prepareLaunch } from "./src/launch/preflight.ts";',
      resolveDir: root,
      loader: "ts",
    },
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    mainFields: ["module", "main"],
    target: "node24",
    logLevel: "silent",
    plugins: [
      {
        name: "release-catalog",
        setup(context) {
          context.onResolve({ filter: /recipes\.json$/ }, () => ({
            path: join(root, OUT, "recipes.json"),
          }));
        },
      },
    ],
  });
  return createRequire(import.meta.url)(outfile);
}

/**
 * The preflight accepts every fixture and a workspace copy whose member moved
 * to port 49192, and refuses the nested npm workspace and the Bun lock.
 */
export async function proveLaunches(fixtures, api) {
  const accepted = [];
  const accept = async (root, port) => {
    const { projects, issues } = await api.discover([root]);
    const launchable = projects.filter(launchable_);
    if (issues.length || launchable.length !== 1)
      throw new Error(`Discovery refused ${root}`);
    for (const project of launchable) {
      if (project.member !== null && project.diagnosticsPort !== port)
        throw new Error(
          `${root} member ${project.member} is not on port ${port}`,
        );
      const descriptor = await api.prepareLaunch(project, port);
      accepted.push({
        root: relative(fixtures, root),
        member: project.member,
        port: descriptor.port,
      });
    }
  };
  for (const name of FIXTURE_NAMES) await accept(join(fixtures, name), PORT);
  for (const runtime of ["deno", "node"]) {
    const copy = join(fixtures, "copies", `d04-${runtime}-ws-49192`);
    await rm(copy, { recursive: true, force: true });
    await cp(join(fixtures, `d04-${runtime}-ws`), copy, {
      recursive: true,
      verbatimSymlinks: true,
    });
    const entryPath = join(copy, "apps/api/main.dev.ts");
    const moved = reallocateMember(
      await readJson(join(copy, "setu.workspace.json")),
      await readFile(entryPath, "utf8"),
      "api",
      PORT + 1,
    );
    await writeJson(join(copy, "setu.workspace.json"), moved.manifest);
    await writeFile(entryPath, moved.entry);
    await accept(copy, PORT + 1);
  }
  const refusals = {};
  const nested = join(fixtures, "copies", "outer");
  await rm(nested, { recursive: true, force: true });
  await mkdir(nested, { recursive: true });
  await cp(join(fixtures, "d04-node-ws"), join(nested, "inner"), {
    recursive: true,
    verbatimSymlinks: true,
  });
  // Controls: each copy is accepted until the one refused element is added.
  await accept(join(nested, "inner"), PORT);
  await writeJson(join(nested, "package.json"), {
    private: true,
    workspaces: ["inner"],
  });
  refusals["nested-npm-workspace"] = await refused(api, join(nested, "inner"));
  const bun = join(fixtures, "copies", "d04-node-bun");
  await rm(bun, { recursive: true, force: true });
  await cp(join(fixtures, "d04-node"), bun, {
    recursive: true,
    verbatimSymlinks: true,
  });
  await accept(bun, PORT);
  await writeFile(join(bun, "bun.lock"), "{}\n");
  refusals["bun-lock"] = await refused(api, bun);
  return { accepted, refusals };
}

/** A standalone project, or a member the CLI instrumented. */
const launchable_ = (project) =>
  project.member === null || project.diagnosticsPort !== null;

/** Where the product refuses a project: discovery or launch preparation. */
async function refused(api, root) {
  const { projects, issues } = await api.discover([root]);
  if (issues.length) return { stage: "discovery", issues: issues.map(String) };
  for (const project of projects.filter(launchable_)) {
    const error = await api
      .prepareLaunch(
        project,
        project.member === null ? PORT : project.diagnosticsPort,
      )
      .then(
        () => null,
        (failure) => failure,
      );
    if (error === null) throw new Error(`The preflight accepted ${root}`);
  }
  if (!projects.some(launchable_))
    throw new Error(`Discovery found nothing in ${root}`);
  return { stage: "launch-preparation", error: "PREPARATION_FAILED" };
}

/** One evidence record per refusal; preparation has no candidate yet. */
export function refusalRecord(name, refusal, context) {
  const record = {
    candidateSha256: null,
    releaseSetSha256: context.releaseSha256,
    sourceCommit: context.commit,
    fixtureSha256: context.fixtureSha256,
    command: ["npm", "run", "prepare:published-framework"],
    exitStatus: 0,
    startedAt: context.startedAt,
    endedAt: context.endedAt,
    product: null,
    versions: {
      editor: null,
      node: process.versions.node,
      electron: null,
      os: process.platform,
      arch: process.arch,
    },
    context: "refusal",
    bounds: {},
    cleanup: "not-applicable",
    logs: [],
    result: "pass",
    detail: { name, ...refusal },
  };
  const problems = validateEvidence(record);
  if (problems.length)
    throw new Error(`${name} evidence: ${problems.join("; ")}`);
  return record;
}

/** The launch's fixed npm settings, read from the product source. */
export async function npmEnvironment(root) {
  const result = await build({
    stdin: {
      contents:
        'export { NPM_ENVIRONMENT } from "./src/launch/credentials.ts";',
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const module = await import(
    "data:text/javascript," + encodeURIComponent(result.outputFiles[0].text)
  );
  return { ...module.NPM_ENVIRONMENT };
}

/* c8 ignore start -- sequences the tested steps against the network and disk */
export async function main(root = process.cwd()) {
  const startedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const release = await readJson(join(root, "scripts/framework-release.json"));
  const version = checkRelease(
    release,
    await readJson(join(root, "scripts/framework-pin.json")),
  );
  checkTools(
    {
      node: process.version,
      npm: exec("npm", ["--version"]),
      deno: exec("deno", ["--version"]),
    },
    release,
  );
  const NPM_ENVIRONMENT = await npmEnvironment(root);
  const env = preparationEnvironment(NPM_ENVIRONMENT);
  await rm(join(root, OUT), { recursive: true, force: true });
  await mkdir(join(root, OUT), { recursive: true });
  const cli = await installCli(root, release, env);
  const client = await buildClient(root, release);
  const commonSha256 = await verifiedCommon(root);
  checkHelp(cli.bin, env);
  const fixtures = join(root, FIXTURES);
  await rm(fixtures, { recursive: true, force: true });
  await mkdir(join(fixtures, "templates"), { recursive: true });
  scaffoldFixtures(cli.bin, fixtures, env);
  const refusedTemplates = scaffoldTemplates(
    cli.bin,
    join(fixtures, "templates"),
    env,
  );
  const { generated, sources } = await collectGenerated(
    fixtures,
    join(fixtures, "templates"),
    refusedTemplates,
  );
  const catalog = deriveCatalog(generated, release.commit, denoVariants());
  const local = await readJson(join(root, ".tmp/artifacts/recipes.json"));
  const differences = catalogDifferences(catalog, local);
  if (differences.length)
    throw new Error(
      `The published catalog differs from the source pin's: ${differences.join(", ")}`,
    );
  await writeJson(join(root, OUT, "recipes.json"), catalog);
  const overlay = await applyOverlay(root, fixtures);
  const frozen = [];
  for (const name of FIXTURE_NAMES) {
    const dir = join(fixtures, name);
    await pinFixture(dir, version);
    frozen.push({
      name,
      runtime: name.includes("deno") ? "deno" : "node",
      ...(await freezeFixture(
        dir,
        name.includes("deno") ? "deno" : "node",
        release,
        env,
      )),
    });
  }
  // Hashed once the fixtures are pinned and frozen, so the digest names the
  // generated files as they are launched, not as first rendered.
  const generatedFiles = [];
  for (const path of sources)
    generatedFiles.push({
      path: relative(fixtures, path),
      sha256: sha256(await readFile(path)),
    });
  const proof = await proveLaunches(fixtures, await launchChecker(root));
  const fixtureSha256 = sha256(
    JSON.stringify({ overlay, frozen, generated: generatedFiles }),
  );
  const releaseSha256 = releaseDigest(release);
  const endedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  await mkdir(join(root, EVIDENCE, "refusal"), { recursive: true });
  for (const [name, refusal] of Object.entries(proof.refusals))
    await writeJson(
      join(root, EVIDENCE, "refusal", `${name}.json`),
      refusalRecord(name, refusal, {
        releaseSha256,
        commit: release.commit,
        fixtureSha256,
        startedAt,
        endedAt,
      }),
    );
  await writeJson(join(root, OUT, "licenses.json"), client.licenses);
  const recipes = await readFile(join(root, OUT, "recipes.json"));
  await writeJson(join(root, OUT, "provenance.json"), {
    kind: "published",
    commit: release.commit,
    releaseSha256,
    packages: release.packages,
    bundled: client.licenses.map(({ name, version }) => ({ name, version })),
    node: release.node,
    npm: release.npm,
    tsx: release.tsx,
    deno: release.deno,
    cliLockSha256: cli.lockSha256,
    clientSha256: client.sha256,
    commonSha256,
    recipesSha256: sha256(recipes),
    licensesSha256: sha256(await readFile(join(root, OUT, "licenses.json"))),
    generated: generatedFiles,
    refusedTemplates,
    overlay,
    fixtures: frozen,
    fixtureSha256,
    accepted: proof.accepted,
  });
  return { releaseSha256, recipesSha256: sha256(recipes) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { releaseSha256 } = await main();
    console.log(`Prepared the published release set ${releaseSha256}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
/* c8 ignore stop */
