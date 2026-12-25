import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  archiveEntries,
  buildKey,
  editorArgs,
  denoCache,
  editorBinaries,
  editorEnvironment,
  editorIdentity,
  editorProcesses,
  editorRuntime,
  fixtureExpectation,
  PRODUCTS,
  freshDirectories,
  hostEvidence,
  hostRun,
  installVsix,
  parseVersion,
  portClosed,
  procSnapshot,
  processesUnder,
  profileArgument,
  profileSettings,
  restoreFixture,
  seedTrust,
  startEditor,
  stopOwned,
  verifyInstalled,
  writeProvider,
} from "../../scripts/release/host-vsix.mjs";
import {
  readEntries,
  writeCanonical,
} from "../../scripts/release/package-vsix.mjs";
import { validateEvidence } from "../../scripts/release/evidence.mjs";

async function scratch(run) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "host-vsix-")));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function put(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}
/** A fake /proc entry: exe link, NUL-separated or title cmdline, stat, cwd. */
async function proc(
  root,
  pid,
  { exe, cmdline = "", ppid = 1, cwd, tids = [pid] },
) {
  const dir = join(root, String(pid));
  await mkdir(join(dir, "task"), { recursive: true });
  if (exe) await symlink(exe, join(dir, "exe"));
  if (cwd) await symlink(cwd, join(dir, "cwd"));
  await writeFile(join(dir, "cmdline"), cmdline);
  await writeFile(
    join(dir, "stat"),
    `${pid} (electron (x)) S ${ppid} ${pid} 0`,
  );
  for (const tid of tids)
    await mkdir(join(dir, "task", String(tid)), { recursive: true });
}

test("the editor's version output and build identity", async () => {
  const text = `1.138.0\n${"7".repeat(40)}\nx64\n`;
  assert.deepEqual(parseVersion(text), {
    version: "1.138.0",
    commit: "7".repeat(40),
    arch: "x64",
  });
  assert.throws(
    () => parseVersion("nope"),
    /Unrecognized editor version output/,
  );
  assert.throws(() => parseVersion(`1.138.0\nshort\nx64`), /Unrecognized/);
  await scratch(async (root) => {
    const exe = join(root, "code-oss");
    await writeFile(exe, "");
    const calls = [];
    const identity = await editorIdentity(exe, (command, args) => {
      calls.push(command);
      return command === "pacman"
        ? { status: 0, stdout: `${exe} is owned by code 1.138.0-1.1\n` }
        : { status: 0, stdout: text };
    });
    assert.deepEqual(identity, {
      executable: exe,
      resolved: exe,
      version: "1.138.0",
      commit: "7".repeat(40),
      arch: "x64",
      package: "code 1.138.0-1.1",
    });
    assert.deepEqual(calls, [exe, "pacman"]);
    const unowned = await editorIdentity(exe, (command) =>
      command === "pacman" ? { status: 1 } : { status: 0, stdout: text },
    );
    assert.equal(unowned.package, null);
    await assert.rejects(
      editorIdentity(exe, () => ({ status: 1 })),
      /--version failed/,
    );
    assert.equal(buildKey(identity), `1.138.0+${"7".repeat(40)}`);
  });
});

test("the fresh profile disables updates and telemetry; Workspace Trust is on except for trust-off", () => {
  const trusted = profileSettings("trusted");
  assert.equal(trusted["telemetry.telemetryLevel"], "off");
  assert.equal(trusted["update.mode"], "none");
  assert.equal(trusted["extensions.autoCheckUpdates"], false);
  assert.equal(trusted["window.dialogStyle"], "custom");
  for (const context of ["trusted", "restricted", "virtual"])
    assert.equal(
      profileSettings(context)["security.workspace.trust.enabled"],
      true,
      context,
    );
  assert.equal(
    profileSettings("trust-off")["security.workspace.trust.enabled"],
    false,
  );
});

test("a trusted folder is seeded into the profile as the editor stores it", () =>
  scratch(async (root) => {
    const { DatabaseSync } = await import("node:sqlite");
    const dirs = { user: join(root, "user"), shared: join(root, "shared") };
    await seedTrust(dirs, "/w/d04-deno");
    // Seeding twice replaces the one entry.
    await seedTrust(dirs, "/w/d04-node");
    // Code - OSS reads trust from its shared storage, outside the profile.
    await seedTrust(dirs, "/w/oss", { shared: true });
    const shared = new DatabaseSync(
      join(root, "shared/sharedStorage/state.vscdb"),
    );
    try {
      assert.match(
        String(shared.prepare("SELECT value FROM ItemTable").get().value),
        /"path":"\/w\/oss"/,
      );
    } finally {
      shared.close();
    }
    const db = new DatabaseSync(
      join(root, "user/User/globalStorage/state.vscdb"),
    );
    try {
      const rows = db
        .prepare("SELECT key, value FROM ItemTable")
        .all()
        .map(({ key, value }) => [key, JSON.parse(String(value))]);
      assert.deepEqual(rows, [
        [
          "content.trust.model.key",
          {
            uriTrustInfo: [
              {
                uri: { $mid: 1, scheme: "file", path: "/w/d04-node" },
                trusted: true,
              },
            ],
          },
        ],
      ]);
    } finally {
      db.close();
    }
  }));

