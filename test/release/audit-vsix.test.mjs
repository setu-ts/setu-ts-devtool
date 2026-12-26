import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXPECTED,
  analyzeBundle,
  auditVsix,
  main,
  nameProblem,
} from "../../scripts/release/audit-vsix.mjs";
import { writeCanonical } from "../../scripts/release/package-vsix.mjs";
import { rawZip } from "./zip.mjs";
import { provenance, validEntries, validFiles } from "./valid.mjs";

const audit = (buffer, options = { provenance }) => auditVsix(buffer, options);
/** A canonical archive whose files are validFiles() changed by `change`. */
const canonical = (change) => writeCanonical(validEntries(change));
/** A raw archive of the valid files, each entry adjustable. */
const raw = (adjust = (entries) => entries) =>
  rawZip(
    adjust(
      [...validFiles()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, data]) => ({ name, data })),
    ),
  );
const edit = (name, update) => (files) => {
  files.set(name, update(files.get(name)));
  return files;
};
async function fails(buffer, pattern, options) {
  const { failures } = await audit(buffer, options);
  assert.ok(
    failures.some((failure) => pattern.test(failure)),
    `expected ${pattern} in ${JSON.stringify(failures)}`,
  );
}

test("the valid canonical archive passes and hashes every entry", async () => {
  const buffer = await canonical();
  const result = await audit(buffer);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(
    result.entries.map(({ name }) => name),
    EXPECTED,
  );
  assert.ok(
    result.entries.every(({ sha256 }) => /^[0-9a-f]{64}$/.test(sha256)),
  );
  assert.match(result.sha256, /^[0-9a-f]{64}$/);
});

test("a raw archive with canonical metadata also passes", async () => {
  assert.deepEqual((await audit(raw())).failures, []);
});

test("entry names: traversal, absolute, backslash, directory, empty and non-ASCII", async () => {
  assert.equal(nameProblem(Buffer.from("extension/a.js")), null);
  assert.equal(nameProblem(Buffer.alloc(0)), "empty name");
  assert.equal(nameProblem(Buffer.from("a\\b")), "backslash in name");
  assert.equal(nameProblem(Buffer.from("/etc/x")), "absolute name");
  assert.equal(nameProblem(Buffer.from("C:/x")), "absolute name");
  assert.equal(nameProblem(Buffer.from("a/")), "directory entry");
  assert.equal(
    nameProblem(Buffer.from("a/../b")),
    "traversal or empty segment",
  );
  assert.equal(nameProblem(Buffer.from("a//b")), "traversal or empty segment");
  assert.equal(
    nameProblem(Buffer.from([0x61, 0xc3, 0xa9])),
    "non-printable or non-ASCII name",
  );
  const add = (entry) => (entries) => [...entries, entry];
  await fails(raw(add({ name: "../evil", data: "x" })), /traversal/);
  await fails(raw(add({ name: "/evil", data: "x" })), /absolute name/);
  await fails(raw(add({ name: "extension\\evil", data: "x" })), /backslash/);
  await fails(raw(add({ name: "extension/", data: "" })), /directory entry/);
});

test("duplicate, missing, unexpected and unordered entries", async () => {
  await fails(
    raw((entries) => [...entries, entries[0]]),
    /duplicate entry/,
  );
  await fails(
    raw((entries) =>
      entries.filter(({ name }) => name !== "extension/readme.md"),
    ),
    /extension\/readme\.md: missing/,
  );
  await fails(
    raw((entries) => [...entries, { name: "extension/extra.txt", data: "x" }]),
    /extension\/extra\.txt: unexpected entry/,
  );
  await fails(
    raw((entries) => [...entries].reverse()),
    /lexical order/,
  );
});

test("metadata: symlink, executable, mode, origin, time, method, extra field", async () => {
  const first = (change) => (entries) =>
    entries.map((entry, index) =>
      index === 0 ? { ...entry, ...change } : entry,
    );
  await fails(raw(first({ mode: 0o120777 })), /symlink/);
  await fails(raw(first({ mode: 0o100755 })), /executable mode/);
  await fails(raw(first({ mode: 0o100664 })), /mode 100664/);
  await fails(raw(first({ madeBy: 0x003f })), /is not 100644/);
  await fails(raw(first({ time: 1 })), /timestamp/);
  await fails(raw(first({ date: 0x22 })), /timestamp/);
  await fails(raw(first({ method: 0 })), /not DEFLATE/);
  await fails(
    raw(first({ extra: Buffer.from([0xfe, 0xca, 0, 0]) })),
    /extra field/,
  );
});

