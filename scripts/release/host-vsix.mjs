// Installed-editor orchestration (plans/d04-release.md, "Installed-editor
// driver and context matrix"). Installs the audited VSIX into a fresh
// extensions directory with the editor's own CLI, verifies the installed copy
// against the archive entry hashes, then starts the editor on a fresh profile
// with neither --extensionDevelopmentPath nor --extensionTestsPath: VS Code
// refuses modal dialogs in a test window, so the real Launch confirmation is
// reachable only in an ordinary one. The UI is driven from outside over the
// loopback Chrome debugging protocol. Only the virtual context loads one
// development extension, a read-only in-memory filesystem provider, because a
// virtual workspace needs a provider; it contributes nothing else.
import { spawn as spawnChild, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ID = "setu-ts.setu-ts-devtool";
export const VERSION = "0.0.2";
export const PRODUCTS = {
  // Code - OSS keeps Workspace Trust in application-shared storage, outside
  // the profile (by default the user's real ~/.vscode-oss-shared): each run
  // gets its own --shared-data-dir, so it never reads or writes the user's.
  "code-oss": { appName: "Code - OSS", args: [], sharedData: true },
  // Cursor can reopen a profile in its Agents (Grok Build) window, and its
  // onboarding covers the editor window with a Grok Build sign-in screen.
  // Its own --classic opens the editor window, where extensions, the status
  // bar, notifications and the panel live; --skip-onboarding is the switch
  // its onboarding checks first. No account is used.
  // It also stays up after its last window closes (a profile without the
  // extension does the same, 2026-12-05).
  cursor: {
    appName: "Cursor",
    args: ["--classic", "--skip-onboarding"],
    keepsRunning: true,
    sharedData: false,
  },
};
export const CONTEXTS = ["trusted", "restricted", "virtual", "trust-off"];
/** The virtual-workspace scheme the provider extension serves. */
export const VIRTUAL_SCHEME = "setu-memfs";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

/** `<editor> --version`: version, commit and architecture lines. */
export function parseVersion(text) {
  const [version, commit, arch] = text
    .trim()
    .split("\n")
    .map((line) => line.trim());
  if (
    !/^\d+\.\d+\.\d+$/.test(version ?? "") ||
    !/^[0-9a-f]{40}$/.test(commit ?? "") ||
    !arch
  )
    throw new Error(
      `Unrecognized editor version output: ${JSON.stringify(text.slice(0, 200))}`,
    );
  return { version, commit, arch };
}

/** The editor build: its resolved executable, version and package owner. */
export async function editorIdentity(executable, run = spawnSync) {
  const resolved = await realpath(executable);
  const result = run(executable, ["--version"], {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (result.status !== 0) throw new Error(`${executable} --version failed`);
  const owner = run("pacman", ["-Qo", resolved], {
    encoding: "utf8",
    timeout: 60_000,
  });
  return {
    executable,
    resolved,
    ...parseVersion(result.stdout),
    package:
      owner.status === 0
        ? owner.stdout.trim().split(" ").slice(-2).join(" ")
        : null,
  };
}

/** Two executables reporting one build count once (plan: identical builds). */
export const buildKey = (identity) => `${identity.version}+${identity.commit}`;

/** A fresh profile: no telemetry, updates, extension checks or trust prompt. */
export function profileSettings(context) {
  return {
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "update.showReleaseNotes": false,
    "extensions.autoCheckUpdates": false,
    "extensions.autoUpdate": false,
    "extensions.ignoreRecommendations": true,
    "workbench.startupEditor": "none",
    "workbench.enableExperiments": false,
    "workbench.tips.enabled": false,
    "chat.disableAIFeatures": true,
    // Custom dialogs render in the workbench DOM, so the driver can read the
    // modal launch scope and click its real Launch button.
    "window.dialogStyle": "custom",
    "window.restoreWindows": "none",
    // Workspace Trust on, as the product requires (Cursor ships it off);
    // only the trust-off refusal row turns it off.
    "security.workspace.trust.enabled": context !== "trust-off",
    "security.workspace.trust.startupPrompt": "never",
    "security.workspace.trust.emptyWindow": false,
  };
}

/**
 * Records `folder` as trusted for a run, as the editor does when a user
 * clicks Trust: `content.trust.model.key` in the store that product reads,
 * Code - OSS's shared storage (`<shared>/sharedStorage/state.vscdb`) or
 * Cursor's application storage (`<user>/User/globalStorage/state.vscdb`).
 * A fresh, isolated run trusts nothing until then.
 */
export async function seedTrust(dirs, folder, { shared = false } = {}) {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = shared
    ? join(dirs.shared, "sharedStorage")
    : join(dirs.user, "User/globalStorage");
  await mkdir(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "state.vscdb"));
  try {
    db.exec(
      "CREATE TABLE IF NOT EXISTS ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)",
    );
    db.prepare("INSERT INTO ItemTable (key, value) VALUES (?, ?)").run(
      "content.trust.model.key",
      JSON.stringify({
        uriTrustInfo: [
          { uri: { $mid: 1, scheme: "file", path: folder }, trusted: true },
        ],
      }),
    );
  } finally {
    db.close();
  }
}

/** Deno's cache as Deno resolves it, from the harness's own environment. */
export function denoCache(env = process.env, home = homedir()) {
  return (
    env.DENO_DIR ?? join(env.XDG_CACHE_HOME ?? join(home, ".cache"), "deno")
  );
}

/** The editor's arguments for one context; never --disable-extensions. */
export function editorArgs({
  context,
  dirs,
  cdpPort,
  workspace,
  productArgs = [],
  sharedData = false,
}) {
  return [
    ...productArgs,
    ...(sharedData ? ["--shared-data-dir", dirs.shared] : []),
    "--new-window",
    "--wait",
    "--skip-welcome",
    "--skip-release-notes",
    "--user-data-dir",
    dirs.user,
    "--extensions-dir",
    dirs.extensions,
    `--remote-debugging-address=127.0.0.1`,
    `--remote-debugging-port=${cdpPort}`,
    ...(context === "virtual"
      ? [
          `--extensionDevelopmentPath=${dirs.provider}`,
          `--folder-uri=${VIRTUAL_SCHEME}:/workspace`,
        ]
      : [workspace]),
  ];
}

/** The editor's environment: no inherited editor IPC or proxy; the run marker. */
export function editorEnvironment(base, extra) {
  const env = {};
  for (const [key, value] of Object.entries(base))
    if (
      value !== undefined &&
      !key.startsWith("VSCODE_") &&
      key !== "ELECTRON_RUN_AS_NODE" &&
      !/^(?:https?|all|no)_proxy$/i.test(key)
    )
      env[key] = value;
  return { ...env, ...extra };
}

/**
 * The installed copy is the audited archive: exactly the product directory,
 * every `extension/` entry byte-identical, and package.json equal apart from
 * the `__metadata` the editor adds.
 */
export async function verifyInstalled(extensionsDir, entries) {
  const names = (await readdir(extensionsDir)).filter(
    (name) => name !== "extensions.json" && name !== ".obsolete",
  );
  if (JSON.stringify(names) !== JSON.stringify([`${ID}-${VERSION}`]))
    throw new Error(
      `The extensions directory holds ${names.join(", ") || "nothing"}`,
    );
  const dir = join(extensionsDir, names[0]);
  const expected = new Map(
    entries
      .filter(({ name }) => name.startsWith("extension/"))
      .map(({ name, sha256: hash }) => [name.slice("extension/".length), hash]),
  );
  const manifest = entries.find(
    ({ name }) => name === "extension.vsixmanifest",
  );
  if (manifest) expected.set(".vsixmanifest", manifest.sha256);
  const found = [];
  const walk = async (at) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (!entry.isFile())
        throw new Error(`${relative(dir, path)} is not a regular file`);
      else found.push(relative(dir, path).split(sep).join("/"));
    }
  };
  await walk(dir);
  if (
    JSON.stringify(found.sort()) !== JSON.stringify([...expected.keys()].sort())
  )
    throw new Error(
      `Installed files differ from the archive: ${found.join(", ")}`,
    );
  for (const path of found) {
    const data = await readFile(join(dir, path));
    if (path === "package.json") {
      const { __metadata: _, ...installed } = JSON.parse(data.toString("utf8"));
      const original = JSON.parse(entries.packageJson ?? "null");
      if (
        original !== null &&
        JSON.stringify(installed) !== JSON.stringify(original)
      )
        throw new Error(
          "The installed package.json differs beyond the editor's metadata",
        );
    } else if (sha256(data) !== expected.get(path))
      throw new Error(`Installed ${path} differs from the archive`);
  }
  return dir;
}

