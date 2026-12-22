// The replica's source-manifest check (scripts/release/reproduce-vsix.mjs).
// It imports only Node built-ins, so a replica can be verified before it has
// installed anything and before any third-party module is loaded.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** A replica tree must hold exactly the files the manifest lists. */
export async function verifySourceManifest(root, manifest, listFiles) {
  const present = (await listFiles(root)).sort();
  const expected = manifest.files.map(({ path }) => path);
  if (JSON.stringify(present) !== JSON.stringify(expected))
    throw new Error("Replica file set differs from the source manifest");
  for (const { path, sha256: hash } of manifest.files)
    if (sha256(await readFile(join(root, path))) !== hash)
      throw new Error(`Replica file ${path} differs from the source manifest`);
}
