import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import recipes from "../../.tmp/artifacts/recipes.json";
/**
 * Test files run in parallel processes, and a port that `listen(0)` handed out
 * is free again before the application binds it. Another test, or any outgoing
 * connection, could take it in between. So each process claims its own block,
 * below Linux's outgoing range (32768 and up).
 */
const PORT_BLOCK = 100;
const PORT_BLOCKS = 200;
const FIRST_PORT = 10000;
let claimed: Promise<number> | undefined;
let nextPort = 0;
export async function freePort(): Promise<number> {
  const base = await (claimed ??= claimPortBlock());
  for (let tried = 1; tried < PORT_BLOCK; tried++) {
    const port = base + 1 + (nextPort++ % (PORT_BLOCK - 1));
    if (await bindable(port)) return port;
  }
  throw new Error("No free test port");
}
/**
 * Claims a block by listening on its first port until the process exits, so
 * the system refuses a second claim and releases the claim even on a crash.
 */
export async function claimPortBlock(
  first = process.pid % PORT_BLOCKS,
): Promise<number> {
  for (let tried = 0; tried < PORT_BLOCKS; tried++) {
    const base = FIRST_PORT + ((first + tried) % PORT_BLOCKS) * PORT_BLOCK;
    const claim = createServer();
    const held = await new Promise<boolean>((resolve) => {
      claim.once("error", () => resolve(false));
      claim.listen(base, "127.0.0.1", () => resolve(true));
    });
    if (held) {
      claim.unref();
      return base;
    }
  }
  throw new Error("No free test port block");
}
function bindable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    // No host: applications bind every address, not only loopback.
    server.listen(port, () => server.close(() => resolve(true)));
  });
}
/**
 * Maps every framework package to its prepared source, plus the bare npm
 * specifiers that source imports (each package's own `imports`, test runner
 * excluded). Two packages naming one specifier differently fail the fixture.
 */