/** The virtual context's provider-only development extension. */
export async function writeProvider(dir) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      name: "setu-ts-devtool-virtual-provider",
      publisher: "setu-ts-test",
      version: "0.0.0",
      private: true,
      engines: { vscode: "^1.138.0" },
      main: "./provider.cjs",
      activationEvents: [`onFileSystem:${VIRTUAL_SCHEME}`],
      capabilities: {
        untrustedWorkspaces: { supported: true },
        virtualWorkspaces: true,
      },
    }),
  );
  // A bounded in-memory workspace for the virtual context: one directory with
  // a Setu-TS manifest, so a product that ignored the gate would find it.
  await writeFile(
    join(dir, "provider.cjs"),
    `const vscode = require("vscode");
const files = new Map([["/workspace/setu.workspace.json", Buffer.from('{"version":2,"basePort":43100,"members":[]}')]]);
const dirs = new Set(["/", "/workspace"]);
exports.activate = (context) => {
  const stat = (path) => dirs.has(path)
    ? { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 }
    : files.has(path) ? { type: vscode.FileType.File, ctime: 0, mtime: 0, size: files.get(path).length }
    : (() => { throw vscode.FileSystemError.FileNotFound(path); })();
  context.subscriptions.push(vscode.workspace.registerFileSystemProvider(${JSON.stringify(VIRTUAL_SCHEME)}, {
    onDidChangeFile: new vscode.EventEmitter().event,
    watch: () => ({ dispose() {} }),
    stat: (uri) => stat(uri.path),
    readDirectory: (uri) => [...files.keys(), ...dirs].filter((p) => p !== uri.path && p.startsWith(uri.path === "/" ? "/" : uri.path + "/") && !p.slice(uri.path.length + 1).includes("/")).map((p) => [p.split("/").pop(), dirs.has(p) ? vscode.FileType.Directory : vscode.FileType.File]),
    readFile: (uri) => { stat(uri.path); return files.get(uri.path); },
    writeFile: () => { throw vscode.FileSystemError.NoPermissions(); },
    createDirectory: () => { throw vscode.FileSystemError.NoPermissions(); },
    delete: () => { throw vscode.FileSystemError.NoPermissions(); },
    rename: () => { throw vscode.FileSystemError.NoPermissions(); },
  }, { isReadonly: true }));
};
`,
  );
}