test("the editor gets no development or tests path except the virtual provider", () => {
  const dirs = { user: "/u", extensions: "/e", provider: "/p" };
  const trusted = editorArgs({
    context: "trusted",
    dirs,
    cdpPort: 9400,
    workspace: "/w",
  });
  assert.ok(
    !trusted.some(
      (arg) =>
        arg.startsWith("--extensionDevelopmentPath") ||
        arg.startsWith("--extensionTestsPath"),
    ),
  );
  assert.ok(!trusted.includes("--disable-extensions"));
  assert.deepEqual(trusted.slice(-3), [
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=9400",
    "/w",
  ]);
  const virtual = editorArgs({
    context: "virtual",
    dirs,
    cdpPort: 1,
    workspace: null,
  });
  assert.deepEqual(virtual.slice(-2), [
    "--extensionDevelopmentPath=/p",
    "--folder-uri=setu-memfs:/workspace",
  ]);
  // A product's own launch options come first (Cursor: the editor window,
  // no onboarding).
  const cursor = editorArgs({
    context: "trusted",
    dirs,
    cdpPort: 1,
    workspace: "/w",
    productArgs: PRODUCTS.cursor.args,
  });
  assert.deepEqual(cursor.slice(0, 3), [
    "--classic",
    "--skip-onboarding",
    "--new-window",
  ]);
  assert.deepEqual(PRODUCTS["code-oss"].args, []);
  // Code - OSS's shared storage is the run's own, never the user's.
  const oss = editorArgs({
    context: "trusted",
    dirs: { ...dirs, shared: "/s" },
    cdpPort: 1,
    workspace: "/w",
    sharedData: PRODUCTS["code-oss"].sharedData,
  });
  assert.deepEqual(oss.slice(0, 2), ["--shared-data-dir", "/s"]);
  assert.equal(PRODUCTS.cursor.sharedData, false);
});

test("the editor environment drops editor IPC and proxies, then adds the run's", () => {
  assert.deepEqual(
    editorEnvironment(
      {
        PATH: "/b",
        VSCODE_IPC_HOOK_CLI: "x",
        ELECTRON_RUN_AS_NODE: "1",
        HTTPS_PROXY: "p",
        no_proxy: "q",
        KEEP: "k",
        GONE: undefined,
      },
      { PORT: "1" },
    ),
    { PATH: "/b", KEEP: "k", PORT: "1" },
  );
});

/** A canonical VSIX's entries plus an installed copy of them. */
async function installedCopy(root) {
  const entries = new Map([
    ["[Content_Types].xml", Buffer.from("<Types/>")],
    ["extension.vsixmanifest", Buffer.from("<PackageManifest/>")],
    [
      "extension/package.json",
      Buffer.from(
        JSON.stringify({ name: "setu-ts-devtool", version: "0.0.2" }),
      ),
    ],
    ["extension/dist/extension.cjs", Buffer.from("module.exports={}")],
  ]);
  const vsix = join(root, "a.vsix");
  await writeFile(vsix, await writeCanonical(entries));
  const dir = join(root, "ext/setu-ts.setu-ts-devtool-0.0.2");
  await put(join(root, "ext"), { "extensions.json": "[]" });
  await put(dir, {
    ".vsixmanifest": "<PackageManifest/>",
    "package.json": JSON.stringify({
      name: "setu-ts-devtool",
      version: "0.0.2",
      __metadata: { size: 1 },
    }),
    "dist/extension.cjs": "module.exports={}",
  });
  return { vsix, dir, list: await archiveEntries(vsix, readEntries) };
}

test("the installed copy must be the archive, apart from the editor's metadata", () =>
  scratch(async (root) => {
    const { dir, list } = await installedCopy(root);
    assert.equal(
      list.packageJson,
      JSON.stringify({ name: "setu-ts-devtool", version: "0.0.2" }),
    );
    assert.equal(await verifyInstalled(join(root, "ext"), list), dir);
    await writeFile(join(dir, "dist/extension.cjs"), "changed");
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /extension\.cjs differs/,
    );
    await writeFile(join(dir, "dist/extension.cjs"), "module.exports={}");
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "other", version: "0.0.2" }),
    );
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /package\.json differs/,
    );
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "setu-ts-devtool", version: "0.0.2" }),
    );
    await writeFile(join(dir, "extra.js"), "");
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /Installed files differ/,
    );
    await rm(join(dir, "extra.js"));
    await symlink("/etc/hostname", join(dir, "link"));
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /link is not a regular file/,
    );
    await rm(join(dir, "link"));
    await mkdir(join(root, "ext/other.extension-1.0.0"));
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /holds other\.extension-1\.0\.0/,
    );
    await rm(join(root, "ext"), { recursive: true });
    await mkdir(join(root, "ext"));
    await assert.rejects(
      verifyInstalled(join(root, "ext"), list),
      /holds nothing/,
    );
    // Without a recorded package.json the editor's copy is not compared.
    const { list: bare } = await installedCopy(root);
    delete bare.packageJson;
    await verifyInstalled(
      join(root, "ext"),
      bare
        .filter(({ name }) => name !== "extension.vsixmanifest")
        .concat([
          {
            name: "extension.vsixmanifest",
            sha256: bare.find((e) => e.name === "extension.vsixmanifest")
              .sha256,
          },
        ]),
    );
  }));