test("source maps, sources, unreadable and non-text entries", async () => {
  const add = (entry) => (entries) =>
    [...entries, entry].sort((a, b) => (a.name < b.name ? -1 : 1));
  await fails(
    raw(add({ name: "extension/dist/a.js.map", data: "{}" })),
    /source map/,
  );
  await fails(
    raw(add({ name: "extension/src/a.ts", data: "x" })),
    /source, test/,
  );
  await fails(
    raw(add({ name: "extension/x.bin", data: "x", method: 12 })),
    /content not readable/,
  );
  await fails(
    raw(add({ name: "extension/x.txt", data: Buffer.from([0xff, 0xfe]) })),
    /not UTF-8 text/,
  );
});

test("unreadable and oversize archives", async () => {
  const garbage = await audit(Buffer.from("not a zip"));
  assert.match(garbage.failures[0], /archive is unreadable/);
  assert.deepEqual(garbage.entries, []);
  const big = await audit(Buffer.alloc(16 * 1024 * 1024 + 1));
  assert.deepEqual(big.failures, ["archive is too large"]);
  const large = rawZip([
    { name: "a", data: Buffer.alloc(8 * 1024 * 1024 + 1) },
  ]);
  await fails(large, /a: content not readable/);
  const corrupt = rawZip([{ name: "a", data: "hello", method: 0 }]);
  corrupt[30 + 1] = 0x58;
  await fails(corrupt, /a: CRC-32 mismatch/);
  // Bounded before inflating: entry count and the sum of declared sizes.
  const many = rawZip(
    Array.from({ length: 65 }, (_, i) => ({
      name: `f${String(i).padStart(2, "0")}`,
      data: "x",
    })),
  );
  assert.deepEqual((await audit(many)).failures, [
    "archive is unreadable: more than 64 entries",
  ]);
  const bulky = rawZip(
    Array.from({ length: 5 }, (_, i) => ({
      name: `b${i}`,
      data: Buffer.alloc(8 * 1024 * 1024),
    })),
  );
  assert.deepEqual((await audit(bulky)).failures, [
    "archive is unreadable: more than 33554432 bytes of content",
  ]);
});

test("content markers, absolute paths and caller-forbidden strings", async () => {
  const readme = (text) =>
    canonical(edit("extension/readme.md", (old) => old + text));
  await fails(await readme("See .tmp/release.\n"), /contains "\.tmp\/"/);
  await fails(await readme("SAMPLE DATA\n"), /SAMPLE DATA/);
  await fails(await readme("/home/someone/x\n"), /absolute path/);
  await fails(await readme("C:\\\\Users\n"), /absolute path/);
  await fails(await readme("checkout-root\n"), /checkout-root/, {
    provenance,
    forbidden: ["", "checkout-root"],
  });
  await fails(
    await canonical(
      edit(
        "extension/dist/supervisor.mjs",
        (old) => old + "\n//# sourceMappingURL=s.map",
      ),
    ),
    /sourceMappingURL/,
  );
});

test("credential values anywhere and credential names outside the launcher", async () => {
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + `;const k="${"0".repeat(32)}";`,
      ),
    ),
    /session credential value/,
  );
  await fails(
    await canonical(
      edit(
        "extension/readme.md",
        (old) => old + "SETU_DEVTOOL_SESSION_KEY=deadbeef00\n",
      ),
    ),
    /session credential value/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/webview/main.js",
        (old) => old + ";SETU_DEVTOOL_MEMBER;",
      ),
    ),
    /main\.js names SETU_DEVTOOL_MEMBER/,
  );
});

