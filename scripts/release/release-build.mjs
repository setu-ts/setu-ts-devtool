// The published framework a release build may use (plans/d04-release.md,
// "Build and provenance design"). Verifies the prepared directory against the
// committed release set and lock before any alias points into it.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  checkLock,
  checkRelease,
  packageTreeSha256,
  releaseDigest,
} from "./published-framework.mjs";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
export const PUBLISHED = ".tmp/framework-published";

/** The modes the build accepts: exactly one, and no implicit default. */
export function buildMode(argv) {
  const modes = argv.filter((arg) => arg.startsWith("--framework="));
  if (
    modes.length !== 1 ||
    !["--framework=local", "--framework=published"].includes(modes[0])
  )
    throw new Error(
      "Pass exactly one of --framework=local or --framework=published",
    );
  const mode = modes[0].slice("--framework=".length);
  const extras = [
    "--dev",
    "--tests",
    "--webview-tests",
    "--integration",
  ].filter((flag) => argv.includes(flag));
  if (mode === "published" && extras.length)
    throw new Error(`A release build takes no ${extras.join(", ")}`);
  return mode;
}

/** Release notices: each bundled package by version, registry URL and integrity. */
export function releaseNotices(licenses, jsoncLicense) {
  return (
    licenses
      .map(
        ({ name, version, resolved, integrity, license }) =>
          `${name}@${version}\n${resolved}\n${integrity}\n\n${license.trim()}\n`,
      )
      .join("\n") + `\njsonc-parser\n${jsoncLicense.trim()}\n`
  );
}

/**
 * Verifies `.tmp/framework-published` and returns the aliases, catalog and
 * notices for a release build. Refuses a local kind, another commit or release
 * set, a lock out of step, and any artifact whose hash moved.
 */
export async function publishedFramework(at) {
  const root = resolve(at);
  const dir = join(root, PUBLISHED);
  const provenance = await readJson(join(dir, "provenance.json"));
  if (provenance.kind !== "published")
    throw new Error(
      `The prepared framework is ${JSON.stringify(provenance.kind ?? null)}, not published`,
    );
  const release = await readJson(join(root, "scripts/framework-release.json"));
  const pin = await readJson(join(root, "scripts/framework-pin.json"));
  checkRelease(release, pin);
  if (provenance.commit !== pin.commit)
    throw new Error("The prepared framework is for another commit");
  if (provenance.releaseSha256 !== releaseDigest(release))
    throw new Error("The prepared framework is for another release set");
  checkLock(await readJson(join(root, "package-lock.json")), release, [
    "@setu-ts/common",
    "@setu-ts/diagnostics-plugin",
  ]);
  for (const [file, key] of [
    ["client.cjs", "clientSha256"],
    ["recipes.json", "recipesSha256"],
    ["licenses.json", "licensesSha256"],
  ])
    if (sha256(await readFile(join(dir, file))) !== provenance[key])
      throw new Error(`The prepared ${file} does not match its provenance`);
  // The installed helper the alias names must be the one preparation matched
  // to a clean install from the verified lock.
  const common = join(root, "node_modules/@setu-ts/common");
  if ((await packageTreeSha256(common)) !== provenance.commonSha256)
    throw new Error(
      "The installed @setu-ts/common does not match the prepared release",
    );
  const licenses = await readJson(join(dir, "licenses.json"));
  return {
    alias: {
      "@setu-ts/common": join(
        root,
        "node_modules/@setu-ts/common/dist/index.js",
      ),
      "@setu-ts/diagnostics-plugin": join(dir, "client.cjs"),
    },
    recipes: join(dir, "recipes.json"),
    notices: releaseNotices(
      licenses,
      await readFile(
        join(root, "node_modules/jsonc-parser/LICENSE.md"),
        "utf8",
      ),
    ),
  };
}