test("the virtual provider is a read-only in-memory filesystem extension", () =>
  scratch(async (root) => {
    await writeProvider(join(root, "p"));
    const manifest = JSON.parse(
      await readFile(join(root, "p/package.json"), "utf8"),
    );
    assert.deepEqual(manifest.activationEvents, ["onFileSystem:setu-memfs"]);
    const source = await readFile(join(root, "p/provider.cjs"), "utf8");
    assert.match(source, /isReadonly: true/);
    assert.match(source, /setu\.workspace\.json/);
  }));

test("editor processes are found by profile path, the Electron main by parentage", () =>
  scratch(async (root) => {
    const user = "/scratch/run/user";
    const electron = "/usr/lib/electron42/electron";
    await proc(root, 10, {
      exe: electron,
      cmdline: `${electron}\0--new-window\0--user-data-dir\0--extensions-dir`,
    });
    await proc(root, 11, {
      exe: electron,
      ppid: 10,
      cmdline: `${electron} --type=renderer --user-data-dir=${user} --x`,
    });
    await proc(root, 12, {
      exe: "/usr/lib/electron42/chrome_crashpad_handler",
      ppid: 10,
      cmdline: `crashpad --database=${user}/Crashpad`,
    });
    await proc(root, 13, {
      exe: electron,
      ppid: 1,
      cmdline: `${electron} --user-data-dir=${user}-other`,
    });
    await proc(root, 14, {
      exe: "/usr/bin/bash",
      ppid: 10,
      cmdline: `bash --user-data-dir=${user}`,
    });
    await proc(root, 15, {
      exe: electron,
      ppid: 16,
      cmdline: `${electron}\0--user-data-dir=${user}`,
    });
    await proc(root, 16, { exe: "/usr/bin/node", cmdline: "node cli.js" });
    await proc(root, 17, { cmdline: "" });
    await mkdir(join(root, "self"));
    const found = (await editorProcesses(user, root)).sort((a, b) => a - b);
    assert.deepEqual(found, [10, 11, 12, 15]);
    assert.deepEqual(await editorProcesses(user, join(root, "missing")), []);
    // Review F1: Microsoft VS Code runs its own binaries, not an electron one.
    const code = "/usr/share/code/code";
    await proc(root, 20, {
      exe: code,
      cmdline: `${code}\0--user-data-dir\0--extensions-dir`,
    });
    await proc(root, 21, {
      exe: code,
      ppid: 20,
      cmdline: `${code} --type=renderer --user-data-dir=${user}`,
    });
    await proc(root, 22, {
      exe: "/usr/share/code/chrome_crashpad_handler",
      ppid: 20,
      cmdline: `crashpad --database=${user}/Crashpad`,
    });
    assert.deepEqual(
      (await editorProcesses(user, root)).filter((pid) => pid >= 20),
      [],
    );
    assert.deepEqual(
      (
        await editorProcesses(user, root, [
          code,
          "/usr/share/code/chrome_crashpad_handler",
        ])
      )
        .filter((pid) => pid >= 20)
        .sort((a, b) => a - b),
      [20, 21, 22],
    );
    assert.ok(profileArgument("/a.b").test("x --user-data-dir=/a.b y"));
    assert.ok(!profileArgument("/a.b").test("--user-data-dir=/aXb"));
    assert.ok(profileArgument("/a").test("--database=/a/Crashpad"));
  }));

test("owned processes are stopped, survivors killed, and a found main stays owned", async () => {
  const live = new Set([1, 2, 3]);
  const signals = [];
  let finds = 0;
  const kill = (pid, signal) => {
    if (!live.has(pid)) throw new Error("ESRCH");
    if (signal === 0) return;
    signals.push(`${pid}:${signal}`);
    if (signal === "SIGKILL" || pid === 2) live.delete(pid);
  };
  // The main (1) is found only while its child (2) lives; 3 ignores SIGTERM.
  const find = async () =>
    finds++ === 0 ? [1, 2, 3] : [3].filter((pid) => live.has(pid));
  const left = await stopOwned(find, { kill, graceMs: 50 });
  assert.deepEqual(left, []);
  assert.ok(
    signals.includes("1:SIGKILL"),
    "the main is killed although no longer found",
  );
  assert.ok(signals.includes("3:SIGKILL"));
  assert.ok(!signals.includes("2:SIGKILL"));
});

function fakeChild(pid = 4242) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}

