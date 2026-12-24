import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { mkdirSync, writeFileSync as require_write } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  FIXTURE_NAMES,
  OUT,
  approveLabels,
  atPlaceholder,
  buildClient,
  checkDenoLock,
  checkHelp,
  collectGenerated,
  expectedTemplates,
  denoVariants,
  exec,
  freezeFixture,
  installCli,
  launchChecker,
  manifests,
  pinFixture,
  preparationEnvironment,
  proveLaunches,
  refusalRecord,
  scaffoldFixtures,
  scaffoldTemplates,
  verifiedCommon,
} from "../../scripts/release/prepare-published-framework.mjs";
import { release } from "./release-set.mjs";
import { symlink } from "node:fs/promises";

const require_mkdir = (path) => mkdirSync(path, { recursive: true });

async function scratch(run) {
  const root = await mkdtemp(join(tmpdir(), "prepare-published-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function put(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(
      join(root, path),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
}
const entry = (name) => {
  const p = release.packages.find((x) => x.name === name);
  return { version: p.version, resolved: p.resolved, integrity: p.integrity };
};
const lockOf = (...names) => ({
  packages: Object.fromEntries(
    names.map((name) => [`node_modules/${name}`, entry(name)]),
  ),
});

test("exec returns output and throws on failure, exit or signal", () => {
  assert.equal(
    exec("x", [], {}, () => ({ status: 0, stdout: "out" })),
    "out",
  );
  assert.equal(
    exec("x", [], {}, () => ({ status: 0 })),
    "",
  );
  assert.throws(
    () => exec("x", ["a"], {}, () => ({ status: 3, stderr: "bad" })),
    /x a exited with 3: bad/,
  );
  assert.throws(
    () => exec("x", [], {}, () => ({ status: null, signal: "SIGTERM" })),
    /exited with SIGTERM/,
  );
  assert.throws(
    () => exec("x", [], {}, () => ({ error: new Error("ENOENT") })),
    /x failed to run: ENOENT/,
  );
  assert.equal(
    exec(process.execPath, ["-e", "process.stdout.write('real')"]),
    "real",
  );
});

test("the preparation environment is fixed and carries the launch's npm settings", () => {
  assert.deepEqual(
    preparationEnvironment(
      { npm_config_ignore_scripts: "true" },
      { PATH: "/b", HOME: "/h", TOKEN: "x" },
    ),
    {
      PATH: "/b",
      HOME: "/h",
      TZ: "UTC",
      LC_ALL: "C",
      NO_COLOR: "1",
      DENO_NO_UPDATE_CHECK: "1",
      npm_config_ignore_scripts: "true",
    },
  );
  assert.equal(preparationEnvironment({}, {}).PATH, "");
  assert.equal(preparationEnvironment({}).TZ, "UTC");
});

test("the CLI version check reads what npm ci installed", () =>
  scratch(async (root) => {
    await put(root, {
      "scripts/release/cli/package.json": { private: true },
      "scripts/release/cli/package-lock.json": lockOf(
        "@setu-ts/cli",
        "@setu-ts/common",
        "@setu-ts/runtime",
      ),
    });
    const installed = (versions) => () => {
      // npm ci runs after the directory is recreated; write synchronously.
      for (const [name, version] of Object.entries(versions)) {
        const at = join(root, OUT, "cli/node_modules", name);
        require_mkdir(at);
        require_write(join(at, "package.json"), JSON.stringify({ version }));
      }
      return "";
    };
    const calls = [];
    const good = installed({
      "@setu-ts/cli": "0.12.0",
      "@setu-ts/common": "0.12.0",
      "@setu-ts/runtime": "0.12.0",
    });
    const result = await installCli(
      root,
      release,
      { E: "1" },
      (command, args, options) => {
        calls.push([command, args, options.env]);
        return good();
      },
    );
    assert.deepEqual(calls, [
      [
        "npm",
        ["ci", "--prefix", join(root, OUT, "cli"), "--ignore-scripts"],
        { E: "1" },
      ],
    ]);
    assert.match(result.bin, /node_modules\/@setu-ts\/cli\/dist\/bin\.js$/);
    assert.match(result.lockSha256, /^[0-9a-f]{64}$/);
    await assert.rejects(
      installCli(
        root,
        release,
        {},
        installed({
          "@setu-ts/cli": "0.12.0",
          "@setu-ts/common": "0.11.0",
          "@setu-ts/runtime": "0.12.0",
        }),
      ),
      /npm ci installed @setu-ts\/common@0\.11\.0/,
    );
    await put(root, {
      "scripts/release/cli/package-lock.json": lockOf("@setu-ts/cli"),
    });
    await assert.rejects(
      installCli(root, release, {}, good),
      /lock has no @setu-ts\/common/,
    );
  }));

test("the helper is bundled only from the release packages and Node built-ins", () =>
  scratch(async (root) => {
    const lock = lockOf("@setu-ts/common", "@setu-ts/diagnostics-plugin");
    const pkg = (name, main) => ({
      [`node_modules/${name}/package.json`]: {
        name,
        version: "0.12.0",
        type: "module",
        exports: { ".": "./dist/index.js" },
      },
      [`node_modules/${name}/dist/index.js`]: main,
      [`node_modules/${name}/LICENSE`]: `${name} MIT`,
    });
    await put(root, {
      "package-lock.json": lock,
      ...pkg("@setu-ts/common", "export const v = 1;"),
      ...pkg(
        "@setu-ts/diagnostics-plugin",
        'import { v } from "@setu-ts/common"; import { createHash } from "node:crypto"; export const createDiagnosticsClient = () => [v, createHash];',
      ),
    });
    const result = await buildClient(root, release);
    assert.match(result.sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(
      result.licenses.map(({ name, version, license }) => [
        name,
        version,
        license,
      ]),
      [
        ["@setu-ts/common", "0.12.0", "@setu-ts/common MIT"],
        [
          "@setu-ts/diagnostics-plugin",
          "0.12.0",
          "@setu-ts/diagnostics-plugin MIT",
        ],
      ],
    );
    assert.match(
      await readFile(join(root, OUT, "client.cjs"), "utf8"),
      /createDiagnosticsClient/,
    );
    await put(root, {
      "node_modules/other/package.json": { name: "other", main: "index.js" },
      "node_modules/other/index.js": "export const o = 1;",
      "node_modules/@setu-ts/diagnostics-plugin/dist/index.js":
        'import { o } from "other"; export const createDiagnosticsClient = () => o;',
    });
    await assert.rejects(
      buildClient(root, release),
      /bundles code outside the release: node_modules\/other\/index\.js/,
    );
    await put(root, {
      "node_modules/@setu-ts/diagnostics-plugin/dist/index.js":
        'import "node:sqlite-nope"; export const createDiagnosticsClient = () => 1;',
    });
    await assert.rejects(buildClient(root, release));
    await put(root, { "package-lock.json": lockOf("@setu-ts/common") });
    await assert.rejects(
      buildClient(root, release),
      /lock has no @setu-ts\/diagnostics-plugin/,
    );
  }));

test("the help must list exactly the known templates", () => {
  const help =
    "Templates:\n  (none)  a\n  rest  b\n  microservice  c\n  class-based  d\n  full-stack  e\n";
  checkHelp("/cli", {}, () => help);
  assert.throws(
    () => checkHelp("/cli", {}, () => help + "  graphql  f\n"),
    /lists templates none, rest, microservice, class-based, full-stack, graphql/,
  );
});

test("the four fixtures are generated by the public bin with the plan's flags", () => {
  const calls = [];
  scaffoldFixtures(
    "/cli.js",
    "/fixtures",
    { E: "1" },
    (command, args, options) => {
      calls.push(args.slice(1).join(" "));
      assert.equal(options.cwd, "/fixtures");
      assert.deepEqual(options.env, { E: "1" });
      return "";
    },
  );
  assert.deepEqual(calls.slice(0, 4), [
    "new d04-deno --runtime deno --devtool --devtool-port 49191 --yes --dir .",
    "new d04-deno-ws --workspace --runtime deno --port 23100 --yes --dir .",
    "generate app api --devtool --devtool-port 49191 --port 23101 --dir d04-deno-ws",
    "generate app worker --port 23102 --depends-on api --dir d04-deno-ws",
  ]);
  assert.equal(calls.length, 8);
  assert.match(calls[4], /^new d04-node --runtime node/);
});

test("templates are scaffolded both ways; only the starter may refuse, and it must", () => {
  const seen = [];
  const spawn = (refuse) => (command, args) => {
    const line = args.slice(1).join(" ");
    seen.push(line);
    if (refuse(line)) {
      if (line.startsWith("new"))
        return {
          status: 2,
          stderr:
            "x. The devtool therefore cannot be enabled on this template\nmore",
        };
      return {
        status: 1,
        stderr: "This project's createApp is async, which is the shape",
      };
    }
    return { status: 0, stderr: "" };
  };
  const starter = (line) =>
    line.includes("full-stack") &&
    (line.includes("--devtool ") || line.startsWith("devtool enable"));
  const refused = scaffoldTemplates("/cli.js", "/t", {}, spawn(starter));
  assert.deepEqual(
    refused.map(({ command, target }) => `${command} ${target}`),
    [
      "new deno-full-stack-default",
      "devtool enable deno-full-stack-default-enabled",
      "devtool enable m-full-stack-default",
      "new node-full-stack-default",
      "devtool enable node-full-stack-default-enabled",
      "devtool enable m-full-stack-default",
    ],
  );
  assert.equal(
    refused[0].text,
    "x. The devtool therefore cannot be enabled on this template",
  );
  assert.ok(
    seen.includes(
      "new deno-rest-functional --runtime deno --template rest --style functional --devtool --devtool-port 29191 --yes --dir .",
    ),
  );
  // Linux hands out ports from 32768: a chosen one there may be held.
  for (const line of seen)
    for (const [, port] of line.matchAll(/port (\d+)/g))
      assert.ok(Number(port) < 32768, line);
  assert.ok(
    seen.includes(
      "devtool enable m-rest-functional --devtool-port 29193 --dir deno-ws",
    ),
  );
  assert.ok(
    seen.includes(
      "generate app m-rest-class-based --template rest --style class-based --dir node-ws",
    ),
  );
  // A refusal anywhere else, or a failure, stops preparation.
  assert.throws(
    () =>
      scaffoldTemplates(
        "/cli.js",
        "/t",
        {},
        spawn((line) => line.startsWith("new deno-rest-default ")),
      ),
    /setu new deno-rest-default .* exited with 2/,
  );
  assert.throws(
    () =>
      scaffoldTemplates("/cli.js", "/t", {}, () => ({
        status: 1,
        stderr: "boom",
      })),
    /exited with 1: boom/,
  );
  // The starter's refusal text must match, or it is a failure.
  assert.throws(
    () =>
      scaffoldTemplates("/cli.js", "/t", {}, (command, args) =>
        starter(args.slice(1).join(" "))
          ? { status: 2, stderr: "other" }
          : { status: 0 },
      ),
    /full-stack.*exited with 2/,
  );
  // Success where the starter must refuse stops preparation too.
  assert.throws(
    () =>
      scaffoldTemplates("/cli.js", "/t", {}, () => ({ status: 0, stderr: "" })),
    /setu new deno-full-stack-default .*exited with 0 instead of the starter's refusal/,
  );
});

test("an unexpected refusal target is reported even when its text matches", () => {
  // A non-starter that answers with the starter's refusal is still refused.
  assert.throws(
    () =>
      scaffoldTemplates("/cli.js", "/t", {}, (command, args) => {
        const line = args.slice(1).join(" ");
        // The starter refuses as it must; m-none-default answers the same.
        if (line.includes("full-stack") && line.startsWith("new"))
          return line.includes("--devtool ")
            ? {
                status: 2,
                stderr:
                  "The devtool therefore cannot be enabled on this template",
              }
            : { status: 0 };
        return line.startsWith("devtool enable m-none-default") ||
          line.includes("full-stack")
          ? { status: 1, stderr: "This project's createApp is async" }
          : { status: 0 };
      }),
    /m-none-default.*exited with 1/,
  );
});

const ENTRY = (port) => `x\n  port: ${port}, // IPv4 loopback only\n`;

/** Generated trees as the real CLI lays them out, small. */
async function generatedTrees(root) {
  const fixtures = join(root, "f");
  const templates = join(fixtures, "templates");
  const deno = (task, entryText = ENTRY(49191)) => ({
    "main.dev.ts": entryText,
    "deno.json": { tasks: { dev: task, start: `prod ${task}` } },
  });
  const node = (entryText = ENTRY(49191)) => ({
    "main.dev.ts": entryText,
    "package.json": {
      scripts: { dev: "tsx main.dev.ts", "start:dev": "tsx watch main.ts" },
    },
  });
  const tree = {};
  const add = (prefix, files) => {
    for (const [path, content] of Object.entries(files))
      tree[`${prefix}/${path}`] = content;
  };
  add("templates/deno-none-default", deno("deno run a"));
  add("templates/deno-rest-default", deno("deno run b"));
  add("templates/node-none-default", node());
  add(
    "templates/node-none-default-enabled",
    node(ENTRY(49191).replace("x", "y")),
  );
  add("templates/deno-ws", {
    "scripts/dev.ts": "runner",
    "deno.json": { tasks: { dev: "root" } },
  });
  add(
    "templates/deno-ws/apps/m-none-default",
    deno("deno run a", ENTRY(49194)),
  );
  add("templates/deno-ws/apps/m-full-stack-default", {
    "deno.json": { tasks: { "start:dev": "s", start: "prod s" } },
  });
  add("templates/node-ws", {
    "scripts/dev.mjs": "n-runner",
    "package.json": { scripts: { dev: "n-root" } },
  });
  add("templates/node-ws/apps/m-none-default", node(ENTRY(49195)));
  add("templates/node-ws/apps/m-full-stack-default", {
    "package.json": { scripts: { "start:dev": "react-router dev" } },
  });
  add("d04-deno", deno("deno run a"));
  add("d04-deno-ws", {
    "scripts/dev.ts": "runner",
    "deno.json": { tasks: { dev: "root" } },
  });
  add("d04-deno-ws/apps/api", deno("deno run a"));
  add("d04-deno-ws/apps/worker", {
    "deno.json": { tasks: { start: "prod deno run a" } },
  });
  add("d04-node", node());
  add("d04-node-ws", {
    "scripts/dev.mjs": "n-runner",
    "package.json": { scripts: { dev: "n-root" } },
  });
  add("d04-node-ws/apps/api", node());
  add("d04-node-ws/apps/worker", {
    "package.json": { scripts: { "start:dev": "tsx watch main.ts" } },
  });
  await put(fixtures, tree);
  return { fixtures, templates };
}

const REFUSED_MEMBERS = [{ target: "m-full-stack-default" }];
/** The projects generatedTrees holds, as scaffoldTemplates would list them. */
const EXPECTED = [
  "deno-none-default",
  "deno-rest-default",
  "node-none-default",
  "node-none-default-enabled",
  "deno-ws/apps/m-none-default",
  "deno-ws/apps/m-full-stack-default",
  "node-ws/apps/m-none-default",
  "node-ws/apps/m-full-stack-default",
];

test("generated sources are collected per runtime, members at the placeholder", () =>
  scratch(async (root) => {
    const { fixtures, templates } = await generatedTrees(root);
    const { generated, sources } = await collectGenerated(
      fixtures,
      templates,
      REFUSED_MEMBERS,
      EXPECTED,
    );
    assert.deepEqual(
      [...new Set(generated.deno.tasks)],
      ["deno run a", "deno run b"],
    );
    // Every member's start, instrumented or not; never a standalone's.
    assert.deepEqual([...new Set(generated.deno.siblingTasks)].sort(), [
      "prod deno run a",
      "prod s",
    ]);
    assert.deepEqual([...new Set(generated.deno.member)], [ENTRY(49191)]);
    assert.deepEqual([...new Set(generated.node.member)], [ENTRY(49191)]);
    assert.deepEqual(
      [...new Set(generated.node.standalone)],
      [ENTRY(49191), ENTRY(49191).replace("x", "y")],
    );
    assert.deepEqual(
      [...new Set(generated.node.siblingScripts)],
      ["react-router dev", "tsx watch main.ts"],
    );
    assert.deepEqual([...new Set(generated.deno.rootTask)], ["root"]);
    assert.deepEqual([...new Set(generated.node.rootScript)], ["n-root"]);
    assert.ok(sources.every((path) => path.startsWith(fixtures)));
    assert.equal(atPlaceholder(ENTRY(50000)), ENTRY(49191));
    await rm(join(fixtures, "d04-node-ws/apps/worker"), { recursive: true });
    await rm(join(templates, "node-ws/apps/m-full-stack-default"), {
      recursive: true,
    });
    await assert.rejects(
      collectGenerated(fixtures, templates, REFUSED_MEMBERS, EXPECTED),
      /rendered no siblingScripts/,
    );
    // A template that rendered no entry, and was not refused, is an error.
    await rm(join(templates, "deno-rest-default/main.dev.ts"));
    await assert.rejects(
      collectGenerated(fixtures, templates, REFUSED_MEMBERS, EXPECTED),
      /deno-rest-default rendered no development entry/,
    );
    await put(templates, { "deno-rest-default/main.dev.ts": ENTRY(49191) });
    await assert.rejects(
      collectGenerated(fixtures, templates, [], EXPECTED),
      /m-full-stack-default rendered no development entry/,
    );
    await put(fixtures, { "d04-node/package.json": { scripts: {} } });
    await assert.rejects(
      collectGenerated(fixtures, templates, REFUSED_MEMBERS, EXPECTED),
      /rendered no/,
    );
  }));

test("a project the CLI never wrote is missing, unless it was refused", () =>
  scratch(async (root) => {
    const { fixtures, templates } = await generatedTrees(root);
    // The d04-node fixture renders the same entry, so the catalog alone
    // would not notice.
    await rm(join(templates, "node-none-default"), { recursive: true });
    await assert.rejects(
      collectGenerated(fixtures, templates, REFUSED_MEMBERS, EXPECTED),
      /node-none-default was not generated/,
    );
    await collectGenerated(
      fixtures,
      templates,
      [...REFUSED_MEMBERS, { target: "node-none-default" }],
      EXPECTED,
    );
    // The default list is every project scaffoldTemplates generates.
    const all = expectedTemplates();
    assert.equal(all.length, 54);
    for (const path of [
      "deno-full-stack-default",
      "node-rest-class-based-enabled",
      "node-ws/apps/m-microservice-functional",
    ])
      assert.ok(all.includes(path), path);
  }));

test("the installed helper must equal the copy installed from the verified lock", () =>
  scratch(async (root) => {
    const files = {
      "node_modules/@setu-ts/common/package.json": "{}",
      "node_modules/@setu-ts/common/dist/index.js": "export {}",
    };
    await put(root, files);
    await put(
      join(root, OUT, "cli"),
      Object.fromEntries(Object.entries(files)),
    );
    assert.match(await verifiedCommon(root), /^[0-9a-f]{64}$/);
    await put(root, {
      "node_modules/@setu-ts/common/dist/index.js": "export const x = 1",
    });
    await assert.rejects(
      verifiedCommon(root),
      /differs from the verified release package/,
    );
    await symlink(
      "/etc/hostname",
      join(root, "node_modules/@setu-ts/common/dist/link.js"),
    );
    await assert.rejects(verifiedCommon(root), /is not a regular file/);
  }));

test("Deno variants are the rendering and its deno fmt form", () => {
  const calls = [];
  const variants = denoVariants((command, args, options) => {
    calls.push({ command, args, input: options.input });
    return options.input.includes("a") ? "formatted\r\n" : options.input;
  });
  assert.deepEqual(variants("a"), ["a", "formatted\n"]);
  assert.deepEqual(variants("b"), ["b"]);
  assert.equal(calls[0].command, "deno");
  assert.deepEqual(calls[0].args, [
    "fmt",
    "--no-config",
    "--single-quote",
    "--line-width",
    "100",
    "--ext",
    "ts",
    "-",
  ]);
});

test("fixture manifests are pinned to the exact release, skipping node_modules", () =>
  scratch(async (root) => {
    await put(root, {
      "deno.json": {
        imports: { "@setu-ts/kernel": "npm:@setu-ts/kernel@^0.12.0" },
      },
      "apps/api/package.json": {
        dependencies: { "@setu-ts/kernel": "^0.12.0" },
      },
      "node_modules/x/package.json": {
        dependencies: { "@setu-ts/kernel": "file:.." },
      },
      "README.md": "x",
    });
    assert.deepEqual(await manifests(root), [
      join(root, "apps/api/package.json"),
      join(root, "deno.json"),
    ]);
    await pinFixture(root, "0.12.0");
    assert.equal(
      JSON.parse(await readFile(join(root, "deno.json"), "utf8")).imports[
        "@setu-ts/kernel"
      ],
      "npm:@setu-ts/kernel@0.12.0",
    );
    assert.equal(
      JSON.parse(await readFile(join(root, "apps/api/package.json"), "utf8"))
        .dependencies["@setu-ts/kernel"],
      "0.12.0",
    );
    await put(root, {
      "apps/api/package.json": {
        dependencies: { "@setu-ts/kernel": "^0.11.0" },
      },
    });
    await assert.rejects(pinFixture(root, "0.12.0"), /\^0\.11\.0/);
  }));

test("a deno.lock must record the release's framework packages and integrity", () => {
  const good = {
    npm: {
      "@setu-ts/common@0.12.0": {
        integrity: entry("@setu-ts/common").integrity,
      },
      "hono@4.13.18": {},
    },
  };
  checkDenoLock(good, release);
  checkDenoLock(
    {
      npm: {
        "@setu-ts/kernel@0.12.0_hono@4.13.18": {
          integrity: entry("@setu-ts/kernel").integrity,
        },
      },
    },
    release,
  );
  assert.throws(
    () =>
      checkDenoLock(
        { npm: { "@setu-ts/common@0.12.0": { integrity: "sha512-x" } } },
        release,
      ),
    /not the release's/,
  );
  assert.throws(
    () =>
      checkDenoLock(
        {
          npm: {
            "@setu-ts/common@0.11.0": {
              integrity: entry("@setu-ts/common").integrity,
            },
          },
        },
        release,
      ),
    /not the release's/,
  );
  assert.throws(
    () => checkDenoLock({ npm: { "@setu-ts/private@0.12.0": {} } }, release),
    /not the release's/,
  );
  assert.throws(
    () => checkDenoLock({ npm: {} }, release),
    /records no framework package/,
  );
  assert.throws(
    () => checkDenoLock(undefined, release),
    /records no framework package/,
  );
});

test("installing a fixture freezes its own lock and records its hash", () =>
  scratch(async (root) => {
    const deno = join(root, "deno");
    await put(deno, { "deno.json": { nodeModulesDir: "auto", tasks: {} } });
    const calls = [];
    const denoLock = {
      npm: {
        "@setu-ts/common@0.12.0": {
          integrity: entry("@setu-ts/common").integrity,
        },
      },
    };
    const frozen = await freezeFixture(
      deno,
      "deno",
      release,
      { E: "1" },
      (command, args, options) => {
        calls.push([command, args, options.cwd]);
        require_write(join(deno, "deno.lock"), JSON.stringify(denoLock));
        return "";
      },
    );
    assert.deepEqual(calls, [["deno", ["install"], deno]]);
    assert.equal(frozen.lock, "deno.lock");
    assert.match(frozen.lockSha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(
      JSON.parse(await readFile(join(deno, "deno.json"), "utf8")).lock,
      { frozen: true },
    );

    const node = join(root, "node");
    const nodeLock = (tsx) => ({
      packages: {
        ...lockOf("@setu-ts/common", "@setu-ts/kernel", "@setu-ts/runtime")
          .packages,
        "node_modules/tsx": { version: tsx },
      },
    });
    const installs = [];
    const install =
      (tsx, bin = true) =>
      (command, args) => {
        installs.push([command, ...args]);
        require_mkdir(join(node, "node_modules/.bin"));
        require_write(
          join(node, "package-lock.json"),
          JSON.stringify(nodeLock(tsx)),
        );
        if (bin) require_write(join(node, "node_modules/.bin/tsx"), "");
        return "";
      };
    await mkdir(node, { recursive: true });
    const result = await freezeFixture(
      node,
      "node",
      release,
      {},
      install("4.23.15"),
    );
    assert.equal(result.lock, "package-lock.json");
    // Resolved as of the release set's publication, never the registry's now.
    assert.deepEqual(installs[0], [
      "npm",
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--before=2026-11-07T16:14:50.087Z",
    ]);
    await rm(join(node, "node_modules"), { recursive: true });
    await assert.rejects(
      freezeFixture(node, "node", release, {}, install("4.23.15", false)),
      /did not hoist tsx/,
    );
    await assert.rejects(
      freezeFixture(node, "node", release, {}, install("4.20.0")),
      /tsx 4\.20\.0, not 4\.23\.15/,
    );
  }));

test("the launch checker bundles the product's preflight against the release catalog", () =>
  scratch(async (root) => {
    await put(root, {
      "src/discovery/discover.ts":
        "export const discover = (): string => 'discover';",
      "src/launch/preflight.ts":
        "import catalog from '../../.tmp/artifacts/recipes.json';\nexport const prepareLaunch = () => catalog;",
      [`${OUT}/recipes.json`]: { from: "release" },
      ".tmp/artifacts/recipes.json": { from: "local" },
    });
    const api = await launchChecker(root);
    assert.equal(api.discover(), "discover");
    assert.deepEqual(api.prepareLaunch(), { from: "release" });
  }));

/** A fake product: discovery from files, preflight refusing nested workspaces. */
function fakeProduct() {
  const exists = (path) =>
    stat(path).then(
      () => true,
      () => false,
    );
  return {
    async discover([root]) {
      if (await exists(join(root, "bun.lock")))
        return { projects: [], issues: ["A Bun project was found."] };
      if (await exists(join(root, "setu.workspace.json"))) {
        const manifest = JSON.parse(
          await readFile(join(root, "setu.workspace.json"), "utf8"),
        );
        return {
          issues: [],
          projects: manifest.members.map((m) => ({
            root,
            member: m.name,
            diagnosticsPort: m.devtoolPort ?? null,
          })),
        };
      }
      return {
        issues: [],
        projects: [{ root, member: null, diagnosticsPort: null }],
      };
    },
    async prepareLaunch(project, port) {
      if (await exists(join(dirname(project.root), "package.json")))
        throw new Error("PREPARATION_FAILED");
      if (project.member !== null) {
        const text = await readFile(
          join(project.root, "apps", project.member, "main.dev.ts"),
          "utf8",
        );
        if (!text.includes(`port: ${port},`))
          throw new Error("PREPARATION_FAILED");
      }
      return { port };
    },
  };
}

async function launchFixtures(root) {
  const fixtures = join(root, "fixtures");
  const ws = {
    "setu.workspace.json": {
      members: [{ name: "api", devtoolPort: 49191 }, { name: "worker" }],
    },
    "apps/api/main.dev.ts": ENTRY(49191),
  };
  for (const name of FIXTURE_NAMES)
    await put(
      join(fixtures, name),
      name.endsWith("-ws") ? ws : { "main.dev.ts": ENTRY(49191) },
    );
  return fixtures;
}

test("the preflight accepts every fixture and the moved member, and the refusals are proved", () =>
  scratch(async (root) => {
    const fixtures = await launchFixtures(root);
    const proof = await proveLaunches(fixtures, fakeProduct());
    assert.deepEqual(
      proof.accepted.map(
        ({ root: at, member, port }) => `${at}:${member}:${port}`,
      ),
      [
        "d04-deno:null:49191",
        "d04-deno-ws:api:49191",
        "d04-node:null:49191",
        "d04-node-ws:api:49191",
        "copies/d04-deno-ws-49192:api:49192",
        "copies/d04-node-ws-49192:api:49192",
        "copies/outer/inner:api:49191",
        "copies/d04-node-bun:null:49191",
      ],
    );
    assert.deepEqual(proof.refusals, {
      "nested-npm-workspace": {
        stage: "launch-preparation",
        error: "PREPARATION_FAILED",
      },
      "bun-lock": { stage: "discovery", issues: ["A Bun project was found."] },
    });
  }));

test("a fixture the preflight refuses, or a refusal that does not happen, stops preparation", () =>
  scratch(async (root) => {
    const fixtures = await launchFixtures(root);
    const product = fakeProduct();
    await assert.rejects(
      proveLaunches(fixtures, {
        ...product,
        discover: async () => ({ projects: [], issues: ["x"] }),
      }),
      /Discovery refused/,
    );
    await assert.rejects(
      proveLaunches(fixtures, {
        ...product,
        prepareLaunch: async () => {
          throw new Error("PREPARATION_FAILED");
        },
      }),
      /PREPARATION_FAILED/,
    );
    // A product that never refuses fails the nested-workspace proof.
    await assert.rejects(
      proveLaunches(fixtures, {
        ...product,
        prepareLaunch: async (_, port) => ({ port }),
      }),
      /The preflight accepted .*inner/,
    );
    // A member on another port than its manifest says is refused before launch.
    await put(join(fixtures, "d04-deno-ws"), {
      "setu.workspace.json": { members: [{ name: "api", devtoolPort: 49300 }] },
    });
    await assert.rejects(
      proveLaunches(fixtures, product),
      /member api is not on port 49191/,
    );
  }));

test("a refusal that discovery finds nothing for stops preparation", () =>
  scratch(async (root) => {
    const fixtures = await launchFixtures(root);
    const product = fakeProduct();
    let calls = 0;
    const discover = async (roots) => {
      const result = await product.discover(roots);
      // After the controls pass, the refused copies report no project.
      return roots[0].endsWith("inner") && ++calls > 1
        ? { projects: [], issues: [] }
        : result;
    };
    await assert.rejects(
      proveLaunches(fixtures, { ...product, discover }),
      /Discovery found nothing/,
    );
  }));

test("refusal evidence validates and precedes the candidate", () => {
  const context = {
    releaseSha256: "a".repeat(64),
    commit: "c".repeat(40),
    fixtureSha256: "f".repeat(64),
    startedAt: "2026-11-15T10:00:00Z",
    endedAt: "2026-11-15T10:05:00Z",
  };
  const record = refusalRecord(
    "bun-lock",
    { stage: "discovery", issues: ["x"] },
    context,
  );
  assert.equal(record.candidateSha256, null);
  assert.equal(record.context, "refusal");
  assert.deepEqual(record.detail, {
    name: "bun-lock",
    stage: "discovery",
    issues: ["x"],
  });
  assert.throws(
    () => refusalRecord("x", {}, { ...context, commit: "short" }),
    /x evidence: sourceCommit is invalid/,
  );
});

// The real fixtures, when a published preparation has run on this machine.
test("prepared fixtures, if present, hold only exact framework specifiers", async (t) => {
  const fixtures = resolve(".tmp/release-fixtures");
  if (!(await stat(join(fixtures, "d04-node")).catch(() => null)))
    return t.skip("no published preparation");
  for (const name of FIXTURE_NAMES)
    for (const path of await manifests(join(fixtures, name))) {
      const text = await readFile(path, "utf8");
      assert.doesNotMatch(
        text,
        /"(?:npm:)?@setu-ts\/[a-z-]+@\^|"@setu-ts\/[a-z-]+": "\^/,
        path,
      );
    }
});

test("the label patch approves the hostile routes in the generated config only", async () => {
  const { transform } = await import("esbuild");
  const generated = [
    "import { createApplication } from '@setu-ts/kernel';",
    "import { registerGeneratedRoutes } from './src/controllers/index.ts';",
    "export function createApp(_env?: unknown, devtool?: { diagnostics?: { labels?: object } }) {",
    "  const app = createApplication({",
    "    ...(devtool?.diagnostics !== undefined ? { diagnostics: devtool.diagnostics } : {}),",
    "  });",
    "  registerGeneratedRoutes(app.router, app.services);",
    "  return app;",
    "}",
    "",
  ].join("\n");
  const patched = approveLabels(generated);
  assert.match(
    patched,
    /import \{ registerGeneratedRoutes, D04_HOSTILE_ROUTES \} from '\.\/src\/controllers\/index\.ts';/,
  );
  assert.match(patched, /routes: \[\.\.\.D04_HOSTILE_ROUTES\]/);
  // Approval keeps any labels the devtool supplied, and only when it runs.
  assert.match(patched, /labels: \{ \.\.\.devtool\.diagnostics\.labels,/);
  assert.match(patched, /devtool\?\.diagnostics !== undefined\n/);
  assert.equal(
    patched.split("\n").slice(-5).join("\n"),
    generated.split("\n").slice(-5).join("\n"),
  );
  await transform(patched, { loader: "ts" });
  // A changed CLI rendering is refused, never patched approximately.
  assert.throws(
    () => approveLabels(generated.replace("registerGeneratedRoutes }", "x }")),
    /does not hold exactly one "import \{ registerGeneratedRoutes \} from/,
  );
  assert.throws(
    () =>
      approveLabels(
        generated.replace(
          "    ...(devtool",
          "    ...(devtool?.diagnostics !== undefined ? { diagnostics: devtool.diagnostics } : {}),\n    ...(devtool",
        ),
      ),
    /does not hold exactly one/,
  );
});