/**
 * Editor processes of one run: an Electron executable whose arguments name
 * that run's own profile directory. VS Code's CLI starts Electron with a
 * filtered environment and in a new session, so neither an environment marker
 * nor a process-group signal reaches it; the fresh profile path is unique.
 */
export async function editorProcesses(userDir, proc = "/proc", binaries = []) {
  const found = [];
  for (const name of await readdir(proc).catch(() => [])) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    const exe = await readlinkSafe(join(proc, name, "exe"));
    if (exe === null || !(ELECTRON.test(exe) || binaries.includes(exe)))
      continue;
    // Chromium rewrites a child's arguments into one space-separated title.
    const args = (
      await readFile(join(proc, name, "cmdline")).catch(() => Buffer.alloc(0))
    ).toString("utf8");
    if (profileArgument(userDir).test(args)) found.push(Number(name));
  }
  // The Electron main process rewrites its own arguments and drops their
  // values, so it is found as the Electron parent of a matched child.
  for (const pid of [...found]) {
    const stat = await readFile(join(proc, String(pid), "stat"), "utf8").catch(
      () => "",
    );
    const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    if (parent > 1 && !found.includes(parent)) {
      const exe = await readlinkSafe(join(proc, String(parent), "exe"));
      if (
        exe !== null &&
        (/\/electron[^/]*\/electron$/.test(exe) || binaries.includes(exe))
      )
        found.push(parent);
    }
  }
  return found;
}

/** An Electron runtime shared by distribution builds such as Arch's Code - OSS. */
const ELECTRON = /\/electron[^/]*\/(?:electron|chrome_crashpad_handler)$/;

/**
 * The binaries a product's editor processes run (review F1): the executable
 * itself when it is a native program (Microsoft VS Code's `code`), with the
 * crash handler beside it. A launcher script contributes nothing; its Electron
 * is matched by ELECTRON.
 */