test("the editor CLI runs in its own group, logs bounded, and reports its exit", async () => {
  const child = fakeChild();
  let options;
  const editor = startEditor(
    "code",
    ["a"],
    { E: "1" },
    (command, args, given) => {
      options = given;
      return child;
    },
  );
  assert.equal(options.detached, true);
  child.stdout.emit("data", "x".repeat(70 * 1024));
  child.stderr.emit("data", "tail");
  assert.equal(editor.log().length, 64 * 1024);
  assert.ok(editor.log().endsWith("tail"));
  const killed = [];
  const realKill = process.kill;
  process.kill = (pid, signal) => killed.push([pid, signal]);
  try {
    editor.stop();
    assert.deepEqual(killed, [[-4242, "SIGTERM"]]);
    process.kill = () => {
      throw new Error("ESRCH");
    };
    editor.stop("SIGKILL");
  } finally {
    process.kill = realKill;
  }
  assert.equal(editor.exited(), false);
  child.emit("exit", 0, null);
  assert.deepEqual(await editor.exit, { code: 0, signal: null });
  assert.equal(editor.exited(), true);
  editor.stop();
  // No process id: stop() must not signal a process group (a default
  // parameter would turn undefined back into 4242).
  const failing = fakeChild();
  failing.pid = undefined;
  const broken = startEditor("code", [], {}, () => failing);
  broken.stop();
  failing.emit("error", new Error("ENOENT"));
  assert.deepEqual(await broken.exit, {
    code: null,
    signal: null,
    error: "ENOENT",
  });
});

test("fresh directories, and install through the editor's own CLI", () =>
  scratch(async (root) => {
    const dirs = await freshDirectories(join(root, "s"));
    assert.deepEqual(Object.keys(dirs), [
      "scratch",
      "user",
      "extensions",
      "provider",
      "shared",
      "home",
    ]);
    const calls = [];
    installVsix(
      "code",
      "/a.vsix",
      dirs,
      { E: "1" },
      (command, args, options) => {
        calls.push([command, args, options.env]);
        return { status: 0 };
      },
    );
    assert.deepEqual(calls[0][1], [
      "--install-extension",
      "/a.vsix",
      "--force",
      "--extensions-dir",
      dirs.extensions,
      "--user-data-dir",
      dirs.user,
    ]);
    assert.throws(
      () =>
        installVsix("code", "/a", dirs, {}, () => ({
          status: 1,
          stderr: "bad vsix",
        })),
      /Installing the VSIX failed: bad vsix/,
    );
    assert.throws(
      () => installVsix("code", "/a", dirs, {}, () => ({ status: 1 })),
      /failed: $/,
    );
  }));

/** hostRun with every process and file operation faked. */
function fakeIo(
  root,
  {
    owned = [],
    driveError = null,
    exit = { code: 0, signal: null },
    never = false,
  } = {},
) {
  const log = [];
  let ownedNow = [...owned];
  const io = {
    installVsix: (executable, vsix, dirs, env) => {
      log.push("install");
      log.installEnv = env;
    },
    verifyInstalled: async (extensions) => {
      log.push("verify");
      await mkdir(join(extensions, "p"), { recursive: true });
      return join(extensions, "p");
    },
    archiveEntries: async () => [],
    writeProvider: async () => log.push("provider"),
    editorBinaries: async (executable) => [`/resolved/${executable}`],
    editorProcesses: async (user, proc, binaries) => {
      log.binaries = binaries;
      return ownedNow;
    },
    stopOwned: async () => {
      log.push("stopOwned");
      ownedNow = [];
      return [];
    },
    startEditor: (command, args, env) => (
      (log.editorEnv = env),
      {
        exit: never ? new Promise(() => {}) : Promise.resolve(exit),
        log: () => "editor log",
        stop: (signal) => log.push(`stop:${signal}`),
      }
    ),
  };
  const drive = async (session) => {
    log.push(`drive:${session.cdpPort}`);
    ownedNow = [77];
    setTimeout(() => (ownedNow = []), 30);
    if (driveError) throw driveError;
    return { driven: true };
  };
  return { io, log, drive };
}

