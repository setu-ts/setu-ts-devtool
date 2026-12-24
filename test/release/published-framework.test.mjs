import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PACKAGES,
  TEMPLATES,
  canonicalJson,
  catalogDifferences,
  checkLock,
  checkRelease,
  checkTools,
  deriveCatalog,
  freezeDenoConfig,
  helpTemplates,
  inexactSpecifiers,
  reallocateMember,
  releaseDigest,
  rewriteSpecifiers,
  scaffoldMatrix,
} from "../../scripts/release/published-framework.mjs";

import { pin, release } from "./release-set.mjs";

const lockEntry = (name) => {
  const entry = release.packages.find((p) => p.name === name);
  return {
    version: entry.version,
    resolved: entry.resolved,
    integrity: entry.integrity,
  };
};

test("the release set is the seven packages at one exact registry version", () => {
  assert.equal(checkRelease(release, pin), "0.12.0");
  const broken = (change) => () =>
    checkRelease(change(structuredClone(release)), pin);
  assert.throws(
    broken((r) => ({ ...r, commit: "d".repeat(40) })),
    /commit is not the pin/,
  );
  assert.throws(
    broken((r) => ({ ...r, deno: "2.9.7" })),
    /Deno is not the pin's/,
  );
  assert.throws(
    broken((r) => ({ ...r, tsx: "^4" })),
    /tsx is not an exact version/,
  );
  for (const resolvedBefore of [
    undefined,
    "2026-11-07",
    "2026-11-07T16:14:50Z",
    "2026-13-40T99:99:99.000Z",
  ])
    assert.throws(
      broken((r) => ({ ...r, resolvedBefore })),
      /resolvedBefore is not an exact UTC time/,
      String(resolvedBefore),
    );
  assert.throws(
    broken((r) => ({ ...r, packages: r.packages.slice(1) })),
    /not the release set/,
  );
  assert.throws(
    broken((r) => {
      r.packages[2].version = "0.12.1";
      r.packages[2].resolved = r.packages[2].resolved.replace(
        "0.12.0",
        "0.12.1",
      );
      return r;
    }),
    /share one exact version/,
  );
  assert.throws(
    broken((r) => {
      r.packages[0].resolved = "file:../common";
      return r;
    }),
    /common does not resolve from the npm registry/,
  );
  assert.throws(
    broken((r) => {
      r.packages[1].integrity = "sha1-x";
      return r;
    }),
    /diagnostics-plugin has no sha512/,
  );
  assert.throws(() => checkRelease(undefined, pin), /commit is not the pin/);
});

test("the release digest is canonical JSON, independent of key order", () => {
  assert.equal(
    canonicalJson({ b: [1, { d: null, c: "x" }], a: true }),
    '{"a":true,"b":[1,{"c":"x","d":null}]}',
  );
  const reordered = Object.fromEntries(Object.entries(release).reverse());
  assert.equal(releaseDigest(reordered), releaseDigest(release));
  assert.notEqual(
    releaseDigest({ ...release, tsx: "4.23.16" }),
    releaseDigest(release),
  );
});

test("a lock may install only the release's framework packages", () => {
  const lock = {
    packages: {
      "": {},
      "node_modules/@setu-ts/common": lockEntry("@setu-ts/common"),
      "node_modules/@setu-ts/cli": lockEntry("@setu-ts/cli"),
      "node_modules/hono": { version: "4.13.18" },
    },
  };
  checkLock(lock, release, ["@setu-ts/common", "@setu-ts/cli"]);
  assert.throws(
    () => checkLock(lock, release, ["@setu-ts/kernel"]),
    /no @setu-ts\/kernel/,
  );
  const with_ = (path, entry) => ({
    packages: { ...lock.packages, [path]: entry },
  });
  assert.throws(
    () =>
      checkLock(
        with_("node_modules/@setu-ts/cli/node_modules/@setu-ts/common", {
          ...lockEntry("@setu-ts/common"),
          version: "0.11.0",
        }),
        release,
        [],
      ),
    /is not the release's @setu-ts\/common/,
  );
  assert.throws(
    () =>
      checkLock(
        with_("node_modules/@setu-ts/common", {
          ...lockEntry("@setu-ts/common"),
          integrity: "sha512-other",
        }),
        release,
        [],
      ),
    /not the release's/,
  );
  assert.throws(
    () =>
      checkLock(
        with_("node_modules/@setu-ts/common", {
          ...lockEntry("@setu-ts/common"),
          link: true,
        }),
        release,
        [],
      ),
    /not the release's/,
  );
  assert.throws(
    () =>
      checkLock(
        with_("node_modules/@setu-ts/private", { version: "1.0.0" }),
        release,
        [],
      ),
    /@setu-ts\/private/,
  );
  assert.throws(
    () => checkLock(undefined, release, ["@setu-ts/cli"]),
    /no @setu-ts\/cli/,
  );
});