export async function editorBinaries(executable) {
  const resolved = await realpath(executable);
  const head = await readFile(resolved).then(
    (data) => data.subarray(0, 4),
    () => Buffer.alloc(0),
  );
  if (!head.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return [];
  return [resolved, join(dirname(resolved), "chrome_crashpad_handler")];
}

/** The run's profile argument, bounded by whitespace, NUL or the end. */
export function profileArgument(userDir) {
  const escaped = userDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?:^|[\\s\\0])--(?:user-data-dir=|database=)${escaped}(?:/[^\\s\\0]*)?(?=[\\s\\0]|$)`,
  );
}

async function readlinkSafe(path) {
  const { readlink } = await import("node:fs/promises");
  return readlink(path).catch(() => null);
}

/**
 * Signals each owned process, then any survivor with SIGKILL. A process once
 * found stays owned while it lives: an Electron main is found only through
 * its children, so it must not drop out of the set when they exit first.
 */
export async function stopOwned(
  find,
  {
    kill = process.kill,
    graceMs = 5000,
    startOf = async (pid) => (await processRecord(pid))?.startTime ?? null,
  } = {},
) {
  // pid → start time when first found: a reused pid is never signalled
  // (review F10).
  const owned = new Map();
  const alive = async (pid) => {
    try {
      kill(pid, 0);
    } catch {
      return false;
    }
    return (await startOf(pid)) === owned.get(pid);
  };
  const current = async () => {
    for (const pid of await find())
      if (!owned.has(pid)) owned.set(pid, await startOf(pid));
    const live = [];
    for (const pid of owned.keys()) if (await alive(pid)) live.push(pid);
    return live;
  };
  const signal = (pids, sig) => {
    for (const pid of pids)
      try {
        kill(pid, sig);
      } catch {
        /* already gone */
      }
  };
  signal(await current(), "SIGTERM");
  const started = Date.now();
  let left = await current();
  while (left.length && Date.now() - started < graceMs) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    left = await current();
  }
  signal(left, "SIGKILL");
  await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  return await current();
}

/**
 * Starts the editor CLI in its own process group. `stop()` signals that
 * group; the caller stops the editor itself with stopOwned().
 */
export function startEditor(executable, args, env, spawn = spawnChild) {
  const child = spawn(executable, args, {
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const keep = (chunk) => {
    log = (log + chunk).slice(-64 * 1024);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let exited = false;
  const exit = new Promise((resolveExit) => {
    child.on("error", (error) => {
      exited = true;
      resolveExit({ code: null, signal: null, error: error.message });
    });
    child.on("exit", (code, signal) => {
      exited = true;
      resolveExit({ code, signal });
    });
  });
  return {
    pid: child.pid,
    exit,
    exited: () => exited,
    log: () => log,
    stop(signal = "SIGTERM") {
      if (exited || child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        /* the group is already gone */
      }
    },
  };
}

/** Fresh directories for one run, under the evidence root's scratch. */
export async function freshDirectories(scratch) {
  await rm(scratch, { recursive: true, force: true });
  const dirs = {
    scratch,
    user: join(scratch, "user"),
    extensions: join(scratch, "extensions"),
    provider: join(scratch, "provider"),
    shared: join(scratch, "shared"),
    home: join(scratch, "home"),
  };
  for (const dir of Object.values(dirs)) await mkdir(dir, { recursive: true });
  return dirs;
}

/** Installs with the editor's own CLI into the fresh directories. */
export function installVsix(executable, vsix, dirs, env, run = spawnSync) {
  const result = run(
    executable,
    [
      "--install-extension",
      vsix,
      "--force",
      "--extensions-dir",
      dirs.extensions,
      "--user-data-dir",
      dirs.user,
    ],
    { env, encoding: "utf8", timeout: 120_000 },
  );
  if (result.status !== 0)
    throw new Error(
      `Installing the VSIX failed: ${String(result.stderr ?? "").slice(-1000)}`,
    );
}

/** The archive's entry hashes and package.json, as the auditor recorded them. */
export async function archiveEntries(vsix, readEntries) {
  const entries = await readEntries(await readFile(vsix));
  const list = [...entries].map(([name, data]) => ({
    name,
    sha256: sha256(data),
  }));
  list.packageJson = entries.get("extension/package.json")?.toString("utf8");
  return list;
}

/**
 * One installed run: fresh profile (or the previous session's, for the
 * restart check), install, verify, start the editor and drive it. The driver
 * closes the window itself; the run then waits for the CLI and stops any
 * editor process of this run that outlived it.
 */
export async function hostRun({
  executable,
  vsix,
  context,
  workspace,
  scratch,
  cdpPort,
  extraEnv = {},
  productArgs = [],
  sharedData = false,
  drive,
  readEntries,
  timeoutMs = 600_000,
  reuse = null,
  wrap = (command, args) => [command, args],
  io = {},
  waits = { exitMs: 60_000, settleMs: 15_000, pollMs: 250 },
}) {
  const ops = {
    installVsix,
    startEditor,
    editorProcesses,
    stopOwned,
    verifyInstalled,
    archiveEntries,
    writeProvider,
    ...io,
  };
  const dirs = reuse ?? (await freshDirectories(scratch));
  // A run on a trusted folder (trusted, egress, crash, stress, the restricted
  // control) has it trusted, as its user would have; the refusal contexts
  // do not.
  if (workspace && !["restricted", "virtual", "trust-off"].includes(context))
    await (ops.seedTrust ?? seedTrust)(dirs, workspace, {
      shared: sharedData,
    });
  // Each run has its own HOME (review R3): Cursor keeps ~/.cursor whatever
  // the profile, and both editors read ~/.<product>/argv.json. Deno's cache
  // stays the real one the fixtures were prepared into, so the application
  // runs as it would for the user.
  const env = editorEnvironment(process.env, {
    HOME: dirs.home ?? join(dirs.scratch, "home"),
    DENO_DIR: denoCache(),
    ...extraEnv,
  });
  await mkdir(env.HOME, { recursive: true });
  if (!reuse) {
    await mkdir(join(dirs.user, "User"), { recursive: true });
    await writeFile(
      join(dirs.user, "User/settings.json"),
      JSON.stringify(profileSettings(context), null, 2),
    );
    // The editor CLI's install runs outside any trace, so it gets no proxy
    // variables: its own proxy connection would reach the egress canary
    // unattributed. Every canary hit then comes from the traced editor.
    ops.installVsix(executable, vsix, dirs, editorEnvironment(env, {}));
  }
  const installed = await realpath(
    await ops.verifyInstalled(
      dirs.extensions,
      await ops.archiveEntries(vsix, readEntries),
    ),
  );
  if (context === "virtual") await ops.writeProvider(dirs.provider);
  const [command, args] = wrap(
    executable,
    editorArgs({ context, dirs, cdpPort, workspace, productArgs, sharedData }),
  );
  const binaries = await (ops.editorBinaries ?? editorBinaries)(executable);
  const owned = () => ops.editorProcesses(dirs.user, "/proc", binaries);
  if ((await owned()).length)
    throw new Error("An editor already runs on this profile");
  const editor = ops.startEditor(command, args, env);
  const timer = setTimeout(() => {
    editor.stop("SIGKILL");
    void ops.stopOwned(owned);
  }, timeoutMs);
  const startedAt = new Date().toISOString();
  try {
    const driven = await drive({
      dirs,
      editor,
      cdpPort,
      installed,
      owned,
      workspace,
    });
    const exit = await Promise.race([
      editor.exit,
      new Promise((resolveExit) =>
        setTimeout(
          () => resolveExit({ code: null, signal: "timeout" }),
          waits.exitMs,
        ),
      ),
    ]);
    // Electron finishes shutting down after its window closes; give it a
    // bounded moment before anything left counts as a survivor.
    let survivors = await owned();
    for (
      let waited = 0;
      survivors.length && waited < waits.settleMs;
      waited += waits.pollMs
    ) {
      await new Promise((resolveWait) => setTimeout(resolveWait, waits.pollMs));
      survivors = await owned();
    }
    // What survived, by command line, and whether an extension host (which
    // could still run the product) is among them.
    const record = ops.processRecord ?? processRecord;
    const host = await (ops.extensionHost ?? extensionHost)(survivors);
    const survivorRecords = (
      await Promise.all(
        survivors.map(async (pid) => {
          const found = await record(pid);
          return found
            ? {
                pid,
                command: found.cmdline.slice(0, 160),
                extensionHost: host?.pid === pid,
              }
            : null;
        }),
      )
    ).filter(Boolean);
    return {
      startedAt,
      endedAt: new Date().toISOString(),
      driven,
      exit,
      survivors,
      survivorRecords,
      installed,
      dirs,
    };
  } catch (error) {
    error.editorLog = editor.log();
    throw error;
  } finally {
    clearTimeout(timer);
    await ops.stopOwned(owned);
    editor.stop("SIGKILL");
  }
}

/**
 * Readies a prepared fixture for a launch: its lock must still hash to what
 * published preparation recorded, and a Node fixture's node_modules is
 * restored from that lock with npm ci (scripts off, the launch's npm
 * environment). A changed lock refuses before anything resolves.
 */
export async function restoreFixture(
  fixtures,
  provenance,
  name,
  env,
  run = spawnSync,
) {
  const record = provenance.fixtures?.find((fixture) => fixture.name === name);
  if (!record) throw new Error(`Published provenance has no fixture ${name}`);
  const dir = join(fixtures, name);
  if (sha256(await readFile(join(dir, record.lock))) !== record.lockSha256)
    throw new Error(
      `${name}'s ${record.lock} no longer matches published provenance`,
    );
  if (record.runtime === "node") {
    const result = run(
      "npm",
      ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      {
        cwd: dir,
        env,
        encoding: "utf8",
        timeout: 600_000,
      },
    );
    if (result.status !== 0)
      throw new Error(
        `npm ci failed in ${name}: ${String(result.stderr ?? "").slice(-1000)}`,
      );
  }
  return dir;
}