test("remote URLs, images and stylesheet resources", async () => {
  await fails(
    await canonical(
      edit(
        "extension/dist/webview/main.js",
        (old) => old + ';fetch("https://example.com/x");',
      ),
    ),
    /main\.js references https:\/\/example\.com\/x/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + ';"http://10.0.0.1:80";',
      ),
    ),
    /extension\.cjs references http:\/\/10\.0\.0\.1/,
  );
  // The loopback prefix with userinfo names another host.
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + ';"http://127.0.0.1:80@example.invalid/x";',
      ),
    ),
    /extension\.cjs references http:\/\/127\.0\.0\.1:80@example\.invalid\/x/,
  );
  const loopback = await audit(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) =>
          old +
          ';"http://127.0.0.1:";`http://127.0.0.1:${p}/ready`;"http://127.0.0.1:8080/x";',
      ),
    ),
  );
  assert.deepEqual(loopback.failures, []);
  // The catalog's generated Node entries print a localhost address, and the
  // panel links one README section: those exact texts, and nothing near them.
  const printed = (port) =>
    `console.log(\\\`Listening on http://localhost:\\\${${port}}/\\\`);`;
  const bundled = (text) =>
    canonical(
      edit("extension/dist/extension.cjs", (old) => `${old};\`${text}\`;`),
    );
  const names =
    "https://github.com/setu-ts/setu-ts-devtool/blob/main/README.md#show-names-in-the-panel";
  for (const text of [
    printed("SERVICE_PORT"),
    printed("Number(runtime.env.PORT || '3000')"),
    names,
  ])
    assert.deepEqual((await audit(await bundled(text))).failures, [], text);
  for (const text of [
    printed("OTHER"),
    "http://localhost:8080/x",
    printed("SERVICE_PORT") + "http://localhost:1/",
    names + "x",
  ])
    await fails(await bundled(text), /extension\.cjs references http/);
  await fails(
    await canonical(
      edit("extension/readme.md", (old) => old + "![x](logo.png)\n"),
    ),
    /embeds an image/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/webview/style.css",
        (old) => old + "a{background:url(x.png)}",
      ),
    ),
    /loads a resource/,
  );
});

test("runtime imports and Deno or module-resolution references are parsed, not grepped", async () => {
  const analysis = await analyzeBundle(
    "x.js",
    'const s="Deno.exit()";require("node:fs");Deno.exit();require.resolve("a");',
  );
  assert.deepEqual(analysis.imports, ["node:fs"]);
  assert.deepEqual(analysis.references, [
    "a Deno global (Deno)",
    "module resolution (require.resolve)",
  ]);
  // A load esbuild cannot resolve never reaches the import check.
  for (const load of ["import(process.env.M)", "require(process.env.M)"])
    assert.deepEqual(
      (await analyzeBundle("x.js", `${load};import("node:fs");`)).references,
      ["a module load esbuild cannot resolve statically"],
    );
  await fails(
    await canonical(
      edit(
        "extension/dist/supervisor.mjs",
        (old) => old + ";import(process.env.SETU_RUNTIME_MODULE);",
      ),
    ),
    /supervisor\.mjs references a module load esbuild cannot resolve/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + ';require("lodash");',
      ),
    ),
    /extension\.cjs imports lodash/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + ';require("node:nonexistent");',
      ),
    ),
    /imports node:nonexistent/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/supervisor.mjs",
        (old) => old + ';import("vscode");',
      ),
    ),
    /supervisor\.mjs imports vscode/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/webview/main.js",
        (old) => old + ';require("node:fs");',
      ),
    ),
    /main\.js imports node:fs/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/extension.cjs",
        (old) => old + ";globalThis.Deno.exit();",
      ),
    ),
    /a Deno global \(globalThis\.Deno\)/,
  );
  await fails(
    await canonical(
      edit(
        "extension/dist/supervisor.mjs",
        (old) => old + ";import.meta.resolve('x');",
      ),
    ),
    /module resolution \(import\.meta\.resolve\)/,
  );
  await fails(
    await canonical(
      edit("extension/dist/extension.cjs", (old) => old + ";const = ;"),
    ),
    /extension\.cjs: does not parse/,
  );
});

