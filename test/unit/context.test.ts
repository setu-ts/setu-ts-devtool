import { test } from "node:test";
import assert from "node:assert/strict";
import { refusal, type HostContext } from "../../src/editor/context";
const local: HostContext = {
  trustChanged: false,
  trustEnabled: true,
  trustAtStart: true,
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
    { trustEnabled: false, trustAtStart: false },
    { trustAtStart: undefined },
    { trustAtStart: false },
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
    refusal({ ...local, trustEnabled: false, trustAtStart: false }) ?? "",
    /Turn on Workspace Trust \(security\.workspace\.trust\.enabled\)/,
  );
});

test("a trust-setting change since the editor started asks for a restart first", () => {
  for (const patch of [
    { trustChanged: true },
    // Changed while the extension could not see it (review S1).
    { trustAtStart: false },
    { trustEnabled: false },
  ])
    assert.match(
      refusal({ ...local, ...patch }) ?? "",
      /Restart the editor to apply the Workspace Trust change/,
    );
});

test("an editor run the extension did not see start is refused until a restart", () => {
  assert.match(
    refusal({ ...local, trustAtStart: undefined }) ?? "",
    /Restart the editor: this extension was not active when it started/,
  );
  // With the setting off, turning it on comes first.
  assert.match(
    refusal({ ...local, trustEnabled: false, trustAtStart: undefined }) ?? "",
    /Turn on Workspace Trust/,
  );
});