test("a host run installs, verifies, drives and waits for the editor to settle", () =>
  scratch(async (root) => {
    const { io, log, drive } = fakeIo(root);
    const run = await hostRun({
      executable: "code",
      vsix: "/a.vsix",
      context: "virtual",
      workspace: null,
      scratch: join(root, "s"),
      cdpPort: 9,
      drive,
      io,
      extraEnv: { HTTPS_PROXY: "http://127.0.0.1:7", PORT: "1" },
      waits: { exitMs: 100, settleMs: 1000, pollMs: 10 },
    });
    assert.deepEqual(run.driven, { driven: true });
    // A virtual run seeds no trust.
    assert.equal(log.seeded, undefined);
    // Each run has its own HOME (review R3); Deno's cache is the real one.
    assert.equal(log.editorEnv.HOME, join(root, "s/home"));
    assert.equal(log.installEnv.HOME, join(root, "s/home"));
    assert.equal(log.editorEnv.DENO_DIR, denoCache());
    // The untraced install gets no proxy; the traced editor does.
    assert.equal(log.editorEnv.HTTPS_PROXY, "http://127.0.0.1:7");
    assert.equal(log.installEnv.HTTPS_PROXY, undefined);
    assert.equal(log.installEnv.PORT, "1");
    assert.deepEqual(run.survivors, []);
    assert.deepEqual(log.binaries, ["/resolved/code"]);
    assert.deepEqual(log.slice(0, 4), [
      "install",
      "verify",
      "provider",
      "drive:9",
    ]);
    assert.ok(log.includes("stopOwned"));
    const settings = JSON.parse(
      await readFile(join(root, "s/user/User/settings.json"), "utf8"),
    );
    assert.equal(settings["update.mode"], "none");
    // A second session reuses the profile and installs nothing.
    const again = fakeIo(root);
    await hostRun({
      executable: "code",
      vsix: "/a.vsix",
      context: "trusted",
      workspace: "/w",
      reuse: run.dirs,
      cdpPort: 9,
      drive: again.drive,
      io: {
        ...again.io,
        seedTrust: async (dirs, folder, options) =>
          (again.log.seeded = [folder, options]),
      },
      wrap: (c, a) => ["strace", [c, ...a]],
      waits: { exitMs: 100, settleMs: 1000, pollMs: 10 },
    });
    assert.ok(!again.log.includes("install"));
    // A trusted run's folder is trusted in its profile.
    assert.deepEqual(again.log.seeded, ["/w", { shared: false }]);
  }));

test("a host run refuses a live profile, reports survivors and keeps the editor log", () =>
  scratch(async (root) => {
    const busy = fakeIo(root, { owned: [5] });
    await assert.rejects(
      hostRun({
        executable: "code",
        vsix: "/a",
        context: "trusted",
        workspace: "/w",
        scratch: join(root, "s"),
        cdpPort: 9,
        drive: busy.drive,
        io: busy.io,
      }),
      /already runs on this profile/,
    );
    const failing = fakeIo(root, { driveError: new Error("driver failed") });
    const error = await hostRun({
      executable: "code",
      vsix: "/a",
      context: "trusted",
      workspace: "/w",
      scratch: join(root, "s2"),
      cdpPort: 9,
      drive: failing.drive,
      io: failing.io,
    }).catch((e) => e);
    assert.equal(error.message, "driver failed");
    assert.equal(error.editorLog, "editor log");
    const stuck = fakeIo(root, { never: true });
    stuck.drive = async () => ({ ok: true });
    stuck.io.editorProcesses = async () => [9];
    let calls = 0;
    const inner = stuck.io.editorProcesses;
    stuck.io.editorProcesses = async () => (calls++ === 0 ? [] : inner());
    stuck.io.processRecord = async (pid) =>
      pid === 9 ? { cmdline: "electron --type=utility exthost" } : null;
    stuck.io.extensionHost = async (pids) =>
      pids.includes(9) ? { pid: 9, tids: [9] } : null;
    const run = await hostRun({
      executable: "code",
      vsix: "/a",
      context: "trusted",
      workspace: "/w",
      scratch: join(root, "s3"),
      cdpPort: 9,
      drive: stuck.drive,
      io: stuck.io,
      waits: { exitMs: 20, settleMs: 40, pollMs: 10 },
    });
    assert.deepEqual(run.exit, { code: null, signal: "timeout" });
    assert.deepEqual(run.survivors, [9]);
    // Survivors are named, and an extension host among them is marked.
    assert.deepEqual(run.survivorRecords, [
      {
        pid: 9,
        command: "electron --type=utility exthost",
        extensionHost: true,
      },
    ]);
    // The run timeout stops the editor and its processes.
    const slow = fakeIo(root);
    slow.drive = () =>
      new Promise((resolveDrive) => setTimeout(() => resolveDrive({}), 60));
    await hostRun({
      executable: "code",
      vsix: "/a",
      context: "trusted",
      workspace: "/w",
      scratch: join(root, "s4"),
      cdpPort: 9,
      drive: slow.drive,
      io: slow.io,
      timeoutMs: 10,
      waits: { exitMs: 10, settleMs: 10, pollMs: 5 },
    });
    assert.ok(slow.log.includes("stop:SIGKILL"));
  }));