test("tool versions are read from the tools", () => {
  const good = {
    node: "v24.22.1\n",
    npm: "11.19.1\n",
    deno: "deno 2.9.6 (stable)\n",
  };
  checkTools(good, release);
  assert.throws(
    () => checkTools({ ...good, node: "v24.22.0" }, release),
    /Node v24\.22\.0 is not 24\.22\.1/,
  );
  assert.throws(
    () => checkTools({ ...good, npm: "10.0.0" }, release),
    /npm 10\.0\.0/,
  );
  assert.throws(
    () => checkTools({ ...good, deno: "deno 2.9.60 (x)" }, release),
    /Deno is not 2\.9\.6/,
  );
});

test("templates come from the published help; styles only where they apply", () => {
  const help =
    "Usage: setu new\n\nTemplates:\n  (none)   Minimal\n  rest   REST\n  microservice  M\n  class-based  C\n  full-stack  F\n\nOptions:\n  --template\n";
  assert.deepEqual(helpTemplates(help), TEMPLATES);
  assert.deepEqual(helpTemplates("no templates here"), []);
  const matrix = scaffoldMatrix();
  assert.deepEqual(
    matrix.map(({ name }) => name),
    [
      "none-default",
      "rest-default",
      "rest-functional",
      "rest-class-based",
      "microservice-default",
      "microservice-functional",
      "microservice-class-based",
      "class-based-default",
      "full-stack-default",
    ],
  );
  assert.deepEqual(scaffoldMatrix(["none"]), [
    { template: "none", style: undefined, name: "none-default" },
  ]);
});

test("framework specifiers are rewritten to the exact release and nothing else is accepted", () => {
  const deno = {
    imports: {
      "@setu-ts/common": "npm:@setu-ts/common@^0.12.0",
      "@setu-ts/kernel": "npm:@setu-ts/kernel@0.12.0",
      "@std/expect": "jsr:@std/expect@^1.0.20",
    },
    tasks: { dev: "deno run main.dev.ts" },
  };
  const pinned = rewriteSpecifiers(deno, "deno", "0.12.0");
  assert.deepEqual(pinned.imports, {
    "@setu-ts/common": "npm:@setu-ts/common@0.12.0",
    "@setu-ts/kernel": "npm:@setu-ts/kernel@0.12.0",
    "@std/expect": "jsr:@std/expect@^1.0.20",
  });
  assert.equal(
    deno.imports["@setu-ts/common"],
    "npm:@setu-ts/common@^0.12.0",
    "the input is not changed",
  );
  assert.deepEqual(inexactSpecifiers(deno, "deno", "0.12.0"), [
    "@setu-ts/common@npm:@setu-ts/common@^0.12.0",
  ]);
  assert.deepEqual(inexactSpecifiers(pinned, "deno", "0.12.0"), []);
  // A Deno project maps the CLI's own specifier too (since 0.14.1).
  const alias = { imports: { "npm:@setu-ts/cli": "npm:@setu-ts/cli@^0.12.0" } };
  assert.deepEqual(inexactSpecifiers(alias, "deno", "0.12.0"), [
    "npm:@setu-ts/cli@npm:@setu-ts/cli@^0.12.0",
  ]);
  const pinnedAlias = rewriteSpecifiers(alias, "deno", "0.12.0");
  assert.deepEqual(pinnedAlias.imports, {
    "npm:@setu-ts/cli": "npm:@setu-ts/cli@0.12.0",
  });
  assert.deepEqual(inexactSpecifiers(pinnedAlias, "deno", "0.12.0"), []);
  const node = {
    dependencies: { "@setu-ts/kernel": "^0.12.0", hono: "^4" },
    devDependencies: { "@setu-ts/cli": "^0.12.0" },
  };
  const pinnedNode = rewriteSpecifiers(node, "node", "0.12.0");
  assert.deepEqual(pinnedNode.dependencies, {
    "@setu-ts/kernel": "0.12.0",
    hono: "^4",
  });
  assert.deepEqual(pinnedNode.devDependencies, { "@setu-ts/cli": "0.12.0" });
  assert.deepEqual(inexactSpecifiers(pinnedNode, "node", "0.12.0"), []);
  assert.deepEqual(rewriteSpecifiers({}, "node", "0.12.0"), {});
  assert.deepEqual(rewriteSpecifiers({}, "deno", "0.12.0"), {});
  assert.deepEqual(inexactSpecifiers({}, "deno", "0.12.0"), []);
  for (const spec of [
    "^0.11.0",
    "file:../kernel",
    "workspace:*",
    "*",
    "0.12.1",
    "~0.12.0",
  ])
    assert.throws(
      () =>
        rewriteSpecifiers(
          { dependencies: { "@setu-ts/kernel": spec } },
          "node",
          "0.12.0",
        ),
      /@setu-ts\/kernel is/,
      spec,
    );
  assert.throws(
    () =>
      rewriteSpecifiers(
        { imports: { kernel: "npm:@setu-ts/kernel@^0.12.0" } },
        "deno",
        "0.12.0",
      ),
    /kernel is not a release package/,
  );
  assert.throws(
    () =>
      rewriteSpecifiers(
        { imports: { "@setu-ts/kernel": "jsr:@setu-ts/kernel@^0.12.0" } },
        "deno",
        "0.12.0",
      ),
    /jsr:/,
  );
  assert.throws(
    () =>
      rewriteSpecifiers(
        { dependencies: { "@setu-ts/private": "^0.12.0" } },
        "node",
        "0.12.0",
      ),
    /not a release package/,
  );
});