/** True when nothing accepts connections on a loopback port. */
export async function portClosed(port, connect) {
  const { createConnection } = await import("node:net");
  return new Promise((resolveClosed) => {
    const socket = (connect ?? createConnection)({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolveClosed(false);
    });
    socket.once("error", () => resolveClosed(true));
  });
}

/** Live processes whose working directory lies under `dir` (Linux /proc). */
export async function processesUnder(dir, proc = "/proc") {
  const found = [];
  for (const name of await readdir(proc).catch(() => [])) {
    if (!/^\d+$/.test(name)) continue;
    const cwd = await realpath(join(proc, name, "cwd")).catch(() => null);
    if (cwd !== null && (cwd === dir || cwd.startsWith(dir + sep)))
      found.push(Number(name));
  }
  return found;
}

/**
 * The running editor's identity from its own processes: the Electron binary
 * and the app path a renderer names, whose product.json gives the product
 * name, version and commit.
 */
export async function editorRuntime(pids, run = spawnSync, proc = "/proc") {
  let exe = null;
  let appPath = null;
  for (const pid of pids) {
    exe ??= await readlinkSafe(join(proc, String(pid), "exe"));
    const args = (
      await readFile(join(proc, String(pid), "cmdline")).catch(() =>
        Buffer.alloc(0),
      )
    ).toString("utf8");
    appPath ??= /--app-path=(\S+)/.exec(args)?.[1] ?? null;
    // A main process that keeps its argv (Cursor) names its entry script;
    // its directory is the app when it holds a product.json. Renderers that
    // keep the zygote's command line carry no --app-path.
    const entry = args.split("\0")[1] ?? "";
    if (
      appPath === null &&
      isAbsolute(entry) &&
      /\.(?:c|m)?js$/.test(entry) &&
      (await readJson(join(dirname(entry), "product.json")).catch(() => null))
    )
      appPath = dirname(entry);
  }
  if (exe === null || appPath === null)
    throw new Error("The editor's runtime could not be identified");
  const product = await readJson(join(appPath, "product.json"));
  // Under ELECTRON_RUN_AS_NODE, --version prints Node's; ask for Electron's.
  const electron = run(exe, ["-p", "process.versions.electron"], {
    encoding: "utf8",
    env: { ELECTRON_RUN_AS_NODE: "1", PATH: "" },
    timeout: 30_000,
  });
  const node = run(exe, ["-p", "process.versions.node"], {
    encoding: "utf8",
    env: { ELECTRON_RUN_AS_NODE: "1", PATH: "" },
    timeout: 30_000,
  });
  return {
    appName: product.nameLong,
    version: product.version,
    // A fork's own version is not its VS Code base (Cursor 3.32 is 1.147).
    vscodeVersion: product.vscodeVersion ?? product.version,
    // Hosts the editor opens without its "open external website?" dialog.
    trustedLinkDomains: product.linkProtectionTrustedDomains ?? [],
    commit: product.commit ?? null,
    electronBinary: exe,
    electron: String(electron.stdout ?? "").trim() || null,
    node: String(node.stdout ?? "").trim() || null,
  };
}