export async function frameworkImports(): Promise<Record<string, string>> {
  const imports: Record<string, string> = {};
  const packages = resolve(".tmp/framework/packages");
  for (const name of await readdir(packages)) {
    let text: string;
    try {
      text = await readFile(join(packages, name, "deno.json"), "utf8");
    } catch {
      continue; // Non-package directories have no manifest.
    }
    const manifest = JSON.parse(text) as {
      name: string;
      exports: string | Record<string, string>;
      imports?: Record<string, string>;
    };
    const exports =
      typeof manifest.exports === "string"
        ? { ".": manifest.exports }
        : manifest.exports;
    for (const [key, path] of Object.entries(exports))
      imports[manifest.name + (key === "." ? "" : key.slice(1))] =
        pathToFileURL(join(packages, name, path)).href;
    for (const [key, target] of Object.entries(manifest.imports ?? {})) {
      if (key === "vitest") continue;
      if (imports[key] !== undefined && imports[key] !== target)
        throw new Error(`Conflicting framework import for ${key}`);
      imports[key] = target;
    }
  }
  return imports;
}
export async function preparedProject(
  workspace = false,
  options: { envFile?: string } = {},
): Promise<{
  root: string;
  port: number;
  appPort: number;
  siblingPort: number;
}> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/application-"));
  const port = await freePort(),
    appPort = await freePort(),
    siblingPort = await freePort();
  const imports = await frameworkImports();
  const config = (
    applicationPort: number,
  ) => `import { createApplication } from '@setu-ts/kernel';
import { RuntimePlugin } from '@setu-ts/runtime';
export async function createApp(_env, options = {}) {
 const app = createApplication({plugins:[RuntimePlugin(), ...(options.plugins ?? [])], ...(options.diagnostics ? {diagnostics:options.diagnostics} : {})});
 app.router.get('/ready', c => c.response.json({ready:true, credentialPresent: Boolean(Deno.env.get('SETU_DEVTOOL_SESSION_KEY'))}));
 app.router.get('/items', c => c.response.json({items:[1]}));
 return app;
}
// Fixture application port: ${applicationPort}
`;
  // The catalog's minimal task, or the dotenv-loading one the rest,
  // microservice and class-based templates write, which needs a .env beside
  // it. Since 0.12.0 every read-access task also loads a dotenv, at the path
  // the project chose.
  const loads = (t: string) =>
    t.includes("--env-file") === (options.envFile !== undefined);
  const at = (t: string) => t.replace("=.env", `=${options.envFile}`);
  const task = at(recipes.tasks.find(loads)!);
  // What the runner starts an unselected member with.
  const start = at(recipes.siblingTasks.find(loads)!);
  if (workspace) {
    await mkdir(join(root, "scripts"), { recursive: true });
    await writeFile(join(root, "scripts/dev.ts"), recipes.runner[0]!);
    await writeFile(
      join(root, "setu.workspace.json"),
      JSON.stringify({
        version: 1,
        basePort: appPort,
        runtime: "deno",
        transport: "http",
        members: [
          { name: "api", port: appPort, devtoolPort: port },
          { name: "worker", port: siblingPort, dependsOn: ["api"] },
        ],
      }),
    );
    await writeFile(
      join(root, "deno.json"),
      JSON.stringify({
        imports,
        workspace: ["apps/api", "apps/worker"],
        tasks: { dev: recipes.rootTask },
      }),
    );
    for (const [name, number] of [
      ["api", appPort],
      ["worker", siblingPort],
    ] as const) {
      const dir = join(root, "apps", name);
      await mkdir(join(dir, "src/discovery"), { recursive: true });
      await writeFile(
        join(dir, "src/discovery/services.ts"),
        `export const SERVICE_PORT = ${number};\n`,
      );
      await writeFile(
        join(dir, "deno.json"),
        JSON.stringify({
          tasks: { start, dev: task },
        }),
      );
      await writeFile(join(dir, "setu.config.ts"), config(number));
      await writeFile(
        join(dir, "main.dev.ts"),
        recipes.member[0]!.replace("port: 49191,", `port: ${port},`),
      );
      await writeFile(
        join(dir, "main.ts"),
        `import { createApp } from './setu.config.ts';const app=await createApp();await app.start({port:${number}});Deno.addSignalListener('SIGTERM',()=>{void app.stop().then(()=>Deno.exit());});`,
      );
    }
  } else {
    await writeFile(
      join(root, "deno.json"),
      JSON.stringify({
        imports,
        tasks: { dev: task, start },
      }),
    );
    await writeFile(join(root, "setu.config.ts"), config(appPort));
    await writeFile(
      join(root, "main.dev.ts"),
      recipes.standalone[0]!.replace("port: 49191,", `port: ${port},`),
    );
  }
  return { root, port, appPort, siblingPort };
}
const FRAMEWORK_PACKAGES = [
  "common",
  "kernel",
  "runtime",
  "diagnostics-plugin",
];
/**
 * A Node project built from catalog text, as `preparedProject` builds a Deno
 * one. The prepared framework sources are copied under the fixture, because
 * Node resolves their bare imports (`hono`) from the importing file's
 * directory; `tsconfig.json` paths, which tsx honours, point at them.
 */
