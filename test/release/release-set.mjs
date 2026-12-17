// A valid release set for tests: six packages at 0.12.0 from the registry.
import { PACKAGES } from "../../scripts/release/published-framework.mjs";

export const pin = { commit: "c".repeat(40), deno: "2.9.6" };
const integrity = "sha512-" + "A".repeat(86) + "==";
export const release = {
  commit: pin.commit,
  packages: PACKAGES.map((name) => ({
    name,
    version: "0.12.0",
    resolved: `https://registry.npmjs.org/${name}/-/${name.split("/")[1]}-0.12.0.tgz`,
    integrity,
  })),
  node: "24.22.1",
  npm: "11.19.1",
  tsx: "4.23.15",
  deno: "2.9.6",
  editor: "1.138.0",
  resolvedBefore: "2026-11-07T16:14:50.087Z",
};
