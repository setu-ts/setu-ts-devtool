import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { preparedFrameworkSha256 } from "./framework-integrity.mjs";
import { buildMode, publishedFramework } from "./release/release-build.mjs";
const pin = JSON.parse(await readFile("scripts/framework-pin.json", "utf8"));
// Exactly one framework mode, never implied: `local` builds from the source
// pin's prepared checkout for D01–D06 regression; `published` builds the
// release from the verified npm artifacts and nothing else.
const mode = buildMode(process.argv.slice(2));
const published = mode === "published";
let alias, recipes, notices;
if (published)
  ({ alias, recipes, notices } = await publishedFramework(process.cwd()));
else {
  const provenance = JSON.parse(
    await readFile(".tmp/artifacts/provenance.json", "utf8"),
  );
  if (provenance.kind !== "local")
    throw new Error("The local build needs local framework provenance");
  if (provenance.commit !== pin.commit || provenance.deno !== pin.deno)
    throw new Error("Prepare the pinned framework artifacts before building");
  if (
    (await preparedFrameworkSha256(".tmp/framework")) !==
    provenance.frameworkSha256
  )
    throw new Error("Prepared framework integrity mismatch");
  for (const [file, key] of [
    ["client.cjs", "clientSha256"],
    ["recipes.json", "recipesSha256"],
  ]) {
    if (
      createHash("sha256")
        .update(await readFile(".tmp/artifacts/" + file))
        .digest("hex") !== provenance[key]
    )
      throw new Error("Framework artifact integrity mismatch");
  }
  alias = {
    "@setu-ts/common": fileURLToPath(
      new URL(
        "../.tmp/framework/packages/common/src/index.ts",
        import.meta.url,
      ),
    ),
    "@setu-ts/diagnostics-plugin": fileURLToPath(
      new URL("../.tmp/artifacts/client.cjs", import.meta.url),
    ),
  };
  recipes = fileURLToPath(
    new URL("../.tmp/artifacts/recipes.json", import.meta.url),
  );
  notices =
    "Setu-TS (" +
    pin.commit +
    ")\n" +
    (await readFile(".tmp/framework/LICENSE", "utf8")) +
    "\njsonc-parser\n" +
    (await readFile("node_modules/jsonc-parser/LICENSE.md", "utf8"));
}
/** The catalog the mode selected, whatever path source imports it by. */
const catalog = {
  name: "catalog",
  setup(context) {
    context.onResolve({ filter: /recipes\.json$/ }, () => ({ path: recipes }));
  },
};
const tests = process.argv.includes("--tests");
const dev = process.argv.includes("--dev");
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await mkdir("dist/webview", { recursive: true });
const webview = await build({
  metafile: true,
  entryPoints: ["webview/main.ts"],
  outfile: "dist/webview/main.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2022",
  minify: !dev,
  sourcemap: dev,
});
for (const output of Object.values(webview.metafile.outputs))
  if (output.imports.some(({ path }) => path.startsWith("node:")))
    throw new Error("Node import in webview bundle");
await copyFile("webview/style.css", "dist/webview/style.css");
const extension = await build({
  metafile: true,
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.cjs",
  bundle: true,
  alias,
  platform: "node",
  mainFields: ["module", "main"],
  format: "cjs",
  target: "node24",
  external: ["vscode"],
  plugins: [catalog],
  define: { __DEV__: String(dev) },
  minify: !dev,
  sourcemap: dev,
});
for (const output of Object.values(extension.metafile.outputs)) {
  if (
    output.imports.some(
      ({ path }) => path !== "vscode" && !path.startsWith("node:"),
    )
  )
    throw new Error("Unexpected runtime dependency in extension bundle");
}

if (tests) {
  const entries = (await readdir("test/unit"))
    .filter((p) => p.endsWith(".test.ts"))
    .map((p) => `test/unit/${p}`);
  await build({
    entryPoints: entries,
    outdir: "out/unit",
    outExtension: { ".js": ".cjs" },
    sourcemap: true,
    bundle: true,
    alias: {
      ...alias,
      vscode: fileURLToPath(
        new URL("../test/fixtures/vscode.ts", import.meta.url),
      ),
    },
    define: { __DEV__: "true" },
    platform: "node",
    mainFields: ["module", "main"],
    target: "node24",
    format: "cjs",
  });
}
if (process.argv.includes("--webview-tests")) {
  const entries = (await readdir("test/webview"))
    .filter((p) => p.endsWith(".test.ts"))
    .map((p) => `test/webview/${p}`);
  await build({
    entryPoints: entries,
    outdir: "out/webview",
    outExtension: { ".js": ".cjs" },
    sourcemap: true,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
  });
}
// The development host harness is local-only; a release build writes dist.
if (!published)
  await build({
    entryPoints: ["test/host/index.ts"],
    outfile: "out/host/index.cjs",
    bundle: true,
    alias,
    platform: "node",
    mainFields: ["module", "main"],
    target: "node24",
    format: "cjs",
    external: ["vscode"],
  });

if (!dev) {
  const bundle = await readFile("dist/extension.cjs", "utf8");
  if (bundle.includes("SAMPLE DATA") || bundle.includes("setuDevtool.sample"))
    throw new Error("Development fixture leaked into production bundle");
}

const supervisor = await build({
  metafile: true,
  entryPoints: ["src/launch/supervisor.ts"],
  outfile: "dist/supervisor.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  // Integration coverage maps the spawned supervisor back to its source; a
  // release ships no map.
  sourcemap: !published,
});
for (const output of Object.values(supervisor.metafile.outputs))
  if (output.imports.some(({ path }) => !path.startsWith("node:")))
    throw new Error("Unexpected runtime dependency in supervisor bundle");

if (process.argv.includes("--integration"))
  await build({
    entryPoints: (await readdir("test/integration"))
      .filter((p) => p.endsWith(".test.ts"))
      .map((p) => "test/integration/" + p),
    outdir: "out/integration",
    outExtension: { ".js": ".cjs" },
    sourcemap: true,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    mainFields: ["module", "main"],
    alias,
  });

await writeFile("dist/THIRD_PARTY_NOTICES.txt", notices);
