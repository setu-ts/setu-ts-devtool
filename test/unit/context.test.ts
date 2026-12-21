import { test } from "node:test";
import assert from "node:assert/strict";
import { refusal, type HostContext } from "../../src/editor/context";
const local: HostContext = {
  trustChanged: false,
  trustEnabled: true,
  trusted: true,
  desktop: true,
  remote: false,
  platform: "linux",
  schemes: ["file"],
};
test("only trusted local Linux desktop contexts are supported", () => {
  assert.equal(refusal(local), undefined);
  for (const patch of [
    { trustChanged: true },
    { trustEnabled: false },
    { trusted: false },
    { desktop: false },
    { remote: true },
    { platform: "win32" },
    { schemes: ["file", "vscode-remote"] },
    { schemes: Array<string>(17).fill("file") },
  ]) {
    assert.equal(typeof refusal({ ...local, ...patch }), "string");
  }
});

test("an editor with Workspace Trust off is refused even though the folder counts as trusted", () => {
  assert.match(
    refusal({ ...local, trustEnabled: false }) ?? "",
    /Turn on Workspace Trust \(security\.workspace\.trust\.enabled\)/,
  );
});

test("a trust-setting change since activation asks for a restart first", () => {
  assert.match(
    refusal({ ...local, trustChanged: true }) ?? "",
    /Restart the editor to apply the Workspace Trust change/,
  );
});
