// Independent VSIX auditor (plans/d04-release.md, "Deterministic VSIX and exact
// contents"). It shares no code with the packager: it reads the raw central
// directory itself, decides from bytes, and parses bundles with esbuild so that
// strings inside recipe text are not mistaken for code.
import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { crc32 } from "node:zlib";
import yauzl from "yauzl";

export const EXPECTED = [
  "[Content_Types].xml",
  "extension.vsixmanifest",
  "extension/dist/THIRD_PARTY_NOTICES.txt",
  "extension/dist/extension.cjs",
  "extension/dist/supervisor.mjs",
  "extension/dist/webview/main.js",
  "extension/dist/webview/style.css",
  "extension/package.json",
  "extension/readme.md",
];
/** Files that may name the session variables: the launcher and supervisor. */
const CREDENTIAL_FILES = new Set([
  "extension/dist/extension.cjs",
  "extension/dist/supervisor.mjs",
]);
const CREDENTIAL_NAMES = [
  "SETU_DEVTOOL_SESSION_ID",
  "SETU_DEVTOOL_SESSION_KEY",
  "SETU_DEVTOOL_MEMBER",
];
/** Allowed runtime imports per bundle; Node built-ins are allowed in host code. */
const IMPORTS = {
  "extension/dist/extension.cjs": { vscode: true, node: true },
  "extension/dist/supervisor.mjs": { vscode: false, node: true },
  "extension/dist/webview/main.js": { vscode: false, node: false },
};
/** Global references that would mean Deno or workspace module resolution. */
const FORBIDDEN_REFERENCES = {
  Deno: "a Deno global",
  "globalThis.Deno": "a Deno global",
  "require.resolve": "module resolution",
  "import.meta.resolve": "module resolution",
  "module.createRequire": "module resolution",
};
/**
 * A loopback URL by its authority, not its prefix: `http://127.0.0.1:80@host/`
 * names `host`. The port may be digits or template placeholders, and may be
 * empty where the bundle concatenates it.
 */
