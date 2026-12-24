import { test } from "node:test";
import assert from "node:assert/strict";
import type * as VSCode from "vscode";
import { resolve, join } from "node:path";
import { readFile, writeFile, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { activate, deactivate } from "../../src/extension";
import { statusCommand } from "../../src/editor/connection";
import { runSource } from "../../src/editor/run";
import * as editor from "../fixtures/vscode";
import recipes from "../../.tmp/artifacts/recipes.json";
import { preparedNodeProject, preparedProject } from "../fixtures/projects";
/** The editor run the tests' extension host belongs to (`src/editor/run`). */
const run = { main: 1000, self: 1100, uptime: 1 };
const stat = (ticks: number) =>
  `9 (electron) S ${Array<number>(18).fill(1).join(" ")} ${ticks} 0`;
runSource.parent = () => 4242;
runSource.uptime = () => run.uptime;
runSource.read = (path) =>
  path === "/proc/sys/kernel/random/boot_id"
    ? "boot"
    : stat(path === "/proc/4242/stat" ? run.main : run.self);
function context(memento = new Map<string, unknown>()) {
  const subscriptions: { dispose(): unknown }[] = [];
  return {
    subscriptions,
    extensionPath: resolve("."),
    extensionMode: 3,
    globalState: {
      get: (key: string) => memento.get(key),
      update: async (key: string, value: unknown) => {
        memento.set(key, value);
      },
    },
  } as unknown as VSCode.ExtensionContext;
}
async function select(api: ReturnType<typeof activate>) {
  await editor.commands.executeCommand("setuDevtool.refresh");
  await editor.commands.executeCommand(
    "setuDevtool.select",
    api.projectIds()[0],
  );
}

test("cleanup status runs its recovery command", () => {
  assert.equal(statusCommand("Cleanup required"), "setuDevtool.recheckCleanup");
  assert.equal(statusCommand("Live"), "setuDevtool.stop");
});

test("native launch confirms full workspace scope, ignores workspace executable overrides and stops on removal", async () => {
  const fixture = await preparedProject(true),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  try {
    await select(api);
    editor.state.confirmation = "Launch";
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.ok(editor.state.details.at(-1)?.includes("api, worker"));
    await editor.commands.executeCommand("setuDevtool.sample");
    assert.ok(api.rows().includes("api"));
    await editor.commands.executeCommand("setuDevtool.select", "invalid");
    await editor.commands.executeCommand("setuDevtool.clear");
    editor.workspace.workspaceFolders = [
      { uri: { scheme: "file", fsPath: join(fixture.root, "missing") } },
      { uri: { scheme: "file", fsPath: fixture.root } },
    ];
    editor.workspaceChanged.fire();
    await delay(40);
    editor.workspace.workspaceFolders = [];
    editor.workspaceChanged.fire();
    await delay(200);
    await editor.commands.executeCommand("setuDevtool.stop");
    await editor.commands.executeCommand("setuDevtool.recheckCleanup");
    assert.equal(editor.state.errors.length, 0);
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    await rm(fixture.root, { recursive: true, force: true });
  }
});
test("standalone confirmation cancels, detects changed recipes and requires an explicitly chosen port", async () => {
  const fixture = await preparedProject(),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  const previous = process.env.PORT;
  process.env.PORT = String(fixture.appPort);
  try {
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.ok(editor.state.errors.length > 0);
    editor.state.errors = [];
    await select(api);
    editor.state.input = undefined;
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.ok(editor.state.inputCheck?.("bad"));
    assert.ok(editor.state.inputCheck?.("1"));
    assert.ok(editor.state.inputCheck?.("65536"));
    assert.equal(editor.state.inputCheck?.("4919"), undefined);
    editor.state.input = String(fixture.port);
    editor.state.confirmation = undefined;
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.equal(editor.state.errors.length, 0);
    // A wrong port, and an entry another release wrote, each say so.
    editor.state.input = String(fixture.port + 1);
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.match(
      editor.state.errors.at(-1) ?? "",
      new RegExp(`main\\.dev\\.ts uses diagnostics port ${fixture.port}, not`),
    );
    editor.state.input = String(fixture.port);
    const entry = join(fixture.root, "main.dev.ts"),
      entryText = await readFile(entry, "utf8");
    await writeFile(entry, entryText.replace("cli@0.14.1", "cli@0.12.0"));
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.match(
      editor.state.errors.at(-1) ?? "",
      /^Not launched: main\.dev\.ts is not what Setu-TS 0\.14\.1 generates/,
    );
    await writeFile(entry, entryText);
    editor.state.errors = [];
    const path = join(fixture.root, "deno.json"),
      text = await readFile(path, "utf8");
    editor.state.confirmation = "Launch";
    editor.state.onConfirm = () => writeFile(path, text + " ");
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.equal(editor.state.errors.length, 1);
    // Nothing generated differs here, so the general advice stands.
    assert.match(editor.state.errors[0] ?? "", /setuDevtool\.denoPath/);
    await writeFile(path, text);
    editor.state.onConfirm = async () => {};
    editor.state.errors = [];
    await editor.commands.executeCommand("setuDevtool.launch");
    await editor.commands.executeCommand("setuDevtool.clear");
    await editor.commands.executeCommand("setuDevtool.stop");
    assert.equal(editor.state.errors.length, 0);
    editor.state.onConfirm = async () => {
      editor.workspace.isTrusted = false;
    };
    await editor.commands.executeCommand("setuDevtool.launch");
    editor.workspace.isTrusted = true;
    editor.state.onConfirm = async () => {};
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    if (previous === undefined) delete process.env.PORT;
    else process.env.PORT = previous;
    editor.workspace.isTrusted = true;
    editor.state.onConfirm = async () => {};
    await rm(fixture.root, { recursive: true, force: true });
  }
});
test("editor discovery and direct commands refuse unsupported contexts, samples stay explicit", async () => {
  const fixture = await preparedProject(true),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  try {
    editor.workspace.isTrusted = false;
    for (const name of ["refresh", "launch", "select", "sample"])
      await editor.commands.executeCommand("setuDevtool." + name);
    assert.equal(api.projectIds().length, 0);
    editor.workspace.isTrusted = true;
    editor.env.remoteName = "ssh";
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.equal(api.projectIds().length, 0);
    editor.env.remoteName = undefined;
    await select(api);
    await editor.commands.executeCommand("setuDevtool.select");
    assert.ok(api.selected());
    editor.state.pick = false;
    await editor.commands.executeCommand("setuDevtool.select");
    editor.state.pick = true;
    await editor.commands.executeCommand("setuDevtool.sample");
    assert.match(api.rows()[0]!, /SAMPLE/);
    editor.fileChanged.fire();
    editor.visibility.fire({ visible: true });
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.ok(api.rows().includes("api"));
    editor.fileChanged.fire();
    editor.fileChanged.fire();
    await delay(300);
    editor.visibility.fire({ visible: false });
    editor.visibility.fire({ visible: true });
    await delay(40);
    editor.workspace.workspaceFolders = [];
    editor.workspaceChanged.fire();
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.equal(api.projectIds().length, 0);
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    editor.fileChanged.fire();
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("discovery failures, lost trust during scan, and missing tasks clear native rows safely", async () => {
  const fixture = await preparedProject(true),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  try {
    editor.state.watchError = true;
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.match(api.rows()[0]!, /failed/);
    editor.state.watchError = false;
    const refreshing = editor.commands.executeCommand("setuDevtool.refresh");
    editor.workspace.isTrusted = false;
    await refreshing;
    assert.equal(api.projectIds().length, 0);
    editor.workspace.isTrusted = true;
    await writeFile(
      join(fixture.root, "apps/api/deno.json"),
      JSON.stringify({ tasks: {} }),
    );
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.ok(api.projectIds().length);
    const pending = editor.commands.executeCommand("setuDevtool.select");
    editor.workspace.isTrusted = false;
    await pending;
    assert.equal(api.selected(), undefined);
    editor.workspace.isTrusted = true;
    editor.fileChanged.fire();
    editor.workspaceChanged.fire();
    await delay(20);
    editor.fileChanged.fire();
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
  } finally {
    editor.workspace.isTrusted = true;
    editor.state.watchError = false;
    await deactivate();
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("production activation in an empty window exposes no sample command or project", async () => {
  const ctx = { ...context(), extensionMode: editor.ExtensionMode.Production };
  const previous = editor.workspace.workspaceFolders;
  Reflect.deleteProperty(editor.workspace, "workspaceFolders");
  const api = activate(ctx);
  try {
    assert.equal(
      (await editor.commands.getCommands()).includes("setuDevtool.sample"),
      false,
    );
    await editor.commands.executeCommand("setuDevtool.refresh");
    await editor.commands.executeCommand("setuDevtool.select", {});
    await editor.commands.executeCommand("setuDevtool.select");
    editor.workspaceChanged.fire();
    assert.equal(api.projectIds().length, 0);
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    editor.workspace.workspaceFolders = previous;
  }
});
test("a Node project launches with the verified node and npm named in the confirmation", async () => {
  const fixture = await preparedNodeProject(),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  const previous = process.env.PORT;
  process.env.PORT = String(fixture.appPort);
  try {
    editor.state.errors = [];
    await select(api);
    editor.state.input = String(fixture.port);
    editor.state.confirmation = "Launch";
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.match(editor.state.details.at(-1) ?? "", /\nNode: \S+ \(npm 11\./);
    assert.deepEqual(editor.state.errors, []);
    await editor.commands.executeCommand("setuDevtool.stop");
    // Without an installed tsx the launch is refused with the Node guidance.
    await rm(join(fixture.root, "node_modules/tsx"), { recursive: true });
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.match(editor.state.errors.at(-1) ?? "", /setuDevtool\.nodePath/);
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    if (previous === undefined) delete process.env.PORT;
    else process.env.PORT = previous;
    editor.state.errors = [];
    await rm(fixture.root, { recursive: true, force: true });
  }
});
test("a selected Node project that becomes a Deno project before launch is refused", async () => {
  const fixture = await preparedNodeProject(),
    ctx = context();
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  const api = activate(ctx);
  try {
    editor.state.errors = [];
    await select(api);
    // A catalog-valid Deno project now: discovery would call it Deno.
    await writeFile(
      join(fixture.root, "deno.json"),
      JSON.stringify({
        imports: { "@setu-ts/kernel": "npm:@setu-ts/kernel@0.0.0" },
        tasks: { dev: recipes.tasks[0] },
      }),
    );
    await writeFile(
      join(fixture.root, "main.dev.ts"),
      recipes.standalone[0]!.replace("port: 49191,", `port: ${fixture.port},`),
    );
    editor.state.input = String(fixture.port);
    editor.state.confirmation = "Launch";
    const details = editor.state.details.length;
    await editor.commands.executeCommand("setuDevtool.launch");
    // Refused before the confirmation: no launch scope was ever shown.
    assert.equal(editor.state.details.length, details);
    assert.equal(editor.state.errors.length, 1);
  } finally {
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    editor.state.errors = [];
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("Workspace Trust off is refused; a change applies only after an editor restart, not an extension-host restart; turning it off stops a live session", async () => {
  const fixture = await preparedProject(true);
  editor.workspace.workspaceFolders = [
    { uri: { scheme: "file", fsPath: fixture.root } },
  ];
  // The extension's global state outlives extension-host restarts.
  const memento = new Map<string, unknown>();
  let ctx = context(memento);
  let api: ReturnType<typeof activate>;
  // Stop the extension host and start a new one in the same editor run.
  const restartHost = (late = true) => {
    for (const d of ctx.subscriptions) d.dispose();
    run.self += late ? 6000 : 0;
    ctx = context(memento);
    api = activate(ctx);
  };
  // Restart the editor: a new main process, and a host that starts with it.
  const restartEditor = () => {
    for (const d of ctx.subscriptions) d.dispose();
    run.main += 10_000;
    run.self = run.main + 100;
    ctx = context(memento);
    api = activate(ctx);
  };
  const refused = async (pattern: RegExp) => {
    const asked = editor.state.details.length;
    await editor.commands.executeCommand("setuDevtool.refresh");
    assert.equal(api.projectIds().length, 0);
    assert.match(api.rows()[0] ?? "", pattern);
    await editor.commands.executeCommand("setuDevtool.select", "x");
    await editor.commands.executeCommand("setuDevtool.launch");
    assert.equal(editor.state.details.length, asked, "no launch modal");
  };
  // The editor starts with trust off (Cursor's default).
  editor.state.trustEnabled = false;
  api = activate(ctx);
  try {
    await refused(/Turn on Workspace Trust/);
    // Review R1: turned on without the restart the editor asks for, the
    // editor still treats every folder as trusted, so nothing may run.
    editor.setTrustEnabled(true);
    assert.match(api.rows()[0] ?? "", /Restart the editor/);
    await refused(/Restart the editor to apply/);
    // Review S1, scenario B: Developer: Restart Extension Host is not a
    // restart of the editor.
    await deactivate();
    restartHost();
    await refused(/Restart the editor to apply/);
    // Review S1, scenario A: changed while no extension host could see it.
    restartEditor();
    editor.state.trustEnabled = false;
    await refused(/Restart the editor to apply/);
    // Only the run's start counts: a later activation without a record is
    // not trusted to see the start (installed or enabled mid-run).
    editor.state.trustEnabled = true;
    memento.clear();
    restartHost();
    await refused(/this extension was not active when it started/);
    restartHost(false);
    run.uptime = 60;
    restartHost(false);
    run.uptime = 1;
    await refused(/this extension was not active when it started/);
    // A value that is not exactly true is not enforcement either.
    editor.state.trustEnabled = "true";
    restartEditor();
    await refused(/Turn on Workspace Trust/);
    // After a restart of the editor with trust on, it works, and keeps
    // working across an extension-host restart.
    editor.state.trustEnabled = true;
    restartEditor();
    restartHost();
    const status = editor.statusItems.at(-1)!;
    await select(api);
    assert.ok(api.projectIds().length > 0);
    editor.state.confirmation = "Launch";
    await editor.commands.executeCommand("setuDevtool.launch");
    for (let i = 0; i < 100 && status.text !== "Setu: Live"; i++)
      await delay(50);
    assert.equal(status.text, "Setu: Live");
    // Another setting changing leaves the session alone.
    editor.configurationChanged.fire({ affectsConfiguration: () => false });
    assert.equal(status.text, "Setu: Live");
    // Off while Live: the session stops and the list is cleared; turning it
    // back on still waits for a restart of the editor.
    editor.setTrustEnabled(false);
    // Idle only: Stopping and Cleanup required both mean it still runs.
    const text = (): string => status.text;
    for (let i = 0; i < 100 && text() !== "Setu: Idle"; i++) await delay(50);
    assert.equal(text(), "Setu: Idle");
    assert.equal(api.projectIds().length, 0);
    assert.equal(api.selected(), undefined);
    editor.setTrustEnabled(true);
    await refused(/Restart the editor to apply/);
    await deactivate();
    restartHost();
    await refused(/Restart the editor to apply/);
  } finally {
    editor.state.trustEnabled = true;
    editor.state.confirmation = undefined;
    run.uptime = 1;
    await deactivate();
    for (const d of ctx.subscriptions) d.dispose();
    await rm(fixture.root, { recursive: true, force: true });
  }
});