/** A fixture's launch expectations, from the product's own discovery shape. */
export function fixtureExpectation(name, dir) {
  const workspace = name.endsWith("-ws");
  return {
    name,
    label: workspace ? "api" : name,
    member: workspace ? "api" : null,
    diagnosticsPort: 49191,
    workspace,
    expected: {
      directory: dir,
      starts: workspace ? "api, worker" : name,
      instrumented: workspace ? "api" : name,
      runtime: name.includes("node") ? "node" : "deno",
      port: 49191,
    },
  };
}

/** One evidence record, validated against the shared schema. */
export function hostEvidence({
  candidateSha256,
  provenance,
  sourceCommit,
  command,
  result,
  identity,
  context,
  startedAt,
  endedAt,
  detail,
  cleanup,
  validate,
  bounds = {},
}) {
  const record = {
    candidateSha256,
    releaseSetSha256: provenance.releaseSha256,
    sourceCommit,
    fixtureSha256: provenance.fixtureSha256 ?? null,
    command,
    exitStatus: result === "pass" ? 0 : 1,
    startedAt: startedAt.replace(/\.\d{3}Z$/, "Z"),
    endedAt: endedAt.replace(/\.\d{3}Z$/, "Z"),
    product: identity.product,
    versions: {
      editor: identity.version ?? null,
      node: identity.node ?? null,
      electron: identity.electron ?? null,
      os: `${process.platform} ${(spawnSync("uname", ["-r"], { encoding: "utf8" }).stdout ?? "").trim()}`,
      arch: process.arch,
    },
    context,
    bounds,
    cleanup,
    logs: [],
    result,
    detail,
  };
  const problems = validate(record);
  if (problems.length)
    throw new Error(`Invalid evidence: ${problems.join("; ")}`);
  return record;
}

