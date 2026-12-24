import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile, rm, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { preparedFrameworkSha256 } from "./framework-integrity.mjs";
const source = process.argv[2];
if (!source)
  throw new Error(
    "Usage: npm run prepare:framework -- <clean framework checkout>",
  );
const pin = JSON.parse(await readFile("scripts/framework-pin.json", "utf8"));
if (
  !execFileSync("deno", ["--version"], { encoding: "utf8" }).startsWith(
    "deno " + pin.deno + " ",
  )
)
  throw new Error("Prepare with the qualified Deno version");
const git = (...args) =>
  execFileSync("git", args, { cwd: source, encoding: "utf8" }).trim();
if (git("rev-parse", "HEAD") !== pin.commit || git("status", "--porcelain"))
  throw new Error("Framework must be clean at the pinned commit");
const archive = execFileSync(
  "git",
  ["archive", "HEAD", "packages", "tsconfig.base.json", "LICENSE"],
  { cwd: source, maxBuffer: 128 * 1024 * 1024 },
);
const root = resolve(".tmp/framework");
await rm(root, { recursive: true, force: true });
await mkdir(root, { recursive: true });
execFileSync("tar", ["-xf", "-", "-C", root], { input: archive });
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
await mkdir(".tmp/artifacts", { recursive: true });
const alias = { "@setu-ts/common": `${root}/packages/common/src/index.ts` };
// Third-party packages the prepared sources import, installed once at the
// versions the framework locks: the CLI bundle's parsers, and what the Node
// test fixtures run the sources with under tsx.
const lock = await readFile(resolve(source, "pnpm-lock.yaml"), "utf8");
const locked = (name) => {
  const escaped = name.replace(/[/@.-]/g, (c) => "\\" + c);
  const version = new RegExp(`^ {2}'?${escaped}@([0-9][^:(']*)`, "m").exec(
    lock,
  )?.[1];
  if (version === undefined)
    throw new Error(`The framework lock has no ${name}`);
  return version;
};
const fixtureDeps = resolve(".tmp/node-fixture-deps");
await rm(fixtureDeps, { recursive: true, force: true });
await mkdir(fixtureDeps, { recursive: true });
await writeFile(
  `${fixtureDeps}/package.json`,
  JSON.stringify({
    private: true,
    dependencies: Object.fromEntries(
      ["hono", "@hono/node-server", "ipaddr.js", "smol-toml", "tsx"].map(
        (name) => [name, locked(name)],
      ),
    ),
  }),
);
execFileSync(
  "npm",
  [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--loglevel=error",
  ],
  { cwd: fixtureDeps, stdio: "inherit", timeout: 300000 },
);
const cliAlias = {
  ...alias,
  "@setu-ts/runtime": `${root}/packages/runtime/src/index.ts`,
  "@setu-ts/secrets-plugin": `${root}/packages/secrets-plugin/src/index.ts`,
  "ipaddr.js": `${fixtureDeps}/node_modules/ipaddr.js`,
  "smol-toml": `${fixtureDeps}/node_modules/smol-toml`,
};
await build({
  stdin: {
    contents: `export { createDiagnosticsClient } from ${JSON.stringify(root + "/packages/diagnostics-plugin/src/index.ts")};`,
    resolveDir: root,
  },
  outfile: ".tmp/artifacts/client.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  alias,
});
await build({
  stdin: {
    contents: `export { renderDevEntry } from './packages/cli/src/devtool/dev-entry.ts'; export { workspaceDevRunner } from './packages/cli/src/workspace/dev-runner.ts'; export { workspaceProfile } from './packages/cli/src/workspace/runtime-profile.ts'; export { devtoolTasks } from './packages/cli/src/templates/project-files.ts'; export { nodeDevtoolDevScript, nodeDevtoolEnvFileFlag } from './packages/cli/src/devtool/npm-manifest.ts'; export { TEMPLATES } from './packages/cli/src/constants.ts';`,
    resolveDir: root,
  },
  outfile: ".tmp/artifacts/generator.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  alias: cliAlias,
});
const generator = await import(
  pathToFileURL(resolve(".tmp/artifacts/generator.mjs")).href
);
const normalize = (text) => text.replace(/\r\n/g, "\n");
const format = (text) =>
  execFileSync(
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
    { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] },
  );
const variants = (text) => [
  ...new Set([normalize(text), normalize(format(text))]),
];
for (const name of [
  "nodeDevtoolDevScript",
  "nodeDevtoolEnvFileFlag",
  "TEMPLATES",
])
  if (generator[name] === undefined)
    throw new Error(`The pinned CLI does not export ${name}`);