test("a fixture is restored only while its lock matches provenance", () =>
  scratch(async (root) => {
    await put(root, {
      "d04-node/package-lock.json": "{}",
      "d04-deno/deno.lock": "{}",
    });
    const sha =
      "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
    const provenance = {
      fixtures: [
        {
          name: "d04-node",
          runtime: "node",
          lock: "package-lock.json",
          lockSha256: sha,
        },
        {
          name: "d04-deno",
          runtime: "deno",
          lock: "deno.lock",
          lockSha256: sha,
        },
      ],
    };
    const calls = [];
    const run = (command, args, options) => {
      calls.push([command, args, options.cwd]);
      return { status: 0 };
    };
    assert.equal(
      await restoreFixture(root, provenance, "d04-node", {}, run),
      join(root, "d04-node"),
    );
    assert.deepEqual(calls, [
      [
        "npm",
        ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
        join(root, "d04-node"),
      ],
    ]);
    await restoreFixture(root, provenance, "d04-deno", {}, run);
    assert.equal(
      calls.length,
      1,
      "a Deno fixture resolves through its frozen lock",
    );
    await assert.rejects(
      restoreFixture(root, provenance, "d04-node", {}, () => ({
        status: 1,
        stderr: "E",
      })),
      /npm ci failed in d04-node: E/,
    );
    await assert.rejects(
      restoreFixture(root, provenance, "d04-node", {}, () => ({ status: 1 })),
      /npm ci failed/,
    );
    await writeFile(join(root, "d04-node/package-lock.json"), "{ }");
    await assert.rejects(
      restoreFixture(root, provenance, "d04-node", {}, run),
      /no longer matches/,
    );
    await assert.rejects(
      restoreFixture(root, provenance, "missing", {}, run),
      /no fixture missing/,
    );
    await assert.rejects(
      restoreFixture(root, {}, "missing", {}, run),
      /no fixture missing/,
    );
  }));

test("loopback ports and processes under a directory", async () => {
  const server = createServer();
  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const { port } = server.address();
  assert.equal(await portClosed(port), false);
  await new Promise((resolveClose) => server.close(resolveClose));
  assert.equal(await portClosed(port), true);
  await scratch(async (root) => {
    await mkdir(join(root, "fixture/sub"), { recursive: true });
    const p = join(root, "proc");
    await proc(p, 1, { cwd: join(root, "fixture") });
    await proc(p, 2, { cwd: join(root, "fixture/sub") });
    await proc(p, 3, { cwd: root });
    await proc(p, 4, {});
    await mkdir(join(p, "self"));
    assert.deepEqual(
      (await processesUnder(join(root, "fixture"), p)).sort(),
      [1, 2],
    );
    assert.deepEqual(await processesUnder(root, join(root, "none")), []);
    const snapshot = await procSnapshot(p);
    assert.deepEqual(
      snapshot.find((x) => x.pid === 2),
      { pid: 2, ppid: 1, cmdline: "", tids: [2] },
    );
    assert.deepEqual(await procSnapshot(join(root, "none")), []);
  });
});

test("the runtime identity comes from the app path a renderer names", () =>
  scratch(async (root) => {
    const p = join(root, "proc");
    await put(root, {
      "app/product.json": JSON.stringify({
        nameLong: "Code - OSS",
        version: "1.138.0",
        commit: "c",
      }),
    });
    await proc(p, 1, {
      exe: "/usr/lib/electron42/electron",
      cmdline: "electron --new-window",
    });
    await proc(p, 2, {
      exe: "/usr/lib/electron42/electron",
      cmdline: `electron --type=renderer --app-path=${join(root, "app")} --x`,
    });
    const run = (exe, args) => ({
      stdout:
        args[1] === "process.versions.electron" ? "42.11.18\n" : "24.19.0\n",
    });
    assert.deepEqual(await editorRuntime([1, 2], run, p), {
      appName: "Code - OSS",
      version: "1.138.0",
      vscodeVersion: "1.138.0",
      trustedLinkDomains: [],
      commit: "c",
      electronBinary: "/usr/lib/electron42/electron",
      electron: "42.11.18",
      node: "24.19.0",
    });
    await put(root, {
      "app/product.json": JSON.stringify({ nameLong: "X", version: "1" }),
    });
    const bare = await editorRuntime([1, 2], () => ({}), p);
    assert.deepEqual(
      [bare.commit, bare.electron, bare.node],
      [null, null, null],
    );
    await assert.rejects(editorRuntime([1], run, p), /could not be identified/);
    // Cursor: renderers keep the zygote's command line, so the main process's
    // entry script names the app; a fork records its VS Code base.
    await put(root, {
      "cursor/app/product.json": JSON.stringify({
        nameLong: "Cursor",
        version: "3.32.24",
        vscodeVersion: "1.147.0",
        linkProtectionTrustedDomains: ["https://github.com"],
        commit: "k",
      }),
      "other/main.js": "",
    });
    await proc(p, 3, {
      exe: "/usr/lib/electron40/electron",
      cmdline: `/usr/lib/electron40/electron\0${join(root, "cursor/app/cursor.mjs")}\0--user-data-dir\0/u`,
    });
    await proc(p, 4, {
      exe: "/usr/lib/electron40/electron",
      cmdline: "/proc/self/exe\0--type=zygote",
    });
    const cursor = await editorRuntime([4, 3], run, p);
    assert.deepEqual(
      [
        cursor.appName,
        cursor.version,
        cursor.vscodeVersion,
        cursor.trustedLinkDomains,
      ],
      ["Cursor", "3.32.24", "1.147.0", ["https://github.com"]],
    );
    // An entry script without a product.json beside it, or a relative one,
    // names nothing.
    await proc(p, 5, {
      exe: "/usr/lib/electron40/electron",
      cmdline: `/usr/lib/electron40/electron\0${join(root, "other/main.js")}`,
    });
    await proc(p, 6, {
      exe: "/usr/lib/electron40/electron",
      cmdline: "/usr/lib/electron40/electron\0app/cursor.mjs",
    });
    await assert.rejects(
      editorRuntime([5, 6], run, p),
      /could not be identified/,
    );
  }));

