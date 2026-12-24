// A valid release set for tests: seven packages at one version from the registry.
import { PACKAGES } from "../../scripts/release/published-framework.mjs";

export const pin = { commit: "c".repeat(40), deno: "2.9.6" };
/** A distinct integrity per package, so a check against the wrong package's fails. */
const integrity = (index) => "sha512-" + "ABCDEFG"[index].repeat(86) + "==";
export const release = {
  commit: pin.commit,
  packages: PACKAGES.map((name, index) => ({
    name,
    version: "0.12.0",
    resolved: `https://registry.npmjs.org/${name}/-/${name.split("/")[1]}-0.12.0.tgz`,
    integrity: integrity(index),
  })),
  node: "24.22.1",
  npm: "11.19.1",
  tsx: "4.23.15",
  deno: "2.9.6",
  editor: "1.138.0",
  resolvedBefore: "2026-11-07T16:14:50.087Z",
};