function isLoopback(url) {
  if (!url.startsWith("http://")) return false;
  const authority = url.slice("http://".length).split(/[/?#]/, 1)[0];
  return /^127\.0\.0\.1:(?:[0-9]+|\$\{[A-Za-z0-9_.]+\})*$/.test(authority);
}
/**
 * Text inside the recipe catalog, as the bundle escapes it: what an entry the
 * 0.14.1 CLI generates for Node prints. Preflight compares it and opens
 * nothing. Only these exact statements are set aside before URLs are checked,
 * so any other `localhost` address is still refused.
 */
const CATALOG_STATEMENTS = [
  "Number(runtime.env.PORT || '3000')",
  "SERVICE_PORT",
].map(
  (port) =>
    `console.log(\\\`Listening on http://localhost:\\\${${port}}/\\\`);`,
);
/** The panel's names help: a README section, not a docs page. */
const NAMES_HELP =
  "https://github.com/setu-ts/setu-ts-devtool/blob/main/README.md#show-names-in-the-panel";
/** Allowed absolute URLs per file. README and manifests are checked apart. */
const URLS = {
  "extension/dist/extension.cjs": (url) =>
    isLoopback(url) ||
    url === NAMES_HELP ||
    /^https:\/\/github\.com\/setu-ts\/setu-ts\/blob\/[0-9a-f]{40}\/docs\/[a-z0-9-]+\.md$/.test(
      url,
    ) ||
    /^https:\/\/github\.com\/setu-ts\/setu-ts-devtool\/blob\/main\/docs\/[a-z0-9-]+\.md$/.test(
      url,
    ),
  "extension/dist/supervisor.mjs": () => false,
  "extension/dist/webview/main.js": (url) =>
    url === "http://www.w3.org/2000/svg",
  "extension/dist/webview/style.css": () => false,
  "extension/dist/THIRD_PARTY_NOTICES.txt": (url) =>
    url.startsWith("https://registry.npmjs.org/"),
  "extension/package.json": (url) =>
    url === "https://github.com/setu-ts/setu-ts-devtool.git",
  "extension/readme.md": (url) => url.startsWith("https://"),
  "extension.vsixmanifest": (url) =>
    url.startsWith("http://schemas.microsoft.com/developer/vsx-schema") ||
    url.startsWith("https://github.com/setu-ts/setu-ts-devtool"),
  "[Content_Types].xml": (url) =>
    url === "http://schemas.openxmlformats.org/package/2006/content-types",
};
const MARKERS = [
  "SAMPLE DATA",
  "setuDevtool.sample",
  "test/fixtures",
  "hostile-label",
  "sourceMappingURL",
  ".tmp/",
  "file://",
];
const ABSOLUTE =
  /(?:^|[^A-Za-z0-9_.])\/(?:home|Users|root|tmp|private\/var)\/|[A-Za-z]:\\\\/;
/** A run of one hex digit as long as a session ID: a fixture's test pair. */
const TEST_PAIR = /(?<![0-9a-f])([0-9a-f])\1{31,}(?![0-9a-f])/i;
const ASSIGNED_PAIR =
  /SETU_DEVTOOL_SESSION_(?:ID|KEY)\s*[=:]\s*["'`]?[0-9a-f]{8}/i;
/** DOS time and date fields of 1980-01-01 00:00. */
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;
const MODE = 0o100644;
const MAX_ARCHIVE_BYTES = 16 * 1024 * 1024;
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;
/** The canonical archive has nine entries and about 160 KiB of content. */
const MAX_ENTRIES = 64;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** Raw central-directory records and contents; no name decoding by yauzl. */
function readRaw(buffer) {
  return new Promise((resolveRecords, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, decodeStrings: false, validateEntrySizes: true },
      (error, zip) => {
        if (error) return reject(error);
        const records = [];
        let total = 0;
        const stop = (message) => {
          zip.close();
          reject(new Error(message));
        };
        zip.on("error", reject);
        zip.on("end", () => resolveRecords(records));
        zip.on("entry", (entry) => {
          if (records.length >= MAX_ENTRIES)
            return stop(`more than ${MAX_ENTRIES} entries`);
          const record = {
            raw: entry.fileName,
            name: entry.fileName.toString("latin1"),
            versionMadeBy: entry.versionMadeBy,
            flags: entry.generalPurposeBitFlag,
            method: entry.compressionMethod,
            time: entry.lastModFileTime,
            date: entry.lastModFileDate,
            external: entry.externalFileAttributes,
            extra: entry.extraFieldRaw.length,
            comment: entry.fileCommentRaw.length,
            size: entry.uncompressedSize,
            crc: entry.crc32,
            data: null,
          };
          records.push(record);
          if (
            entry.uncompressedSize > MAX_ENTRY_BYTES ||
            record.name.endsWith("/") ||
            (entry.compressionMethod !== 0 && entry.compressionMethod !== 8)
          )
            return zip.readEntry();
          // Before inflating: the sizes are declared, and validateEntrySizes
          // holds each entry to its declared size.
          total += entry.uncompressedSize;
          if (total > MAX_TOTAL_BYTES)
            return stop(`more than ${MAX_TOTAL_BYTES} bytes of content`);
          zip.openReadStream(entry, (streamError, stream) => {
            if (streamError) return reject(streamError);
            const chunks = [];
            stream.on("data", (chunk) => chunks.push(chunk));
            stream.on("error", reject);
            stream.on("end", () => {
              record.data = Buffer.concat(chunks);
              zip.readEntry();
            });
          });
        });
        zip.readEntry();
      },
    );
  });
}

/** Problems with one entry name, or null. */
export function nameProblem(raw) {
  if (raw.length === 0) return "empty name";
  for (const byte of raw)
    if (byte < 0x20 || byte > 0x7e) return "non-printable or non-ASCII name";
  const name = raw.toString("latin1");
  if (name.includes("\\")) return "backslash in name";
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return "absolute name";
  if (name.endsWith("/")) return "directory entry";
  if (
    name.split("/").some((part) => part === ".." || part === "." || part === "")
  )
    return "traversal or empty segment";
  return null;
}

/** Imports and forbidden global references, by parsing rather than text. */
export async function analyzeBundle(file, text) {
  const imports = [];
  const references = [];
  const dynamic = new Set([
    "unsupported-dynamic-import",
    "unsupported-require-call",
  ]);
  try {
    await build({
      stdin: { contents: text, loader: "js", sourcefile: file },
      bundle: true,
      write: false,
      platform: "neutral",
      logLevel: "silent",
      // A load esbuild cannot resolve statically never reaches the resolver
      // below, so it is an error rather than an unchecked runtime load.
      logOverride: Object.fromEntries([...dynamic].map((id) => [id, "error"])),
      plugins: [
        {
          name: "record-imports",
          setup(context) {
            context.onResolve({ filter: /.*/ }, (args) => {
              imports.push(args.path);
              return { path: args.path, external: true };
            });
          },
        },
      ],
    });
  } catch (error) {
    if (!error.errors?.some((message) => dynamic.has(message.id))) throw error;
    references.push("a module load esbuild cannot resolve statically");
  }
  const markers = {};
  for (const [reference, label] of Object.entries(FORBIDDEN_REFERENCES))
    markers[reference] = `__SETU_AUDIT_${Object.keys(markers).length}__`;
  const { code } = await transform(text, {
    loader: "js",
    define: markers,
    logLevel: "silent",
  });
  for (const [reference, marker] of Object.entries(markers))
    if (code.includes(marker))
      references.push(`${FORBIDDEN_REFERENCES[reference]} (${reference})`);
  return { imports: [...new Set(imports)].sort(), references };
}

const isBuiltin = (path) =>
  path.startsWith("node:") ? builtinModules.includes(path.slice(5)) : false;

function attribute(xml, element, name) {
  const match = new RegExp(`<${element}\\b[^>]*\\b${name}="([^"]*)"`).exec(xml);
  return match?.[1];
}

function checkManifests(files, failures) {
  let manifest;
  try {
    manifest = JSON.parse(files.get("extension/package.json") ?? "");
  } catch {
    failures.push("extension/package.json is not JSON");
    return;
  }
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    Array.isArray(manifest)
  ) {
    failures.push("extension/package.json is not an object");
    return;
  }
  const expect = (label, actual, wanted) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted))
      failures.push(`package.json ${label} is ${JSON.stringify(actual)}`);
  };
  expect("publisher", manifest.publisher, "setu-ts");
  expect("name", manifest.name, "setu-ts-devtool");
  expect("version", manifest.version, "0.0.2");
  expect("preview", manifest.preview, true);
  expect("engines.vscode", manifest.engines?.vscode, "^1.138.0");
  expect("main", manifest.main, "./dist/extension.cjs");
  // Startup activation records the Workspace Trust setting the editor run
  // started with (review S1); nothing narrower is allowed.
  expect("activationEvents", manifest.activationEvents, ["*"]);
  expect("extensionKind", manifest.extensionKind, ["ui"]);
  expect("capabilities", manifest.capabilities, {
    untrustedWorkspaces: { supported: false },
    virtualWorkspaces: false,
  });
  for (const key of [
    "scripts",
    "devDependencies",
    "dependencies",
    "c8",
    "private",
    "icon",
  ])
    if (manifest[key] !== undefined)
      failures.push(`package.json carries ${key}`);
  const xml = files.get("extension.vsixmanifest") ?? "";
  const identity = {
    Id: attribute(xml, "Identity", "Id"),
    Version: attribute(xml, "Identity", "Version"),
    Publisher: attribute(xml, "Identity", "Publisher"),
  };
  expect("manifest identity", identity, {
    Id: "setu-ts-devtool",
    Version: "0.0.2",
    Publisher: "setu-ts",
  });
  if (
    !/<Property Id="Microsoft\.VisualStudio\.Code\.Engine" Value="\^1\.138\.0" \/>/.test(
      xml,
    )
  )
    failures.push("vsixmanifest engine is not ^1.138.0");
  if (!/<GalleryFlags>[^<]*\bPreview\b[^<]*<\/GalleryFlags>/.test(xml))
    failures.push("vsixmanifest is not marked Preview");
  if (
    !/<Property Id="Microsoft\.VisualStudio\.Code\.ExtensionKind" Value="ui" \/>/.test(
      xml,
    )
  )
    failures.push("vsixmanifest extension kind is not ui");
  const assets = [...xml.matchAll(/<Asset\b[^>]*\bPath="([^"]*)"/g)].map(
    (match) => match[1],
  );
  if (assets.length === 0) failures.push("vsixmanifest lists no assets");
  for (const path of assets)
    if (!files.has(path))
      failures.push(`vsixmanifest asset ${path} is missing`);
  const types = files.get("[Content_Types].xml") ?? "";
  const extensions = [...types.matchAll(/<Default Extension="([^"]*)"/g)]
    .map((match) => match[1].toLowerCase())
    .sort();
  const wanted = [
    ...new Set(
      [...files.keys()]
        .filter((name) => name !== "[Content_Types].xml")
        .map((name) => "." + name.split(".").pop().toLowerCase()),
    ),
  ].sort();
  expect("content types", extensions, wanted);
}