test("fixture expectations and evidence records", () => {
  assert.deepEqual(fixtureExpectation("d04-node-ws", "/d").expected, {
    directory: "/d",
    starts: "api, worker",
    instrumented: "api",
    runtime: "node",
    port: 49191,
  });
  const standalone = fixtureExpectation("d04-deno", "/d");
  assert.deepEqual(
    [standalone.label, standalone.member, standalone.workspace],
    ["d04-deno", null, false],
  );
  const base = {
    candidateSha256: "a".repeat(64),
    provenance: {
      releaseSha256: "b".repeat(64),
      fixtureSha256: "c".repeat(64),
    },
    sourceCommit: "d".repeat(40),
    command: ["npm", "run", "x"],
    result: "pass",
    identity: {
      product: "code-oss",
      version: "1.138.0",
      node: "24.19.0",
      electron: "42.11.18",
    },
    context: "trusted",
    startedAt: "2026-11-16T01:00:00.123Z",
    endedAt: "2026-11-16T01:01:00.456Z",
    detail: { x: 1 },
    cleanup: "complete",
    validate: validateEvidence,
  };
  const record = hostEvidence(base);
  assert.equal(record.startedAt, "2026-11-16T01:00:00Z");
  assert.equal(record.exitStatus, 0);
  assert.equal(
    hostEvidence({
      ...base,
      result: "fail",
      provenance: { releaseSha256: "b".repeat(64) },
      identity: { product: "code-oss" },
    }).fixtureSha256,
    null,
  );
  assert.throws(
    () => hostEvidence({ ...base, context: "cloud" }),
    /Invalid evidence: context is invalid/,
  );
});

import {
  extensionHost,
  processRecord,
  revalidatedCleanup,
} from "../../scripts/release/host-vsix.mjs";

test("the extension host is the process holding exthost.log open", () =>
  scratch(async (root) => {
    const p = join(root, "proc");
    await proc(p, 1, { tids: [1] });
    await proc(p, 2, { tids: [2, 3] });
    await mkdir(join(p, "1/fd"));
    await mkdir(join(p, "2/fd"));
    await symlink("/logs/window1/renderer.log", join(p, "1/fd/5"));
    await symlink("/logs/window1/exthost/exthost.log", join(p, "2/fd/7"));
    assert.deepEqual(await extensionHost([1, 2], p), { pid: 2, tids: [2, 3] });
    assert.equal(await extensionHost([1], p), null);
    assert.equal(await extensionHost([9], p), null);
  }));

test("process records carry start time, group, title and directory", () =>
  scratch(async (root) => {
    const p = join(root, "proc");
    await proc(p, 7, { cmdline: "deno\0run\0main.ts", cwd: root });
    await writeFile(
      join(p, "7/stat"),
      `7 (deno) S 1 70 70 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 12345 0`,
    );
    assert.deepEqual(await processRecord(7, p), {
      pid: 7,
      ppid: 1,
      pgid: 70,
      startTime: "12345",
      cmdline: "deno run main.ts",
      cwd: root,
    });
    assert.equal(await processRecord(8, p), null);
    await proc(p, 9, {});
    assert.equal((await processRecord(9, p)).cwd, null);
  }));

test("an ELF editor's binaries are its resolved executable and crashpad beside it", () =>
  scratch(async (root) => {
    const link = join(root, "bin/node-editor");
    await mkdir(dirname(link), { recursive: true });
    await symlink(process.execPath, link);
    const resolved = await import("node:fs/promises").then(({ realpath }) =>
      realpath(process.execPath),
    );
    assert.deepEqual(await editorBinaries(link), [
      resolved,
      join(dirname(resolved), "chrome_crashpad_handler"),
    ]);
    // A launcher script names no binary: its Electron is found by pattern.
    const script = join(root, "bin/code-oss");
    await writeFile(script, '#!/bin/sh\nexec electron "$@"\n');
    assert.deepEqual(await editorBinaries(script), []);
    const unreadable = join(root, "bin/dir");
    await mkdir(unreadable);
    assert.deepEqual(await editorBinaries(unreadable), []);
    await assert.rejects(editorBinaries(join(root, "missing")), /ENOENT/);
  }));