/** Every process: pid, parent, command title and thread ids (Linux /proc). */
export async function procSnapshot(proc = "/proc") {
  const out = [];
  for (const name of await readdir(proc).catch(() => [])) {
    if (!/^\d+$/.test(name)) continue;
    const stat = await readFile(join(proc, name, "stat"), "utf8").catch(
      () => null,
    );
    if (stat === null) continue;
    const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    const cmdline = (
      await readFile(join(proc, name, "cmdline")).catch(() => Buffer.alloc(0))
    )
      .toString("utf8")
      .replace(/\0/g, " ");
    const tids = (await readdir(join(proc, name, "task")).catch(() => [])).map(
      Number,
    );
    out.push({ pid: Number(name), ppid, cmdline, tids });
  }
  return out;
}

/**
 * The extension host among the editor's processes: the one holding its own
 * exthost.log open. Returns its pid and thread ids.
 */
export async function extensionHost(pids, proc = "/proc") {
  const { readlink } = await import("node:fs/promises");
  for (const pid of pids) {
    for (const fd of await readdir(join(proc, String(pid), "fd")).catch(
      () => [],
    )) {
      const target = await readlink(join(proc, String(pid), "fd", fd)).catch(
        () => "",
      );
      if (target.endsWith("/exthost/exthost.log"))
        return {
          pid,
          tids: (
            await readdir(join(proc, String(pid), "task")).catch(() => [])
          ).map(Number),
        };
    }
  }
  return null;
}

/**
 * A process's identity for revalidation before any external signal: start
 * time and process group from stat, its command title and working directory.
 * Null when it no longer exists.
 */
export async function processRecord(pid, proc = "/proc") {
  const stat = await readFile(join(proc, String(pid), "stat"), "utf8").catch(
    () => null,
  );
  if (stat === null) return null;
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const cmdline = (
    await readFile(join(proc, String(pid), "cmdline")).catch(() =>
      Buffer.alloc(0),
    )
  )
    .toString("utf8")
    .replace(/\0/g, " ")
    .trim();
  const cwd = await realpath(join(proc, String(pid), "cwd")).catch(() => null);
  return {
    pid,
    ppid: Number(fields[1]),
    pgid: Number(fields[2]),
    startTime: fields[19],
    cmdline,
    cwd,
  };
}