const profile = generator.workspaceProfile("deno");
const nodeProfile = generator.workspaceProfile("node");
// Node recipes are read from what the CLI bundled from this commit writes. It
// formats every file with Prettier, so the render alone is not the file, and a
// sibling's `start:dev` depends on its template, which the CLI renders
// privately. The CLI must format with the Prettier version the framework locks.
const lockedPrettier = /^ {2}prettier@([0-9][^:(]*):/m.exec(
  await readFile(resolve(source, "pnpm-lock.yaml"), "utf8"),
)?.[1];
const formatter = JSON.parse(
  await readFile("node_modules/prettier-framework/package.json", "utf8"),
).version;
if (lockedPrettier !== formatter)
  throw new Error(
    `The framework locks prettier ${lockedPrettier}; prettier-framework is ${formatter}`,
  );
const cliRoot = resolve(".tmp/artifacts/cli");
await rm(cliRoot, { recursive: true, force: true });
await mkdir(`${cliRoot}/node_modules`, { recursive: true });
await symlink(
  resolve("node_modules/prettier-framework"),
  `${cliRoot}/node_modules/prettier`,
);
await build({
  entryPoints: [root + "/packages/cli/src/bin.ts"],
  outfile: `${cliRoot}/cli.mjs`,
  bundle: true,
  platform: "node",
  format: "esm",
  alias: cliAlias,
  external: ["esbuild", "prettier", "tsx", "@hono/node-server", "ws"],
  banner: {
    js: "import{createRequire}from'module';const require=createRequire(import.meta.url);",
  },
  logLevel: "error",
});
const scratch = resolve(".tmp/artifacts/node-templates");
await rm(scratch, { recursive: true, force: true });
await mkdir(scratch, { recursive: true });
const cli = (...args) =>
  execFileSync(process.execPath, [`${cliRoot}/cli.mjs`, ...args], {
    cwd: scratch,
    // Piped, so a failure says why.
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 120000,
  });
const json = async (path) =>
  JSON.parse(await readFile(`${scratch}/${path}`, "utf8"));
const text = async (path) =>
  normalize(await readFile(`${scratch}/${path}`, "utf8"));
cli(
  "new",
  "app",
  "--runtime",
  "node",
  "--devtool",
  "--devtool-port",
  "49191",
  "--yes",
  "--dir",
  ".",
);
// The CLI refuses a port anything on this machine holds. These are below the
// range Linux hands to outgoing connections (32768 up), where one could hold
// 49192 for a moment and fail the whole preparation. The base port reaches
// only the manifest; entries are compared at the placeholder.
cli(
  "new",
  "ws",
  "--workspace",
  "--runtime",
  "node",
  "--port",
  "23100",
  "--yes",
  "--dir",
  ".",
);
cli(
  "generate",
  "app",
  "api",
  "--devtool",
  "--devtool-port",
  "29191",
  "--dir",
  "ws",
);
const siblingScripts = new Set();
for (const template of ["none", ...generator.TEMPLATES]) {
  cli(
    "generate",
    "app",
    `m-${template}`,
    ...(template === "none" ? [] : ["--template", template]),
    "--dir",
    "ws",
  );
  const script = (await json(`ws/apps/m-${template}/package.json`)).scripts?.[
    "start:dev"
  ];
  if (typeof script !== "string")
    throw new Error(`Template ${template} rendered no start:dev script`);
  siblingScripts.add(script);
}
// `setu devtool enable` formats a Node entry with the project's own Prettier
// settings, so its rendering differs from `setu new --devtool`'s (measured on
// cli@0.12.0; 0.14.1 writes one). Every one is what a user's project can hold. An entry at
// another port is compared at the placeholder, as entryMatches compares it.
cli("new", "app-enabled", "--runtime", "node", "--yes", "--dir", ".");
cli("devtool", "enable", "--devtool-port", "29191", "--dir", "app-enabled");
cli("generate", "app", "plain", "--dir", "ws");
cli("devtool", "enable", "plain", "--devtool-port", "29192", "--dir", "ws");
const atPlaceholder = (entry) =>
  entry.replace(/\n {2}port: \d+, \/\/ IPv4/, "\n  port: 49191, // IPv4");
const node = {
  standalone: [
    ...new Set([
      await text("app/main.dev.ts"),
      atPlaceholder(await text("app-enabled/main.dev.ts")),
    ]),
  ],
  member: [
    ...new Set([
      atPlaceholder(await text("ws/apps/api/main.dev.ts")),
      atPlaceholder(await text("ws/apps/plain/main.dev.ts")),
    ]),
  ],
  runner: [await text("ws/scripts/dev.mjs")],
  rootScript: (await json("ws/package.json")).scripts?.dev,
  devScript: (await json("app/package.json")).scripts?.dev,
  siblingScripts: [...siblingScripts].sort(),
};
if (
  node.devScript !==
    generator.nodeDevtoolDevScript(generator.nodeDevtoolEnvFileFlag()) ||
  (await json("ws/apps/api/package.json")).scripts?.dev !== node.devScript ||
  node.rootScript !== nodeProfile.runAll ||
  ![...node.standalone, ...node.member].every((entry) =>
    entry.includes("\n  port: 49191, // IPv4 loopback only;"),
  )
)
  throw new Error("The pinned CLI's Node scaffold does not match its exports");
// A Deno `dev` task depends on its template and style (the rest, microservice
// and class-based templates write a dotenv and add --env-file), so it is read
// from each scaffold too. `--style` applies only to rest and microservice. The
// one refusal expected is the full-stack starter's, which cannot take the
// devtool; any other failure stops preparation rather than shrink the catalog.
// devtoolTasks(FUNCTIONAL_MODULE_MANIFEST) is no longer seeded: no 0.12.0
// scaffold writes it (every dotenv template adds --env-file), and the
// published preparation derives the catalog from scaffolds only.
const denoTasks = new Set([generator.devtoolTasks().dev]);
const styled = new Set(["rest", "microservice"]);
for (const template of ["none", ...generator.TEMPLATES])
  for (const style of styled.has(template)
    ? [undefined, "functional", "class-based"]
    : [undefined]) {
    const name = `d-${template}-${style ?? "default"}`;
    const run = spawnSync(
      process.execPath,
      [
        `${cliRoot}/cli.mjs`,
        "new",
        name,
        "--runtime",
        "deno",
        ...(template === "none" ? [] : ["--template", template]),
        ...(style === undefined ? [] : ["--style", style]),
        "--devtool",
        "--devtool-port",
        "49191",
        "--yes",
        "--dir",
        ".",
      ],
      { cwd: scratch, encoding: "utf8", timeout: 120000 },
    );
    if (
      template === "full-stack" &&
      run.status === 2 &&
      run.stderr.includes("The devtool therefore cannot be enabled")
    )
      continue;
    if (run.status !== 0)
      throw new Error(`Template ${template} (${style}) failed to scaffold`);
    const config = await readFile(`${scratch}/${name}/deno.json`, "utf8").catch(
      () => readFile(`${scratch}/${name}/deno.jsonc`, "utf8"),
    );
    const task = JSON.parse(config).tasks?.dev;
    if (typeof task !== "string")
      throw new Error(`Template ${template} (${style}) rendered no dev task`);
    denoTasks.add(task);
  }
// The workspace runner starts every unselected Deno member with its `start`
// task, which differs from `dev` by more than the entry (`NODE_ENV=production`
// since 0.14.1), so it is read from a member of each template.
cli(
  "new",
  "d-ws",
  "--workspace",
  "--runtime",
  "deno",
  "--port",
  "23100",
  "--yes",
  "--dir",
  ".",
);
const denoSiblingTasks = new Set();
for (const template of ["none", ...generator.TEMPLATES]) {
  cli(
    "generate",
    "app",
    `m-${template}`,
    ...(template === "none" ? [] : ["--template", template]),
    "--dir",
    "d-ws",
  );
  const task = (await json(`d-ws/apps/m-${template}/deno.json`)).tasks?.start;
  if (typeof task !== "string")
    throw new Error(`Template ${template} rendered no start task`);
  denoSiblingTasks.add(task);
}
await rm(scratch, { recursive: true, force: true });
const recipes = {
  commit: pin.commit,
  standalone: variants(
    generator.renderDevEntry({ devtoolPort: 49191 }, "deno"),
  ),
  member: variants(
    generator.renderDevEntry(
      {
        devtoolPort: 49191,
        port: { symbol: "SERVICE_PORT", from: "./src/discovery/services.ts" },
      },
      "deno",
    ),
  ),
  runner: variants(generator.workspaceDevRunner(profile).contents),
  rootTask: profile.runAll,
  tasks: [...denoTasks].sort(),
  siblingTasks: [...denoSiblingTasks].sort(),
  node,
};
await writeFile(
  ".tmp/artifacts/recipes.json",
  JSON.stringify(recipes, null, 2) + "\n",
);
await writeFile(
  ".tmp/artifacts/provenance.json",
  JSON.stringify(
    {
      kind: "local",
      commit: pin.commit,
      archiveSha256: sha256(archive),
      frameworkSha256: await preparedFrameworkSha256(root),
      clientSha256: sha256(await readFile(".tmp/artifacts/client.cjs")),
      recipesSha256: sha256(await readFile(".tmp/artifacts/recipes.json")),
      license: "MIT",
      deno: pin.deno,
    },
    null,
    2,
  ) + "\n",
);
console.log(`Prepared public helper and CLI recipes from ${pin.commit}`);

await writeFile(
  ".tmp/declaration-config.json",
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      declaration: true,
      emitDeclarationOnly: true,
      noCheck: true,
      rootDir: "framework/packages",
      outDir: "declarations",
      paths: {
        "@setu-ts/common": ["./framework/packages/common/src/index.ts"],
      },
    },
    files: [
      "framework/packages/common/src/index.ts",
      "framework/packages/diagnostics-plugin/src/index.ts",
    ],
  }),
);
execFileSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "-p", ".tmp/declaration-config.json"],
  { stdio: "inherit" },
);