test("a Deno fixture is frozen to its lock", () => {
  assert.deepEqual(freezeDenoConfig({ nodeModulesDir: "auto", lock: false }), {
    nodeModulesDir: "auto",
    lock: { frozen: true },
  });
  assert.throws(() => freezeDenoConfig({}), /nodeModulesDir to auto/);
});

const generated = () => ({
  deno: {
    standalone: ["entry-a", "entry-a", "entry-b"],
    member: ["member"],
    runner: ["runner"],
    rootTask: ["root", "root"],
    tasks: ["t2", "t1", "t2"],
    siblingTasks: ["start-b", "start-a", "start-b"],
  },
  node: {
    standalone: ["n-entry"],
    member: ["n-member"],
    runner: ["n-runner"],
    rootScript: ["n-root"],
    devScript: ["tsx main.dev.ts", "tsx main.dev.ts"],
    siblingScripts: ["s2", "s1"],
  },
});
const variants = (text) => [text, text.toUpperCase()];

test("the catalog is derived from generated files, with Deno variants", () => {
  const catalog = deriveCatalog(generated(), "c", variants);
  assert.deepEqual(catalog, {
    commit: "c",
    standalone: ["entry-a", "ENTRY-A", "entry-b", "ENTRY-B"],
    member: ["member", "MEMBER"],
    runner: ["runner", "RUNNER"],
    rootTask: "root",
    tasks: ["t1", "t2"],
    siblingTasks: ["start-a", "start-b"],
    node: {
      standalone: ["n-entry"],
      member: ["n-member"],
      runner: ["n-runner"],
      rootScript: "n-root",
      devScript: "tsx main.dev.ts",
      siblingScripts: ["s1", "s2"],
    },
  });
  const split = generated();
  split.deno.rootTask.push("other");
  assert.throws(
    () => deriveCatalog(split, "c", variants),
    /disagree on the Deno root task/,
  );
  const splitNode = generated();
  splitNode.node.devScript.push("node main.dev.ts");
  assert.throws(
    () => deriveCatalog(splitNode, "c", variants),
    /disagree on the Node dev script/,
  );
});

test("catalog differences name each entry; order within an entry does not matter", () => {
  const catalog = deriveCatalog(generated(), "c", variants);
  assert.deepEqual(catalogDifferences(catalog, structuredClone(catalog)), []);
  const local = structuredClone(catalog);
  local.standalone.reverse();
  assert.deepEqual(catalogDifferences(catalog, local), []);
  local.tasks.push("extra");
  local.siblingTasks = ["start-a"];
  local.node.siblingScripts = ["s1"];
  local.rootTask = "changed";
  local.surprise = true;
  assert.deepEqual(catalogDifferences(catalog, local), [
    "rootTask",
    "tasks",
    "siblingTasks",
    "node.siblingScripts",
    "unexpected surprise",
  ]);
  assert.deepEqual(
    catalogDifferences(catalog, { ...catalog, node: undefined }).length,
    6,
  );
});

test("a workspace member is moved to another diagnostics port in manifest and entry", () => {
  const manifest = {
    members: [{ name: "api", devtoolPort: 49191 }, { name: "worker" }],
  };
  const entry = "const x = {\n  port: 49191, // IPv4 loopback only\n};\n";
  const moved = reallocateMember(manifest, entry, "api", 49192);
  assert.equal(moved.manifest.members[0].devtoolPort, 49192);
  assert.equal(
    manifest.members[0].devtoolPort,
    49191,
    "the input is not changed",
  );
  assert.equal(
    moved.entry,
    "const x = {\n  port: 49192, // IPv4 loopback only\n};\n",
  );
  assert.throws(
    () => reallocateMember(manifest, entry, "worker", 49192),
    /worker is not an instrumented member/,
  );
  assert.throws(
    () => reallocateMember({}, entry, "api", 49192),
    /not an instrumented member/,
  );
  assert.throws(
    () => reallocateMember(manifest, "no port", "api", 49192),
    /no single port placeholder/,
  );
  assert.throws(
    () => reallocateMember(manifest, entry + entry, "api", 49192),
    /no single port placeholder/,
  );
});