export async function preparedNodeProject(
  workspace = false,
  options: { entry?: (text: string) => string; envFile?: string } = {},
): Promise<{
  root: string;
  port: number;
  appPort: number;
  siblingPort: number;
}> {
  await mkdir(".tmp", { recursive: true });
  const root = await mkdtemp(resolve(".tmp/node-application-"));
  const port = await freePort(),
    appPort = await freePort(),
    siblingPort = await freePort();
  const node = recipes.node;
  const devScript = node.devScript.replace(
    "=.env",
    `=${options.envFile ?? ".env"}`,
  );
  // The pinned CLI's sibling `start:dev` for a main.ts member (tsx watch).
  const watchScript = node.siblingScripts.find((s) => s.includes(" watch "))!;
  await cp(
    resolve(".tmp/node-fixture-deps/node_modules"),
    join(root, "node_modules"),
    {
      recursive: true,
      verbatimSymlinks: true,
    },
  );
  for (const name of FRAMEWORK_PACKAGES)
    await cp(
      resolve(".tmp/framework/packages", name, "src"),
      join(root, "vendor", name, "src"),
      { recursive: true },
    );
  const tsconfig = (prefix: string) =>
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        paths: Object.fromEntries(
          FRAMEWORK_PACKAGES.map((name) => [
            `@setu-ts/${name}`,
            [`${prefix}vendor/${name}/src/index.ts`],
          ]),
        ),
      },
    });
  const config = (
    applicationPort: number,
  ) => `import { createApplication } from '@setu-ts/kernel';
import { RuntimePlugin } from '@setu-ts/runtime';
export async function createApp(_env, options = {}) {
 const app = createApplication({plugins:[RuntimePlugin(), ...(options.plugins ?? [])], ...(options.diagnostics ? {diagnostics:options.diagnostics} : {})});
 app.router.get('/ready', c => c.response.json({ready:true, credentialPresent: Boolean(process.env.SETU_DEVTOOL_SESSION_KEY)}));
 app.router.get('/items', c => c.response.json({items:[1]}));
 return app;
}
// Fixture application port: ${applicationPort}
`;
  const main = (number: number) =>
    `import { createApp } from './setu.config.ts';const app=await createApp();await app.start({port:${number}});process.on('SIGTERM',()=>{void app.stop().then(()=>process.exit());});`;
  const entry = (text: string) =>
    (options.entry ?? ((value: string) => value))(
      text.replace("port: 49191,", `port: ${port},`),
    );
  if (workspace) {
    await mkdir(join(root, "scripts"), { recursive: true });
    await writeFile(join(root, "scripts/dev.mjs"), node.runner[0]!);
    await writeFile(
      join(root, "setu.workspace.json"),
      JSON.stringify({
        version: 1,
        basePort: appPort,
        runtime: "node",
        transport: "http",
        members: [
          { name: "api", port: appPort, devtoolPort: port },
          { name: "worker", port: siblingPort, dependsOn: ["api"] },
        ],
      }),
    );
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: "fixture",
        private: true,
        workspaces: ["apps/*"],
        scripts: { dev: node.rootScript },
      }),
    );
    for (const [name, number] of [
      ["api", appPort],
      ["worker", siblingPort],
    ] as const) {
      const dir = join(root, "apps", name);
      await mkdir(join(dir, "src/discovery"), { recursive: true });
      await writeFile(
        join(dir, "src/discovery/services.ts"),
        `export const SERVICE_PORT = ${number};\n`,
      );
      await writeFile(
        join(dir, "package.json"),
        JSON.stringify({
          name,
          type: "module",
          scripts: {
            "start:dev": watchScript,
            ...(name === "api" ? { dev: devScript } : {}),
          },
        }),
      );
      // Every generated Node script preloads it.
      await writeFile(join(dir, "instrumentation.mjs"), "export {};\n");
      await writeFile(join(dir, "tsconfig.json"), tsconfig("../../"));
      await writeFile(join(dir, "setu.config.ts"), config(number));
      await writeFile(join(dir, "main.ts"), main(number));
      if (name === "api")
        await writeFile(join(dir, "main.dev.ts"), entry(node.member[0]!));
    }
  } else {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: "fixture",
        type: "module",
        scripts: { dev: devScript, "start:dev": watchScript },
        dependencies: { "@setu-ts/kernel": "0.0.0-fixture" },
      }),
    );
    await writeFile(join(root, "instrumentation.mjs"), "export {};\n");
    await writeFile(join(root, "tsconfig.json"), tsconfig("./"));
    await writeFile(join(root, "setu.config.ts"), config(appPort));
    await writeFile(join(root, "main.dev.ts"), entry(node.standalone[0]!));
  }
  return { root, port, appPort, siblingPort };
}