/**
 * External cleanup after a crash: signals only recorded process groups whose
 * members still match their record and run under `root`. Any mismatch stops
 * cleanup for manual inspection. Returns what it signalled.
 */
export async function revalidatedCleanup(
  records,
  root,
  { read = processRecord, kill = process.kill, graceMs = 3000 } = {},
) {
  const live = [];
  for (const record of records) {
    const now = await read(record.pid);
    if (now === null) continue;
    if (
      now.startTime !== record.startTime ||
      now.pgid !== record.pgid ||
      now.cmdline !== record.cmdline ||
      now.cwd === null ||
      !(now.cwd === root || now.cwd.startsWith(root + sep))
    )
      throw new Error(
        `Process ${record.pid} no longer matches its record; stopping cleanup for manual inspection`,
      );
    live.push(now);
  }
  const groups = [...new Set(live.map((record) => record.pgid))];
  // Never the init group or this harness's own (review F10).
  const own = (await read(process.pid))?.pgid;
  for (const group of groups)
    if (!(group > 1) || group === own)
      throw new Error(`Refusing to signal process group ${group}`);
  for (const group of groups)
    try {
      kill(-group, "SIGTERM");
    } catch {
      /* already gone */
    }
  const started = Date.now();
  let left = live;
  while (left.length && Date.now() - started < graceMs) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    left = (
      await Promise.all(
        live.map(async (record) =>
          (await read(record.pid))?.startTime === record.startTime
            ? record
            : null,
        ),
      )
    ).filter(Boolean);
  }
  for (const group of [...new Set(left.map((record) => record.pgid))])
    try {
      kill(-group, "SIGKILL");
    } catch {
      /* already gone */
    }
  return { groups, killed: left.map((record) => record.pid) };
}

/**
 * Whether the product activated in a run: the editor records every activation
 * in the profile's extension-host log.
 */
export async function productActivated(userDir) {
  return (await productActivations(userDir)).length > 0;
}

/**
 * The events the product was activated by, from the profile's extension-host
 * logs: `*` when the editor started it (review S1), `onCommand` and the
 * like when something activated it later.
 */
export async function productActivations(userDir) {
  const logs = join(userDir, "logs");
  const events = [];
  const line = new RegExp(
    `_doActivateExtension ${ID.replaceAll(".", "\\.")}[, ][^\\n]*`,
    "g",
  );
  for (const session of await readdir(logs).catch(() => []))
    for (const window of await readdir(join(logs, session)).catch(() => [])) {
      const text = await readFile(
        join(logs, session, window, "exthost", "exthost.log"),
        "utf8",
      ).catch(() => "");
      for (const [found] of text.matchAll(line))
        events.push(/activationEvent: '([^']*)'/.exec(found)?.[1] ?? "");
    }
  return events;
}

/**
 * The process owning one end of a loopback TCP connection: /proc/net/tcp and
 * tcp6 give the socket inode for (local port, remote port), and each
 * process's fd table names its socket inodes. Null when no live process holds it.
 */
export async function socketOwner(localPort, remotePort, proc = "/proc") {
  const hex = (port) => port.toString(16).toUpperCase().padStart(4, "0");
  let inode = null;
  for (const table of ["net/tcp", "net/tcp6"]) {
    const text = await readFile(join(proc, table), "utf8").catch(() => "");
    for (const line of text.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10) continue;
      if (
        fields[1].endsWith(`:${hex(localPort)}`) &&
        fields[2].endsWith(`:${hex(remotePort)}`)
      )
        inode = fields[9];
    }
    if (inode !== null) break;
  }
  if (inode === null || inode === "0") return null;
  const { readlink } = await import("node:fs/promises");
  const target = `socket:[${inode}]`;
  for (const name of await readdir(proc).catch(() => [])) {
    if (!/^\d+$/.test(name)) continue;
    for (const fd of await readdir(join(proc, name, "fd")).catch(() => []))
      if (
        (await readlink(join(proc, name, "fd", fd)).catch(() => "")) === target
      )
        return Number(name);
  }
  return null;
}