test("external cleanup signals only revalidated groups under the fixtures", async () => {
  const record = (pid, extra = {}) => ({
    pid,
    pgid: 50,
    startTime: "1",
    cmdline: "deno run",
    cwd: "/fx/a",
    ...extra,
  });
  const alive = new Map([
    [1, record(1)],
    [2, record(2)],
  ]);
  const signals = [];
  const kill = (target, signal) => {
    signals.push(`${target}:${signal}`);
    if (signal === "SIGKILL") alive.clear();
    else alive.delete(1);
  };
  const result = await revalidatedCleanup(
    [record(1), record(2), record(3)],
    "/fx",
    { read: async (pid) => alive.get(pid) ?? null, kill, graceMs: 30 },
  );
  assert.deepEqual(result, { groups: [50], killed: [2] });
  assert.deepEqual(signals, ["-50:SIGTERM", "-50:SIGKILL"]);
  for (const [changed, why] of [
    [{ startTime: "2" }, "start time"],
    [{ pgid: 51 }, "group"],
    [{ cmdline: "other" }, "command"],
    [{ cwd: "/elsewhere" }, "directory"],
    [{ cwd: null }, "missing directory"],
  ])
    await assert.rejects(
      revalidatedCleanup([record(4)], "/fx", {
        read: async () => record(4, changed),
        kill: () => assert.fail(why),
      }),
      /no longer matches its record/,
      why,
    );
  const gone = await revalidatedCleanup([record(5)], "/fx", {
    read: async (pid) => (pid === 5 ? record(5, { cwd: "/fx" }) : null),
    kill: () => {
      throw new Error("ESRCH");
    },
    graceMs: 10,
  });
  assert.deepEqual(gone.groups, [50]);
  // Review F10: never the init group, no group, or the harness's own.
  for (const [pgid, own] of [
    [1, 7],
    [0, 7],
    [50, 50],
  ])
    await assert.rejects(
      revalidatedCleanup([record(6, { pgid })], "/fx", {
        read: async (pid) => (pid === 6 ? record(6, { pgid }) : { pgid: own }),
        kill: () => assert.fail("signalled"),
      }),
      new RegExp(`Refusing to signal process group ${pgid}`),
    );
});

import {
  productActivated,
  productActivations,
} from "../../scripts/release/host-vsix.mjs";

test("product activation is read from the profile's extension-host logs", () =>
  scratch(async (root) => {
    assert.equal(await productActivated(join(root, "none")), false);
    const log = join(root, "logs/20261116T000000/window1/exthost/exthost.log");
    await mkdir(dirname(log), { recursive: true });
    await writeFile(
      log,
      "[info] ExtensionService#_doActivateExtension vscode.git, startup: false\n",
    );
    assert.equal(await productActivated(root), false);
    await writeFile(
      log,
      "[info] ExtensionService#_doActivateExtension setu-ts.setu-ts-devtool, startup: false, activationEvent: 'onCommand'\n",
    );
    assert.equal(await productActivated(root), true);
    // Which event activated it: the editor's start is "*" (review S1).
    await writeFile(
      log,
      [
        "[info] ExtensionService#_doActivateExtension setu-ts.setu-ts-devtool, startup: true, activationEvent: '*'",
        "[info] ExtensionService#_doActivateExtension setu-ts.setu-ts-devtool startup",
        "[info] ExtensionService#_doActivateExtension setu-tsXsetu-ts-devtool, activationEvent: 'x'",
        "[info] ExtensionService#_doActivateExtension setu-ts.setu-ts-devtoolx, activationEvent: 'x'",
      ].join("\n"),
    );
    assert.deepEqual(await productActivations(root), ["*", ""]);
  }));

import { socketOwner } from "../../scripts/release/host-vsix.mjs";

test("a loopback connection is attributed to the process holding its socket", () =>
  scratch(async (root) => {
    const header =
      "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n";
    // 127.0.0.1:50000 -> 127.0.0.1:7000 (0x1B58), inode 4242; a listener.
    await mkdir(join(root, "net"));
    await writeFile(
      join(root, "net/tcp"),
      header +
        "   0: 0100007F:1B58 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 1111 1\n" +
        "   1: 0100007F:C350 0100007F:1B58 01 00000000:00000000 00:00000000 00000000  1000        0 4242 1\n" +
        "   2: short line\n",
    );
    await mkdir(join(root, "300/fd"), { recursive: true });
    await symlink("socket:[9999]", join(root, "300/fd/3"));
    await mkdir(join(root, "301/fd"), { recursive: true });
    await symlink("socket:[4242]", join(root, "301/fd/7"));
    await mkdir(join(root, "self"));
    assert.equal(await socketOwner(50000, 7000, root), 301);
    // Unknown connections and a closed socket's zero inode have no owner.
    assert.equal(await socketOwner(50001, 7000, root), null);
    await writeFile(
      join(root, "net/tcp6"),
      header +
        "   0: 0000000000000000FFFF00000100007F:C351 0000000000000000FFFF00000100007F:1B58 06 00000000:00000000 00:00000000 00000000  1000        0 0 1\n",
    );
    assert.equal(await socketOwner(50002, 7000, root), null);
    assert.equal(await socketOwner(50000, 7000, join(root, "missing")), null);
    await rm(join(root, "301/fd/7"));
    assert.equal(await socketOwner(50000, 7000, root), null);
  }));

test("Deno's cache is found as Deno finds it", () => {
  assert.equal(denoCache({ DENO_DIR: "/d" }, "/h"), "/d");
  assert.equal(denoCache({ XDG_CACHE_HOME: "/x" }, "/h"), "/x/deno");
  assert.equal(denoCache({}, "/h"), "/h/.cache/deno");
});