test("package.json, vsixmanifest and content types", async () => {
  const json = (change) =>
    canonical(
      edit("extension/package.json", (old) =>
        JSON.stringify(change(JSON.parse(old))),
      ),
    );
  await fails(
    await json((m) => ({ ...m, version: "9.9.9" })),
    /version is "9\.9\.9"/,
  );
  await fails(await json((m) => ({ ...m, scripts: {} })), /carries scripts/);
  await fails(await json((m) => ({ ...m, capabilities: {} })), /capabilities/);
  // Startup activation only: a lazy event would miss the trust setting the
  // editor started with (review S1).
  for (const activationEvents of [undefined, ["onView:setuDevtool.projects"]])
    await fails(
      await json((m) => ({ ...m, activationEvents })),
      /activationEvents/,
    );
  await fails(
    await canonical(edit("extension/package.json", () => "{")),
    /is not JSON/,
  );
  for (const value of ["null", "[]", "1"])
    await fails(
      await canonical(edit("extension/package.json", () => value)),
      /package\.json is not an object/,
    );
  const xml = (from, to) =>
    canonical(edit("extension.vsixmanifest", (old) => old.replace(from, to)));
  await fails(await xml('Version="0.0.2"', 'Version="9"'), /manifest identity/);
  await fails(await xml('Value="^1.138.0"', 'Value="*"'), /engine/);
  await fails(await xml("Public Preview", "Public"), /not marked Preview/);
  await fails(await xml('Value="ui"', 'Value="workspace"'), /extension kind/);
  await fails(
    await xml('Path="extension/readme.md"', 'Path="extension/README.md"'),
    /asset extension\/README\.md is missing/,
  );
  await fails(await xml(/<Asset\b[^>]*>/g, ""), /lists no assets/);
  await fails(
    await canonical(
      edit("[Content_Types].xml", (old) =>
        old.replace('<Default Extension=".css" ContentType="text/css"/>', ""),
      ),
    ),
    /content types/,
  );
});

test("notices: no checkout commit, and every published package named", async () => {
  await fails(
    await canonical(
      edit(
        "extension/dist/THIRD_PARTY_NOTICES.txt",
        (old) => `Setu-TS (${"ab".repeat(20)})\n` + old,
      ),
    ),
    /source checkout commit/,
  );
  await fails(await canonical(), /do not name @setu-ts\/kernel@0\.12\.0/, {
    provenance: {
      ...provenance,
      bundled: [
        ...provenance.bundled,
        { name: "@setu-ts/kernel", version: "0.12.0" },
      ],
    },
  });
  // Without provenance the notices are not checked against a package list.
  assert.deepEqual((await auditVsix(await canonical())).failures, []);
});

test("the CLI writes the four release records and fails on local provenance", async () => {
  const root = await mkdtemp(join(tmpdir(), "audit-"));
  try {
    await writeFile(join(root, "a.vsix"), await canonical());
    await writeFile(join(root, "p.json"), JSON.stringify(provenance));
    const result = await main(["a.vsix", "--provenance", "p.json"], root);
    assert.deepEqual(result.failures, []);
    const sum = await readFile(join(root, "a.sha256"), "utf8");
    assert.equal(sum, `${result.sha256}  a.vsix\n`);
    const entries = JSON.parse(
      await readFile(join(root, "package-entries.json"), "utf8"),
    );
    assert.equal(entries.length, EXPECTED.length);
    const record = JSON.parse(
      await readFile(join(root, "package-audit.json"), "utf8"),
    );
    assert.equal(record.result, "pass");
    assert.deepEqual(
      JSON.parse(
        await readFile(join(root, "framework-provenance.json"), "utf8"),
      ),
      provenance,
    );
    await writeFile(join(root, "b.vsix"), Buffer.from("junk"));
    const failed = await main(["b.vsix", "--provenance", "p.json"], root);
    assert.equal(failed.failures.length, 1);
    assert.equal(
      JSON.parse(await readFile(join(root, "package-audit.json"), "utf8"))
        .result,
      "fail",
    );
    await writeFile(join(root, "l.json"), JSON.stringify({ kind: "local" }));
    await assert.rejects(
      main(["a.vsix", "--provenance", "l.json"], root),
      /published framework provenance/,
    );
    await assert.rejects(main([], root), /usage/);
    await assert.rejects(main(["a.vsix"], root), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