function checkText(name, text, options, failures) {
  for (const marker of [...MARKERS, ...(options.forbidden ?? [])])
    if (marker !== "" && text.includes(marker))
      failures.push(`${name} contains ${JSON.stringify(marker)}`);
  if (ABSOLUTE.test(text)) failures.push(`${name} contains an absolute path`);
  if (TEST_PAIR.test(text) || ASSIGNED_PAIR.test(text))
    failures.push(`${name} contains a session credential value`);
  if (!CREDENTIAL_FILES.has(name))
    for (const variable of CREDENTIAL_NAMES)
      if (text.includes(variable)) failures.push(`${name} names ${variable}`);
  const allowed = URLS[name];
  const checked =
    name === "extension/dist/extension.cjs"
      ? CATALOG_STATEMENTS.reduce(
          (rest, line) => rest.replaceAll(line, ""),
          text,
        )
      : text;
  for (const [url] of checked.matchAll(/\bhttps?:\/\/[^\s"'`)<>\\]+/g))
    if (!allowed?.(url)) failures.push(`${name} references ${url}`);
  if (name === "extension/readme.md" && /!\[|<img\b/i.test(text))
    failures.push(`${name} embeds an image`);
  if (name.endsWith(".css") && /@import|url\(/i.test(text))
    failures.push(`${name} loads a resource`);
}

function checkNotices(text, provenance, failures) {
  if (/^Setu-TS \([0-9a-f]{40}\)$/m.test(text))
    failures.push("notices name a source checkout commit");
  // The packages the build bundles, not the whole release set.
  for (const { name, version } of provenance?.bundled ?? [])
    if (!text.includes(`${name}@${version}`))
      failures.push(`notices do not name ${name}@${version}`);
}

/**
 * Audits a VSIX buffer. Returns the failures (empty when it passes) and the
 * hash of every entry.
 */
export async function auditVsix(buffer, options = {}) {
  const failures = [];
  if (buffer.length > MAX_ARCHIVE_BYTES)
    return {
      failures: ["archive is too large"],
      entries: [],
      sha256: sha256(buffer),
    };
  let records;
  try {
    records = await readRaw(buffer);
  } catch (error) {
    return {
      failures: [`archive is unreadable: ${error.message}`],
      entries: [],
      sha256: sha256(buffer),
    };
  }
  const names = records.map((record) => record.name);
  const sorted = [...names].sort();
  if (names.join("\n") !== sorted.join("\n"))
    failures.push("entries are not in lexical order");
  const seen = new Set();
  const files = new Map();
  for (const record of records) {
    const { name } = record;
    const problem = nameProblem(record.raw);
    if (problem) failures.push(`${JSON.stringify(name)}: ${problem}`);
    if (seen.has(name)) failures.push(`${name}: duplicate entry`);
    seen.add(name);
    const mode = record.external >>> 16;
    if ((mode & 0o170000) === 0o120000) failures.push(`${name}: symlink`);
    if (mode & 0o111) failures.push(`${name}: executable mode`);
    if (mode !== MODE || record.versionMadeBy >> 8 !== 3)
      failures.push(
        `${name}: mode ${mode.toString(8)} is not ${MODE.toString(8)}`,
      );
    if (record.time !== DOS_TIME || record.date !== DOS_DATE)
      failures.push(`${name}: timestamp is not 1980-01-01`);
    if (record.method !== 8) failures.push(`${name}: not DEFLATE`);
    if (record.flags & 1) failures.push(`${name}: encrypted`);
    if (record.extra !== 0 || record.comment !== 0)
      failures.push(`${name}: extra field or comment`);
    if (name.endsWith(".map")) failures.push(`${name}: source map`);
    if (
      /\.(?:ts|tsx|mts|cts)$|(?:^|\/)(?:src|test|scripts|out|node_modules)\//.test(
        name,
      )
    )
      failures.push(`${name}: source, test or build file`);
    if (record.data === null) failures.push(`${name}: content not readable`);
    else if (crc32(record.data) !== record.crc)
      failures.push(`${name}: CRC-32 mismatch`);
    else {
      try {
        files.set(
          name,
          new TextDecoder("utf-8", { fatal: true }).decode(record.data),
        );
      } catch {
        failures.push(`${name}: not UTF-8 text`);
      }
    }
  }
  for (const name of EXPECTED)
    if (!seen.has(name)) failures.push(`${name}: missing`);
  for (const name of seen)
    if (!EXPECTED.includes(name)) failures.push(`${name}: unexpected entry`);
  if (failures.length > 0) return report(buffer, records, failures);

  for (const [name, text] of files) checkText(name, text, options, failures);
  checkManifests(files, failures);
  checkNotices(
    files.get("extension/dist/THIRD_PARTY_NOTICES.txt"),
    options.provenance,
    failures,
  );
  for (const [name, allowed] of Object.entries(IMPORTS)) {
    let analysis;
    try {
      analysis = await analyzeBundle(name, files.get(name));
    } catch {
      failures.push(`${name}: does not parse`);
      continue;
    }
    for (const path of analysis.imports)
      if (
        !(path === "vscode" ? allowed.vscode : allowed.node && isBuiltin(path))
      )
        failures.push(`${name} imports ${path}`);
    for (const reference of analysis.references)
      failures.push(`${name} references ${reference}`);
  }
  return report(buffer, records, failures);
}

function report(buffer, records, failures) {
  return {
    failures,
    sha256: sha256(buffer),
    entries: records.map(({ name, size, data }) => ({
      name,
      size,
      sha256: data === null ? null : sha256(data),
    })),
  };
}

/** Writes the four release records next to the archive. */
export async function writeRecords(vsix, result, provenancePath) {
  const directory = dirname(vsix);
  const file = basename(vsix);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, file.replace(/\.vsix$/, ".sha256")),
    `${result.sha256}  ${file}\n`,
  );
  await writeFile(
    join(directory, "package-entries.json"),
    JSON.stringify(result.entries, null, 2) + "\n",
  );
  await copyFile(provenancePath, join(directory, "framework-provenance.json"));
  await writeFile(
    join(directory, "package-audit.json"),
    JSON.stringify(
      {
        archive: file,
        sha256: result.sha256,
        expected: EXPECTED,
        result: result.failures.length === 0 ? "pass" : "fail",
        failures: result.failures,
      },
      null,
      2,
    ) + "\n",
  );
}

/** CLI: audit-vsix <vsix> [--provenance <file>]; exit 1 on any failure. */
export async function main(argv, root = process.cwd()) {
  const [vsix, ...rest] = argv;
  if (!vsix) throw new Error("usage: audit-vsix <vsix> [--provenance <file>]");
  const index = rest.indexOf("--provenance");
  const provenancePath = resolve(
    root,
    index === -1 ? ".tmp/framework-published/provenance.json" : rest[index + 1],
  );
  const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
  if (provenance.kind !== "published")
    throw new Error("The audit needs published framework provenance");
  const result = await auditVsix(await readFile(resolve(root, vsix)), {
    provenance,
    forbidden: [resolve(root)],
  });
  await writeRecords(resolve(root, vsix), result, provenancePath);
  return result;
}

/* c8 ignore start -- thin CLI over the tested functions */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = await main(process.argv.slice(2));
    for (const failure of result.failures) console.error(failure);
    console.log(
      `${result.failures.length === 0 ? "pass" : "FAIL"} ${result.sha256}`,
    );
    if (result.failures.length > 0) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
/* c8 ignore stop */
