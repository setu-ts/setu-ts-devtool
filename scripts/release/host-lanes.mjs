// The installed-editor lanes (plans/d04-release.md, "Installed-editor driver
// and context matrix"): trusted (every fixture, a first session and a restart
// on the same profile), restricted and virtual. Each writes an evidence record
// under .tmp/release/d04/evidence/hosts/<product>/. Dependencies are injected
// so the lane logic is unit-tested; the CLI at the bottom wires the real ones.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolesFrom } from "./audit-network.mjs";

export const EVIDENCE = ".tmp/release/d04/evidence";
export const FIXTURES = ".tmp/release-fixtures";
/** Lanes run by their own npm script, recorded in the trusted context. */
export const LANE_SCRIPTS = {
  egress: "test:egress",
  crash: "test:crash",
  stress: "test:stress",
  web: "test:web",
};
export const TRUSTED_FIXTURES = [
  "d04-deno",
  "d04-node",
  "d04-deno-ws",
  "d04-node-ws",
];

/** Arguments: --product <code-oss|cursor> and the contexts to run. */
export function parseArgs(
  argv,
  products,
  contexts,
  extra = Object.keys(LANE_SCRIPTS),
) {
  const index = argv.indexOf("--product");
  const product = index === -1 ? undefined : argv[index + 1];
  if (!products.includes(product))
    throw new Error(`--product must be one of ${products.join(", ")}`);
  // --all-local-contexts names the editor contexts; traced lanes are explicit.
  const chosen = [
    ...(argv.includes("--all-local-contexts")
      ? contexts
      : contexts.filter((c) => argv.includes(`--${c}`))),
    ...extra.filter((lane) => argv.includes(`--${lane}`)),
  ];
  if (chosen.length === 0)
    throw new Error(
      "Name a context (--trusted, --restricted, --virtual, --egress) or --all-local-contexts",
    );
  return { product, contexts: chosen };
}

/** A free loopback port for a standalone fixture's application. */
export function freePort(create = createServer) {
  return new Promise((resolvePort, reject) => {
    const server = create();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/** An HTTP probe of the application; 0 when it does not answer. */
export const httpStatus =
  (port, request = fetch) =>
  async (path) => {
    try {
      return (
        await request(`http://127.0.0.1:${port}${path}`, {
          signal: AbortSignal.timeout(5000),
        })
      ).status;
    } catch {
      return 0;
    }
  };

/** Every listed loopback port is closed. */
export async function closedPorts(ports, portClosed) {
  return Object.fromEntries(
    await Promise.all(
      ports.map(async (port) => [port, await portClosed(port)]),
    ),
  );
}

/**
 * Selection starts nothing (review F8): every port closed, no supervisor
 * anywhere, and any process working in the fixture is the editor's own
 * tooling (a language server, a login shell resolving the environment),
 * descended from one of the editor's processes without passing a
 * supervisor. Anything else in the fixture fails, including a process
 * reparented away from the editor. Returns the evidence or throws.
 */
export function selectionIdle(label, { ports, under, snapshot, editor }) {
  const parent = new Map(snapshot.map((p) => [p.pid, p.ppid]));
  const supervisors = new Set(rolesFrom(snapshot).supervisors);
  const tooling = (pid) => {
    for (
      let at = parent.get(pid), hops = 0;
      at !== undefined && hops < 64;
      at = parent.get(at), hops++
    ) {
      if (supervisors.has(at)) return false;
      if (editor.includes(at)) return true;
    }
    return false;
  };
  const command = (pid) =>
    `${pid} ${(snapshot.find((p) => p.pid === pid)?.cmdline ?? "").slice(0, 160)}`;
  const problems = [];
  const open = Object.entries(ports).filter(([, closed]) => !closed);
  if (open.length)
    problems.push(`ports ${open.map(([port]) => port).join(", ")} are open`);
  if (supervisors.size)
    problems.push(`a supervisor runs (${[...supervisors].join(", ")})`);
  const strays = under.filter((pid) => !tooling(pid));
  if (strays.length)
    problems.push(
      `processes in the fixture: ${strays.map(command).join("; ")}`,
    );
  if (problems.length) throw new Error(`${label}: ${problems.join("; ")}`);
  return {
    ports,
    supervisors: 0,
    editorTooling: under.filter(tooling).map(command),
  };
}

/**
 * One trusted fixture: restore it, check its ports are free, run the first
 * session and the restart, and verify that nothing of the launch remains
 * after each. Returns the evidence detail; throws on any failed check.
 */
export async function trustedFixture(name, deps) {
  const dir = await deps.restoreFixture(name);
  const fixture = deps.fixtureExpectation(name, dir);
  const appPort = fixture.workspace ? 23101 : await deps.freePort();
  const ports = fixture.workspace ? [49191, 23101, 23102] : [49191, appPort];
  const busy = Object.entries(await closedPorts(ports, deps.portClosed)).filter(
    ([, closed]) => !closed,
  );
  if (busy.length)
    throw new Error(
      `Ports ${busy.map(([port]) => port).join(", ")} are in use`,
    );
  const http = deps.httpStatus(appPort);
  // An editor helper (a language server) can outlive its window by moments:
  // poll up to the grace, then judge what is left.
  const grace = deps.settleGraceMs ?? 10_000;
  const settle = async (label) => {
    const started = Date.now();
    let state;
    for (;;) {
      state = {
        ports: await closedPorts(ports, deps.portClosed),
        processes: await deps.processesUnder(dir),
      };
      const clean =
        !Object.values(state.ports).includes(false) && !state.processes.length;
      if (clean || Date.now() - started >= grace) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    state.waitedMs = Date.now() - started;
    if (Object.values(state.ports).includes(false) || state.processes.length) {
      // Name what was left, so the record says which process it was.
      const left = await Promise.all(
        state.processes.map(async (pid) => {
          const record = await deps.processRecord?.(pid);
          return record ? `${pid} ${record.cmdline.slice(0, 160)}` : pid;
        }),
      );
      throw new Error(
        `${label}: the launch left ${JSON.stringify({ ...state, processes: left })}`,
      );
    }
    return state;
  };
  const checks = {
    idle: (label) => settle(label),
    selected: async (label, editor) =>
      selectionIdle(label, {
        ports: await closedPorts(ports, deps.portClosed),
        under: await deps.processesUnder(dir),
        snapshot: await deps.procSnapshot(),
        editor,
      }),
  };
  const first = await deps.hostRun({
    workspace: dir,
    scratch: deps.scratch(`trusted-${name}`),
    extraEnv: { PORT: String(appPort) },
    drive: (session) => deps.driveFirst(session, fixture, http, checks),
  });
  const afterClose = await settle("after the window closed");
  // The recorded application processes, not only the fixture's directory
  // (review F10).
  const recorded = first.driven.applicationRecords ?? [];
  if (recorded.length === 0)
    throw new Error("No application process was recorded while Live");
  const lingering = await deps.stillRunning(recorded);
  if (lingering.length)
    throw new Error(
      `Recorded application processes ${lingering.join(", ")} outlived the window`,
    );
  afterClose.recordedGone = recorded.length;
  const second = await deps.hostRun({
    workspace: dir,
    reuse: first.dirs,
    extraEnv: { PORT: String(appPort) },
    drive: (session) => deps.driveRestart(session, fixture, http),
  });
  const end = await settle("after Stop and the second close");
  return {
    fixture: name,
    appPort,
    first: {
      driven: first.driven,
      exit: first.exit,
      survivors: first.survivors,
    },
    afterClose,
    restart: {
      driven: second.driven,
      exit: second.exit,
      survivors: second.survivors,
    },
    end,
    startedAt: first.startedAt,
    endedAt: second.endedAt,
    survivors: [...first.survivors, ...second.survivors],
    survivorRecords: [
      ...(first.survivorRecords ?? []),
      ...(second.survivorRecords ?? []),
    ],
    dirs: first.dirs,
  };
}

/**
 * The restricted context: a copy of a fixture outside every folder the
 * machine's editor already trusts (its trusted-folder list applies even to a
 * fresh profile), nothing launched. Restricted Mode must be in effect, and no
 * product command may be offered or act.
 */
export async function restrictedLane(deps) {
  const outside = await mkdtemp(join(tmpdir(), "setu-d04-restricted-"));
  try {
    const workspace = join(outside, "d04-deno");
    await cp(deps.source ?? resolve(FIXTURES, "d04-deno"), workspace, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => !path.split("/").includes("node_modules"),
    });
    const trace = join(outside, "files.trace");
    const run = await deps.hostRun({
      workspace,
      scratch: deps.scratch("restricted"),
      drive: deps.driveRefusal,
      wrap: fileTracing(trace),
    });
    const offered = Object.entries(run.driven.commands)
      .filter(
        ([, result]) =>
          result.offered ||
          result.dialogs.length ||
          result.notifications.length,
      )
      .map(([key]) => key);
    if (!run.driven.restrictedBadge)
      throw new Error("The window was not in Restricted Mode");
    if (offered.length)
      throw new Error(`Restricted Mode let ${offered.join(", ")} through`);
    const files = await refusalFiles(
      deps,
      trace,
      run.driven,
      workspace,
      run.dirs.user,
    );
    const control = deps.controlRun
      ? await refusalControl(deps, outside, workspace)
      : null;
    return {
      ...run,
      detail: {
        workspace: "temporary copy outside trusted folders",
        ...run.driven,
        files,
        control,
      },
    };
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
}

/** The virtual context: an in-memory folder; no product command is offered. */
export async function virtualLane(deps) {
  const scratch = deps.scratch("virtual");
  const trace = `${scratch}.files.trace`;
  const run = await deps.hostRun({
    workspace: null,
    scratch,
    drive: deps.driveRefusal,
    wrap: fileTracing(trace),
  });
  const offered = Object.entries(run.driven.commands)
    .filter(([, result]) => result.offered)
    .map(([key]) => key);
  if (offered.length)
    throw new Error(`The virtual workspace offered ${offered.join(", ")}`);
  // No disk workspace: no process may touch a project file in the bracket.
  const files = await refusalFiles(
    deps,
    trace,
    run.driven,
    null,
    run.dirs.user,
  );
  return { ...run, detail: { ...run.driven, files } };
}

/**
 * Workspace Trust off (Cursor's default): the folder counts as trusted, so
 * the product activates and must refuse on its own. Its view must show the
 * refusal, Launch must open nothing, no process may touch a Setu-TS file
 * while the commands run, and nothing may listen or run afterwards.
 */
export async function trustOffLane(deps) {
  const dir = await deps.restoreFixture("d04-deno");
  const scratch = deps.scratch("trust-off");
  const trace = `${scratch}.files.trace`;
  const run = await deps.hostRun({
    workspace: dir,
    scratch,
    drive: deps.driveTrustOff,
    wrap: fileTracing(trace),
  });
  const { launch, turnedOn, hostRestarted, startup = [] } = run.driven;
  const problems = [];
  // Review S1: the product must see the setting the editor started with.
  if (!startup.includes("*"))
    problems.push(
      `the product did not activate at the editor's start (${startup.join(", ") || "no activation"})`,
    );
  for (const [phase, result] of [
    ["trust off", launch],
    ["turned on, not restarted", turnedOn?.launch],
    ["extension host restarted", hostRestarted?.launch],
  ]) {
    if (result === undefined) {
      problems.push(`no ${phase} phase`);
      continue;
    }
    if (result.dialog !== null)
      problems.push(`Launch opened a modal ${phase} (${result.dialog})`);
    if (result.input) problems.push(`Launch asked for input ${phase}`);
  }
  // The refusal is the product's own: it activated and still read nothing.
  const activated = await deps.productActivated(run.dirs.user);
  if (!activated) problems.push("the product never activated");
  const files = deps.classifyFiles(
    deps.parseFileTrace(await readFile(trace, "utf8")),
    {
      bracket: run.driven.bracket,
      workspace: dir,
      roles: new Map(
        run.driven.extensionHost.tids.map((tid) => [tid, "extension-host"]),
      ),
    },
  );
  if (files.violations.length)
    problems.push(
      `file access during refusal: ${JSON.stringify(files.violations.slice(0, 5))}`,
    );
  const after = selectionIdle("after the commands", {
    ports: await closedPorts([49191], deps.portClosed),
    under: run.driven.under ?? [],
    snapshot: run.driven.snapshot ?? [],
    editor: run.driven.editor ?? [],
  });
  if (problems.length) throw new Error(problems.join("; "));
  // The whole machine's process list stays out of the record (review R2):
  // only the verdict and the editor tooling it found are kept.
  const { snapshot, under, editor, ...driven } = run.driven;
  return {
    ...run,
    driven,
    detail: {
      viewText: run.driven.viewText,
      launch,
      startup,
      turnedOn,
      hostRestarted,
      activated,
      files,
      after,
      bracket: run.driven.bracket,
    },
  };
}

/**
 * The refusal gate's negative control: the same copy in a trusted window,
 * where one Refresh must activate the product and trip the file rule. A gate
 * that cannot fail here proves nothing in Restricted Mode.
 */
export async function refusalControl(deps, outside, workspace) {
  const trace = join(outside, "control.trace");
  const run = await deps.controlRun({
    workspace,
    scratch: deps.scratch("restricted-control"),
    drive: deps.driveControl,
    wrap: fileTracing(trace),
  });
  const activated = await deps.productActivated(run.dirs.user);
  const result = deps.classifyFiles(
    deps.parseFileTrace(await readFile(trace, "utf8")),
    {
      bracket: run.driven.bracket,
      workspace,
      roles: new Map(
        run.driven.extensionHost.tids.map((tid) => [tid, "extension-host"]),
      ),
    },
  );
  if (!activated || result.violations.length === 0)
    throw new Error("The trusted control did not trip the refusal gate");
  return { activated, violations: result.violations.length };
}

/** The strace wrapper for file access during a refusal run. */
export function fileTracing(path) {
  return (command, args) => [
    "strace",
    [
      "-f",
      "-ttt",
      "-qq",
      "-e",
      "trace=openat,newfstatat,statx,readlink,readlinkat,access,faccessat2",
      "-o",
      path,
      command,
      ...args,
    ],
  ];
}

/**
 * Classifies a refusal run's file trace: the driver bracketed its command
 * invocations and named the extension host's threads.
 */
export async function refusalFiles(deps, trace, driven, workspace, userDir) {
  if (await deps.productActivated(userDir))
    throw new Error("The product activated in a refusal context");
  if (!driven.bracket || !driven.extensionHost)
    throw new Error(
      "The refusal run did not record its bracket and extension host",
    );
  const roles = new Map(
    driven.extensionHost.tids.map((tid) => [tid, "extension-host"]),
  );
  const result = deps.classifyFiles(
    deps.parseFileTrace(await readFile(trace, "utf8")),
    { bracket: driven.bracket, workspace, roles },
  );
  if (result.violations.length)
    throw new Error(
      `File access during refusal: ${JSON.stringify(result.violations.slice(0, 5))}`,
    );
  return result;
}

/**
 * The crash lane (S16): a live workspace run whose extension host is killed.
 * Records what the editor showed and which application processes survived,
 * reopens the profile to prove nothing was recovered or reattached, then
 * cleans up only revalidated recorded process groups under the fixtures.
 */
export async function crashFixture(name, deps) {
  const dir = await deps.restoreFixture(name);
  const fixture = deps.fixtureExpectation(name, dir);
  const ports = fixture.workspace ? [49191, 23101, 23102] : [49191];
  const busy = Object.entries(await closedPorts(ports, deps.portClosed)).filter(
    ([, closed]) => !closed,
  );
  if (busy.length)
    throw new Error(
      `Ports ${busy.map(([port]) => port).join(", ")} are in use`,
    );
  const first = await deps.hostRun({
    workspace: dir,
    scratch: deps.scratch(`crash-${name}`),
    drive: (session) => deps.driveCrash(session, fixture),
  });
  const { records, extensionHost } = first.driven;
  if (!extensionHost)
    throw new Error("The extension host was not identified before the crash");
  const survivors = (
    await Promise.all(
      records.map(async (record) => {
        const now = await deps.processRecord(record.pid);
        return now && now.startTime === record.startTime ? now : null;
      }),
    )
  ).filter(Boolean);
  // Survivors are stopped even when reopening fails, so they cannot hold
  // ports for later lanes; the reopening error is the one reported.
  let reopened, cleanup;
  try {
    reopened = await deps.hostRun({
      workspace: dir,
      reuse: first.dirs,
      drive: (session) => deps.driveReopen(session),
    });
  } finally {
    try {
      cleanup = await deps.revalidatedCleanup(survivors, deps.fixturesRoot);
    } catch (error) {
      if (reopened !== undefined) throw error;
      console.error(`crash cleanup after a failed reopen: ${error.message}`);
    }
  }
  const end = {
    ports: await closedPorts(ports, deps.portClosed),
    processes: await deps.processesUnder(dir),
  };
  if (Object.values(end.ports).includes(false) || end.processes.length)
    throw new Error(`After cleanup the launch left ${JSON.stringify(end)}`);
  return {
    fixture: name,
    startedAt: first.startedAt,
    endedAt: reopened.endedAt,
    dirs: first.dirs,
    survivors: [...first.survivors, ...reopened.survivors],
    crash: {
      extensionHost,
      recorded: records.length,
      afterCrash: first.driven.afterCrash,
    },
    applicationSurvivors: survivors.map(({ pid, cmdline }) => ({
      pid,
      command: cmdline.slice(0, 120),
    })),
    reopened: reopened.driven,
    cleanup,
    end,
  };
}

/**
 * The stress lane: a standalone fixture with the stress overlay enabled, the
 * extension host's inspector open for heap samples, and the fixed workload.
 * A breach throws with the measurements attached, so the caller can rerun
 * once and keep both.
 */
export async function stressFixture(name, deps) {
  const dir = await deps.restoreFixture(name);
  const fixture = deps.fixtureExpectation(name, dir);
  const appPort = await deps.freePort();
  const inspectPort = await deps.freePort();
  const ports = [49191, appPort];
  const busy = Object.entries(await closedPorts(ports, deps.portClosed)).filter(
    ([, closed]) => !closed,
  );
  if (busy.length)
    throw new Error(
      `Ports ${busy.map(([port]) => port).join(", ")} are in use`,
    );
  const run = await deps.hostRun({
    workspace: dir,
    scratch: deps.scratch(`stress-${name}`),
    // 1,000 paced actions, the burst, Clears, reopens and a 30 s settle.
    timeoutMs: 30 * 60_000,
    extraEnv: { PORT: String(appPort), SETU_D04_STRESS: "1" },
    wrap: (command, args) => [
      command,
      [`--inspect-extensions=${inspectPort}`, ...args],
    ],
    drive: (session) =>
      deps.driveStress(session, fixture, {
        http: deps.httpStatus(appPort),
        appPort,
        inspectPort,
      }),
  });
  const driven = run.driven;
  const measure = {
    latencies: driven.latencies,
    rss: driven.rss,
    heap: driven.heap,
    quality: deps.parseQuality(driven.quality),
    burst: driven.burst,
    staleAfterClear: driven.staleAfterClear,
  };
  const summary = {
    actions: driven.latencies.length,
    p95LatencyMs: Math.round(deps.percentile(driven.latencies, 95) ?? -1),
    maxLatencyMs: Math.round(Math.max(...driven.latencies, 0)),
    rss: driven.rss,
    heap: driven.heap,
    quality: measure.quality,
    burst: driven.burst,
    frames: driven.frames,
    load: driven.loaded,
  };
  const end = {
    ports: await closedPorts(ports, deps.portClosed),
    processes: await deps.processesUnder(dir),
  };
  const problems = deps.evaluateStress(measure);
  if (Object.values(end.ports).includes(false) || end.processes.length)
    problems.push(`after Stop the launch left ${JSON.stringify(end)}`);
  if (problems.length) {
    const error = new Error(problems.join("; "));
    error.measure = summary;
    throw error;
  }
  return {
    fixture: name,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    dirs: run.dirs,
    survivors: run.survivors,
    ...summary,
    end,
  };
}

/** Runs a lane; a measured breach is rerun once and both results kept. */
export async function rerunOnce(lane) {
  try {
    return await lane();
  } catch (first) {
    if (!first.measure) throw first;
    try {
      return {
        ...(await lane()),
        outlier: { problems: first.message, measure: first.measure },
      };
    } catch (second) {
      second.message = `${second.message} (first run: ${first.message})`;
      second.measure = { first: first.measure, second: second.measure };
      throw second;
    }
  }
}

/** A loopback TCP canary: records every connection and answers nothing. */
export function canary(create = createServer, attribute = null) {
  const hits = [];
  const server = create((socket) => {
    const hit = { at: new Date().toISOString(), request: null, pid: null };
    hits.push(hit);
    // Attributed while the connection is open (review F3): the peer's port
    // names its socket, and the socket its process.
    const attributed = attribute
      ? attribute(socket.remotePort, socket.localPort).then(
          (pid) => (hit.pid = pid),
          () => {},
        )
      : Promise.resolve();
    const destroy = () => void attributed.then(() => socket.destroy());
    // Keep only the request line's method and target host: enough to name
    // what tried to leave, never a body or credential.
    socket.once("data", (chunk) => {
      const line = chunk.toString("latin1").split("\r\n")[0] ?? "";
      const [method, target] = line.split(" ");
      // CONNECT names host:port; other methods name an absolute URL.
      let host = target ?? "";
      if (method !== "CONNECT")
        try {
          host = new URL(target).host;
        } catch {
          host = host.split("/")[0];
        }
      hit.request = `${method ?? ""} ${host}`.slice(0, 200);
      destroy();
    });
    setTimeout(destroy, 2000);
  });
  return new Promise((resolveCanary, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () =>
      resolveCanary({
        port: server.address().port,
        hits,
        close: () => new Promise((r) => server.close(() => r())),
      }),
    );
  });
}

/** `value` as one POSIX shell word. */
export const shellQuote = (value) =>
  `'${String(value).replaceAll("'", "'\\''")}'`;

/** A recorder standing in for xdg-open: it appends each URL it is given. */
export async function linkRecorder(dir) {
  const bin = join(dir, "bin");
  const log = join(dir, "opened.txt");
  await rm(dir, { recursive: true, force: true });
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, "xdg-open"),
    `#!/bin/sh\nprintf '%s\\n' "$@" >> ${shellQuote(log)}\n`,
    { mode: 0o755 },
  );
  return {
    bin,
    log,
    read: async () =>
      (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean),
  };
}

/** Documentation destinations the panel may open (the auditor's allowlist). */
export const DOCUMENTATION =
  /^https:\/\/github\.com\/setu-ts\/(?:setu-ts-devtool\/blob\/main|setu-ts\/blob\/[0-9a-f]{40})\/docs\/[a-z0-9-]+\.md$/;

/** The documentation URL the egress lane opens from the panel. */
export const SECURITY_DOC =
  "https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md";

/**
 * Whether an editor's link protection trusts a URL, by VS Code's rules for
 * `linkProtectionTrustedDomains`: an entry names a scheme and host, `*.`
 * matches any subdomain, and a path, when present, is a prefix.
 */
export function linkTrusted(url, domains) {
  const target = new URL(url);
  return domains.some((entry) => {
    if (entry === "*") return true;
    const match = /^([a-z]+):\/\/([^/]+)(\/.*)?$/i.exec(entry);
    if (!match || match[1].toLowerCase() + ":" !== target.protocol)
      return false;
    const host = match[2].toLowerCase();
    const hostOk = host.startsWith("*.")
      ? target.host.endsWith(host.slice(1))
      : target.host === host;
    const path = match[3] ?? "/";
    return hostOk && target.pathname.startsWith(path);
  });
}

/** The documentation subtest: exactly one allowlisted HTTPS URL, no query or fragment. */
export function checkOpened(urls) {
  if (urls.length !== 1)
    throw new Error(`The link handler received ${urls.length} URLs`);
  const [url] = urls;
  if (!DOCUMENTATION.test(url) || url.includes("?") || url.includes("#"))
    throw new Error(`The link handler received ${url}`);
  return url;
}

/**
 * The egress lane for one fixture: the editor runs under strace with every
 * proxy variable pointing at a canary; the driver performs the trusted
 * workflow, hostile webview requests at a second canary and the
 * documentation link. The extension host may reach only the diagnostics port.
 */
export async function egressFixture(name, deps) {
  const dir = await deps.restoreFixture(name);
  const fixture = deps.fixtureExpectation(name, dir);
  const appPort = fixture.workspace ? 23101 : await deps.freePort();
  const scratch = deps.scratch(`egress-${name}`);
  await mkdir(scratch, { recursive: true });
  const trace = join(scratch, "..", `egress-${name}.trace`);
  const snapshots = [];
  // Each listener is closed by the finally below, including when a later
  // acquisition fails.
  let proxy, csp;
  try {
    proxy = await deps.canary();
    csp = await deps.canary();
    const recorder = await deps.linkRecorder(
      join(scratch, "..", `egress-${name}-recorder`),
    );
    const proxyUrl = `http://127.0.0.1:${proxy.port}`;
    const run = await deps.hostRun({
      workspace: dir,
      scratch,
      extraEnv: {
        PORT: String(appPort),
        PATH: `${recorder.bin}:${process.env.PATH ?? ""}`,
        HTTP_PROXY: proxyUrl,
        HTTPS_PROXY: proxyUrl,
        ALL_PROXY: proxyUrl,
        http_proxy: proxyUrl,
        https_proxy: proxyUrl,
        all_proxy: proxyUrl,
        NO_PROXY: "",
        no_proxy: "",
      },
      wrap: (command, args) => [
        "strace",
        [
          "-f",
          "-yy",
          "-qq",
          "-e",
          // Spawns and execs too: threads are attributed to their process,
          // and the product's helper programs to the product (review R4).
          "trace=connect,sendto,sendmsg,clone,clone3,fork,vfork,execve",
          "-o",
          trace,
          command,
          ...args,
        ],
      ],
      drive: (session) =>
        deps.driveEgress(
          session,
          fixture,
          deps.httpStatus(appPort),
          `http://127.0.0.1:${csp.port}`,
          async () => snapshots.push(await deps.procSnapshot()),
        ),
    });
    const seen = snapshots.map((snapshot) => deps.rolesFrom(snapshot));
    const extensionHost = seen.flatMap((found) => found.extensionHosts)[0];
    const supervisors = [
      ...new Set(seen.flatMap((found) => found.supervisors)),
    ];
    const traceText = await readFile(trace, "utf8");
    const roles = deps.mergeRoles([
      deps.rolesFromTrace(deps.threadGroups(traceText), {
        extensionHost,
        supervisors,
      }),
      ...seen.map((found) => found.roles),
    ]);
    const traffic = deps.classify(deps.parseTrace(traceText), {
      roles,
      diagnosticsPort: fixture.diagnosticsPort,
      canaries: [csp.port],
      productCanaries: [proxy.port],
    });
    const opened = await recorder.read();
    const problems = [];
    if (![...roles.values()].includes("extension-host"))
      problems.push("the extension host was never identified");
    if (traffic.extensionHost.length === 0)
      problems.push("the extension host never reached the diagnostics port");
    if (traffic.violations.length)
      problems.push(`violations ${JSON.stringify(traffic.violations)}`);
    // Every proxy connection must be attributed to a process, and none may
    // be the product's (review F3); the editor platform's own are recorded.
    // A connection abandoned before /proc could name its socket is attributed
    // by the trace instead: strace follows the whole editor tree, so each
    // such hit must be matched by a traced connect() to the proxy port from
    // the platform (the product's would be a violation above).
    const traced = traffic.platformProxy
      .filter(({ port }) => port === proxy.port)
      .reduce((sum, { count }) => sum + count, 0);
    const named = proxy.hits.filter(
      ({ pid }) => pid !== null && (roles.get(pid) ?? "editor") === "editor",
    ).length;
    let fromTrace = Math.max(0, traced - named);
    for (const hit of proxy.hits) {
      let role = hit.pid === null ? null : (roles.get(hit.pid) ?? "editor");
      if (role === null && fromTrace > 0) {
        fromTrace--;
        role = "editor (by trace)";
      }
      hit.role = role;
      if (role === null)
        problems.push(
          `an unattributed proxy connection (${hit.request ?? "no request"}; hits ${JSON.stringify(proxy.hits)}, ${traced} traced platform connects to port ${proxy.port})`,
        );
      else if (!role.startsWith("editor"))
        problems.push(
          `the ${role} used the proxy (${hit.request ?? "no request"})`,
        );
    }
    if (csp.hits.length)
      problems.push(`${csp.hits.length} webview canary connections`);
    const hostile = run.driven.hostile;
    for (const [kind, outcome] of Object.entries(hostile))
      if (!String(outcome).startsWith("blocked"))
        problems.push(`webview ${kind} ${outcome}`);
    let url = null;
    try {
      url = checkOpened(opened);
    } catch (error) {
      problems.push(error.message);
    }
    if (problems.length) throw new Error(problems.join("; "));
    return {
      fixture: name,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      survivors: run.survivors,
      dirs: run.dirs,
      traffic,
      threads: roles.size,
      proxyRequests: proxy.hits.map(({ request, pid, role }) => ({
        request: request ?? "no request",
        pid,
        role,
      })),
      webviewHits: csp.hits.length,
      hostile,
      documentation: {
        url,
        confirmation: run.driven.confirmation,
        editorTrustsHost: run.driven.editorTrustsHost ?? false,
      },
    };
  } finally {
    await proxy?.close();
    await csp?.close();
  }
}

/**
 * The normal-cleanup summary (process/<product>-normal.json) from the trusted
 * lanes: for each fixture, the ports and processes after the window closed
 * and after Stop, and any editor survivors.
 */
export function normalCleanup(outcomes, { editorKeepsRunning = false } = {}) {
  const fixtures = outcomes.map(({ name, run, error }) =>
    error
      ? { lane: name, error }
      : {
          lane: name,
          afterClose: run.afterClose,
          end: run.end,
          editorSurvivors: run.survivors,
          editorSurvivorRecords: run.survivorRecords ?? [],
        },
  );
  const clean = (state) =>
    state &&
    !Object.values(state.ports).includes(false) &&
    state.processes.length === 0;
  const pass =
    outcomes.length > 0 &&
    fixtures.every(
      (fixture) =>
        !fixture.error &&
        clean(fixture.afterClose) &&
        clean(fixture.end) &&
        // An editor that stays up after its last window (Cursor, by design,
        // with or without the extension) is recorded, not failed; the
        // product's own ports and processes must still be gone.
        (editorKeepsRunning || fixture.editorSurvivors.length === 0),
    );
  const runs = outcomes.filter(({ run }) => run).map(({ run }) => run);
  return {
    result: pass ? "pass" : "fail",
    startedAt: runs[0]?.startedAt,
    endedAt: runs.at(-1)?.endedAt,
    detail: { editorKeepsRunning, fixtures },
  };
}

/** The measured values a record carries in its bounds field (review F11). */
export function measuredBounds(context, run) {
  if (!run) return {};
  if (context === "stress")
    return {
      p95LatencyMs: run.p95LatencyMs,
      maxLatencyMs: run.maxLatencyMs,
      rssDeltaMiB:
        Math.round(((run.rss.settled - run.rss.baseline) / 1048576) * 10) / 10,
      heapDeltaMiB:
        Math.round(((run.heap.settled - run.heap.baseline) / 1048576) * 10) /
        10,
    };
  if (context === "egress")
    return {
      extensionHostConnections: run.traffic.extensionHost.reduce(
        (sum, entry) => sum + entry.count,
        0,
      ),
      violations: run.traffic.violations.length,
    };
  return {};
}

/** Writes one lane's record; returns its path. */
export async function writeEvidence(
  root,
  product,
  name,
  record,
  area = "hosts",
) {
  const dir =
    area === "hosts"
      ? join(root, EVIDENCE, "hosts", product)
      : join(root, EVIDENCE, area);
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${name}.json`);
  await writeFile(path, JSON.stringify(record, null, 2) + "\n");
  return path;
}

/* c8 ignore start -- wires the tested lanes to the real editor, network and disk */
async function main() {
  const root = process.cwd();
  const host = await import("./host-vsix.mjs");
  const drive = await import("./drive-editor.mjs");
  const { readEntries } = await import("./package-vsix.mjs");
  const { validateEvidence } = await import("./evidence.mjs");
  const { chromium } = await import("playwright-core");
  const { product, contexts } = parseArgs(
    process.argv.slice(2),
    Object.keys(host.PRODUCTS),
    host.CONTEXTS,
  );
  const executable = process.env.SETU_TEST_EDITOR;
  if (!executable)
    throw new Error("Set SETU_TEST_EDITOR to the editor's executable");
  const vsix = resolve(root, ".tmp/release/d04/setu-ts-devtool-0.0.1.vsix");
  const candidateSha256 = createHash("sha256")
    .update(await readFile(vsix))
    .digest("hex");
  const provenance = JSON.parse(
    await readFile(
      resolve(root, ".tmp/framework-published/provenance.json"),
      "utf8",
    ),
  );
  const sourceCommit = spawnSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).stdout.trim();
  const editor = await host.editorIdentity(executable);
  const npmEnv = await (
    await import("./prepare-published-framework.mjs")
  ).npmEnvironment(root);
  let runtime = null;
  const hostRun = (context) => async (options) => {
    // A free debugging port per run, checked closed (review F10).
    const cdpPort = await freePort();
    if (!(await host.portClosed(cdpPort)))
      throw new Error(`Debugging port ${cdpPort} is in use`);
    const run = await host.hostRun({
      executable,
      vsix,
      context,
      readEntries,
      cdpPort,
      productArgs: host.PRODUCTS[product].args,
      sharedData: host.PRODUCTS[product].sharedData === true,
      ...options,
    });
    return run;
  };
  const attachAnd = (steps) => async (session) => {
    const port = session.cdpPort;
    const { browser, page } = await drive.attach(port, chromium);
    try {
      // Every session must be the product named by --product (review F1);
      // identified once the window exists, as its renderer names the app path.
      const identity = await host.editorRuntime(await session.owned());
      if (identity.appName !== host.PRODUCTS[product].appName)
        throw new Error(
          `--product ${product} drove ${JSON.stringify(identity.appName)}, not ${JSON.stringify(host.PRODUCTS[product].appName)}`,
        );
      runtime = {
        ...identity,
        buildKey: `${identity.appName}+${identity.version}+${identity.commit}`,
      };
      const result = await steps(page);
      await drive.closeWindow(page, browser);
      return result;
    } catch (error) {
      await page
        .screenshot({
          path: resolve(
            root,
            EVIDENCE,
            `hosts/${product}/failure-${Date.now()}.png`,
          ),
        })
        .catch(() => {});
      throw error;
    }
  };
  const record = async (context, name, started, run, detail, result) => {
    // The web lane runs the VS Code web build of the qualified commit in
    // Playwright's Chromium, not the desktop editor under test.
    const identity =
      context === "web"
        ? {
            product: "vscode-web",
            version: editor.version,
            commit: web.WEB_COMMIT,
          }
        : { product, ...editor, ...(runtime ?? {}) };
    const evidence = host.hostEvidence({
      candidateSha256,
      provenance,
      sourceCommit,
      command:
        context in LANE_SCRIPTS
          ? ["npm", "run", LANE_SCRIPTS[context], "--", "--product", product]
          : [
              "npm",
              "run",
              "test:host:vsix",
              "--",
              "--product",
              product,
              `--${context}`,
            ],
      result,
      identity,
      context:
        context === "web"
          ? "web"
          : context in LANE_SCRIPTS
            ? "trusted"
            : context,
      startedAt: run?.startedAt ?? started,
      endedAt: run?.endedAt ?? new Date().toISOString(),
      // The web lane drives no desktop editor: an earlier lane's runtime in
      // the same invocation is not its own.
      detail: {
        editor,
        runtime: context === "web" ? null : runtime,
        ...detail,
      },
      cleanup: (run?.survivors ?? []).length
        ? "survivors-recorded"
        : run
          ? "complete"
          : "not-applicable",
      bounds: measuredBounds(context, run),
      validate: validateEvidence,
    });
    const path =
      context === "egress"
        ? await writeEvidence(
            root,
            null,
            `${product}-${name.replace(/^egress-/, "trusted-")}`,
            evidence,
            "network",
          )
        : context === "crash"
          ? await writeEvidence(
              root,
              null,
              `${product}-${name}`,
              evidence,
              "process",
            )
          : context === "stress"
            ? await writeEvidence(root, null, product, evidence, "stress")
            : context === "web"
              ? await writeEvidence(root, "web", "web", evidence)
              : await writeEvidence(root, product, name, evidence);
    console.log(`${result.toUpperCase()} ${context} ${name}: ${path}`);
  };
  const network = await import("./audit-network.mjs");
  // The hostile labels the fixture overlay approves (framework-acceptable ones).
  const approvedLabels = JSON.parse(
    await readFile(
      resolve(root, "test/fixtures/release/hostile-labels.json"),
      "utf8",
    ),
  )
    .filter((label) => !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(label))
    .map((label) => `/labels/${label}`);
  /** The application's processes while Live, recorded for revalidation. */
  const liveApplication = async () => {
    const { application } = network.rolesFrom(await host.procSnapshot());
    return (
      await Promise.all(application.map((pid) => host.processRecord(pid)))
    ).filter(Boolean);
  };
  /** Recorded processes still alive with the same start time. */
  const stillRunning = async (records) =>
    (
      await Promise.all(
        records.map(async (record) =>
          (await host.processRecord(record.pid))?.startTime === record.startTime
            ? record.pid
            : null,
        ),
      )
    ).filter((pid) => pid !== null);
  /** Binds a loopback port until released, to make a launch fail. */
  const occupy = async (port) => {
    const { createServer: server } = await import("node:net");
    const holder = server();
    await new Promise((resolveListen, reject) => {
      holder.once("error", reject);
      holder.listen(port, "127.0.0.1", resolveListen);
    });
    return () =>
      new Promise((resolveClose) => holder.close(() => resolveClose()));
  };
  const stress = await import("./stress-vsix.mjs");
  const web = await import("./web-vsix.mjs");
  let failed = false;
  for (const context of contexts) {
    const deps = {
      hostRun: hostRun(context),
      scratch: (name) =>
        resolve(root, ".tmp/release/d04/profiles", product, name),
      // The extension host is named and the invocations bracketed, for the
      // file trace.
      driveRefusal: (session) =>
        attachAnd(async (page) => {
          // The extension host opens its log shortly after the window.
          const extensionHost = await drive.until(
            async () =>
              (await host.extensionHost(await session.owned())) ?? undefined,
            { timeoutMs: 30_000, what: "the extension host" },
          );
          const start = Date.now() / 1000;
          const result = await drive.driveRefusal(page);
          return {
            ...result,
            bracket: [start, Date.now() / 1000],
            extensionHost,
          };
        })(session),
      classifyFiles: network.classifyFiles,
      parseFileTrace: network.parseFileTrace,
      productActivated: host.productActivated,
      ...(context === "restricted"
        ? {
            controlRun: hostRun("trusted"),
            driveControl: (session) =>
              attachAnd(async (page) => {
                const extensionHost = await drive.until(
                  async () =>
                    (await host.extensionHost(await session.owned())) ??
                    undefined,
                  { timeoutMs: 30_000, what: "the extension host" },
                );
                const start = Date.now() / 1000;
                if (!(await drive.runCommand(page, "refresh")))
                  throw new Error("The control's palette has no Refresh");
                // A traced editor is slow: leave the scan time to finish.
                await new Promise((resolveWait) =>
                  setTimeout(resolveWait, 10_000),
                );
                return { bracket: [start, Date.now() / 1000], extensionHost };
              })(session),
          }
        : {}),
    };
    const fixtureDeps = {
      processRecord: host.processRecord,
      procSnapshot: () => host.procSnapshot(),
      restoreFixture: (fixture) =>
        host.restoreFixture(
          resolve(root, FIXTURES),
          provenance,
          fixture,
          host.editorEnvironment(process.env, npmEnv),
        ),
      fixtureExpectation: host.fixtureExpectation,
      freePort: () => freePort(),
      portClosed: (port) => host.portClosed(port),
      processesUnder: host.processesUnder,
      httpStatus: (port) => httpStatus(port),
    };
    const egressDeps = {
      ...deps,
      ...fixtureDeps,
      canary: () =>
        canary(undefined, (peer, local) => host.socketOwner(peer, local)),
      threadGroups: network.threadGroups,
      rolesFromTrace: network.rolesFromTrace,
      linkRecorder,
      procSnapshot: () => host.procSnapshot(),
      parseTrace: network.parseTrace,
      classify: network.classify,
      rolesFrom: network.rolesFrom,
      mergeRoles: network.mergeRoles,
      driveEgress: (session, fixture, http, cspUrl, sample) =>
        attachAnd(async (page) => {
          await drive.selectProject(page, fixture.label);
          const timer = setInterval(() => void sample(), 250);
          try {
            await drive.launchSelected(page, fixture);
            await sample();
            const workflow = await drive.inspectWorkflow(page, http);
            const frame = await drive.inspectionFrame(page);
            const hostile = await drive.hostileWebview(frame, cspUrl);
            const editorTrustsHost = linkTrusted(
              SECURITY_DOC,
              runtime.trustedLinkDomains ?? [],
            );
            const confirmation = await drive.openDocumentation(
              page,
              frame,
              "Security",
              { expectDialog: !editorTrustsHost },
            );
            await new Promise((resolveWait) => setTimeout(resolveWait, 2000));
            return { workflow, hostile, confirmation, editorTrustsHost };
          } finally {
            clearInterval(timer);
          }
        })(session),
    };
    const crashDeps = {
      ...deps,
      ...fixtureDeps,
      processRecord: host.processRecord,
      revalidatedCleanup: host.revalidatedCleanup,
      fixturesRoot: resolve(root, FIXTURES),
      driveCrash: (session, fixture) =>
        attachAnd(async (page) => {
          await drive.selectProject(page, fixture.label);
          await drive.launchSelected(page, fixture);
          const snapshot = await host.procSnapshot();
          const { extensionHosts, application } = network.rolesFrom(snapshot);
          const owned = await session.owned();
          const extensionHost =
            extensionHosts.find((pid) => owned.includes(pid)) ?? null;
          const records = (
            await Promise.all(application.map((pid) => host.processRecord(pid)))
          ).filter(Boolean);
          if (extensionHost === null) return { records, extensionHost };
          process.kill(extensionHost, "SIGKILL");
          await drive.until(
            async () => (await drive.statusText(page)) !== "Setu: Live",
            {
              timeoutMs: 30_000,
              what: "the session to end with its extension host",
            },
          );
          await new Promise((resolveWait) => setTimeout(resolveWait, 5000));
          const under = await host.processesUnder(fixture.expected.directory);
          return {
            records,
            extensionHost,
            afterCrash: {
              status: await drive.statusText(page),
              notifications: await drive.notifications(page),
              processesUnder: (
                await Promise.all(under.map((pid) => host.processRecord(pid)))
              )
                .filter(Boolean)
                .map(({ pid, cmdline }) => ({
                  pid,
                  command: cmdline.slice(0, 120),
                })),
            },
          };
        })(session),
      driveReopen: (session) =>
        attachAnd((page) => drive.nothingRestored(page))(session),
    };
    const stressDeps = {
      ...deps,
      ...fixtureDeps,
      parseQuality: stress.parseQuality,
      percentile: stress.percentile,
      evaluateStress: stress.evaluateStress,
      driveStress: (session, fixture, { http, appPort, inspectPort }) =>
        attachAnd(async (page) => {
          await drive.selectProject(page, fixture.label);
          await drive.launchSelected(page, fixture);
          const extensionHost = await drive.until(
            async () =>
              (await host.extensionHost(await session.owned())) ?? undefined,
            { timeoutMs: 30_000, what: "the extension host" },
          );
          const heap = await stress.heapProbe(inspectPort);
          const rss = stress.sampler(() => stress.rssBytes(extensionHost.pid));
          const heapSamples = stress.sampler(() => heap.sample());
          const windows = {};
          const wait = (ms) =>
            new Promise((resolveWait) => setTimeout(resolveWait, ms));
          try {
            const result = await drive.stressWorkflow(page, {
              http,
              // 50,000 requests over about the action phase (1,000 paced
              // actions), so the host receives and evicts.
              loadRun: () => stress.load(appPort, { ratePerSecond: 400 }),
              hooks: {
                baseline: async () => {
                  const from = Date.now();
                  await wait(5000);
                  windows.baseline = [from, Date.now()];
                },
                settle: async () => {
                  await wait(30_000);
                  windows.settled = [Date.now() - 5000, Date.now()];
                },
              },
            });
            const mean = (samples, window) =>
              stress.meanBetween(samples.values, ...window);
            return {
              ...result,
              rss: {
                baseline: mean(rss, windows.baseline),
                settled: mean(rss, windows.settled),
                samples: rss.values.length,
              },
              heap: {
                baseline: mean(heapSamples, windows.baseline),
                settled: mean(heapSamples, windows.settled),
                samples: heapSamples.values.length,
              },
            };
          } finally {
            rss.stop();
            heapSamples.stop();
            heap.close();
          }
        })(session),
    };
    const webLaneRun = async () => {
      process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve(
        root,
        ".tmp/ms-playwright",
      );
      return web.webLane({
        scratch: deps.scratch,
        entries: await readEntries(await readFile(vsix)),
        source: resolve(root, FIXTURES, "d04-deno"),
        dataDir: resolve(root, ".tmp/vscode-test-web"),
        freePort: () => freePort(),
        startServer: (options) => web.startServer(options),
        launchBrowser: () => chromium.launch({ headless: true }),
        settle: () =>
          new Promise((resolveWait) => setTimeout(resolveWait, 6000)),
        driveRefusal: (page) => drive.driveRefusal(page),
      });
    };
    const lanes =
      context === "web"
        ? [["web", webLaneRun]]
        : context === "stress"
          ? [
              [
                "stress-d04-deno",
                () => rerunOnce(() => stressFixture("d04-deno", stressDeps)),
              ],
            ]
          : context === "crash"
            ? ["d04-deno-ws", "d04-node-ws"].map((name) => [
                `crash-${name}`,
                () => crashFixture(name, crashDeps),
              ])
            : context === "egress"
              ? ["d04-deno", "d04-node"].map((name) => [
                  `egress-${name}`,
                  () => egressFixture(name, egressDeps),
                ])
              : context === "trusted"
                ? TRUSTED_FIXTURES.map((name) => [
                    `trusted-${name}`,
                    () =>
                      trustedFixture(name, {
                        ...deps,
                        ...fixtureDeps,
                        driveFirst: (session, fixture, http, checks) =>
                          attachAnd(async (page) => {
                            await drive.selectProject(page, fixture.label);
                            // Selection starts nothing (review F8).
                            const afterSelect = await checks.selected(
                              "after Select",
                              await session.owned(),
                            );
                            const scope = await drive.launchSelected(
                              page,
                              fixture,
                            );
                            const applicationRecords = await liveApplication();
                            return {
                              afterSelect,
                              scope,
                              applicationRecords,
                              workflow: await drive.inspectWorkflow(
                                page,
                                http,
                                approvedLabels,
                              ),
                            };
                          })(session),
                        driveRestart: (session, fixture, http) =>
                          attachAnd((page) =>
                            drive.restartWorkflow(page, fixture, http, () =>
                              occupy(fixture.diagnosticsPort),
                            ),
                          )(session),
                        stillRunning: (records) => stillRunning(records),
                      }),
                  ])
                : [
                    [
                      context,
                      () =>
                        context === "restricted"
                          ? restrictedLane(deps)
                          : context === "trust-off"
                            ? trustOffLane({
                                ...deps,
                                ...fixtureDeps,
                                driveTrustOff: (session) =>
                                  attachAnd(async (page) => {
                                    const extensionHost = await drive.until(
                                      async () =>
                                        (await host.extensionHost(
                                          await session.owned(),
                                        )) ?? undefined,
                                      {
                                        timeoutMs: 30_000,
                                        what: "the extension host",
                                      },
                                    );
                                    // Review S1: the product activates when
                                    // the editor starts, before any command.
                                    const startup = await drive.until(
                                      async () => {
                                        const events =
                                          await host.productActivations(
                                            session.dirs.user,
                                          );
                                        return events.length
                                          ? events
                                          : undefined;
                                      },
                                      {
                                        timeoutMs: 30_000,
                                        what: "the product's activation",
                                      },
                                    );
                                    const start = Date.now() / 1000;
                                    const result =
                                      await drive.trustOffWorkflow(page);
                                    // Review R1: trust turned on, the
                                    // editor's restart declined.
                                    const settings = join(
                                      session.dirs.user,
                                      "User/settings.json",
                                    );
                                    const turnedOn =
                                      await drive.trustTurnedOnWorkflow(
                                        page,
                                        async () => {
                                          const value = JSON.parse(
                                            await readFile(settings, "utf8"),
                                          );
                                          value[
                                            "security.workspace.trust.enabled"
                                          ] = true;
                                          await writeFile(
                                            settings,
                                            JSON.stringify(value, null, 2),
                                          );
                                        },
                                      );
                                    // Review S1: an extension-host restart
                                    // is not a restart of the editor.
                                    const hostRestarted =
                                      await drive.hostRestartedWorkflow(
                                        page,
                                        () =>
                                          drive.until(
                                            async () => {
                                              const next =
                                                await host.extensionHost(
                                                  await session.owned(),
                                                );
                                              return next &&
                                                next.pid !== extensionHost.pid
                                                ? next
                                                : undefined;
                                            },
                                            {
                                              timeoutMs: 60_000,
                                              what: "a new extension host",
                                            },
                                          ),
                                      );
                                    const bracket = [start, Date.now() / 1000];
                                    // Read while the window is open: the
                                    // editor's processes are the tooling roots.
                                    return {
                                      ...result,
                                      startup,
                                      turnedOn,
                                      hostRestarted,
                                      bracket,
                                      extensionHost,
                                      editor: await session.owned(),
                                      snapshot: await host.procSnapshot(),
                                      under: await host.processesUnder(
                                        session.workspace ?? "",
                                      ),
                                    };
                                  })(session),
                              })
                            : virtualLane(deps),
                    ],
                  ];
    const outcomes = [];
    for (const [name, lane] of lanes) {
      const started = new Date().toISOString();
      try {
        const run = await lane();
        const { dirs, ...detail } = run;
        await record(context, name, started, run, detail, "pass");
        outcomes.push({ name, run });
        if (dirs) await rm(dirs.scratch, { recursive: true, force: true });
      } catch (error) {
        outcomes.push({ name, error: error.message });
        failed = true;
        await record(
          context,
          name,
          started,
          null,
          {
            error: error.message,
            measure: error.measure ?? null,
            editorLog: error.editorLog?.slice(-4000) ?? null,
          },
          "fail",
        );
      }
    }
    if (context === "trusted") {
      const normal = normalCleanup(outcomes, {
        editorKeepsRunning: host.PRODUCTS[product].keepsRunning === true,
      });
      if (normal.result === "fail") failed = true;
      const evidence = host.hostEvidence({
        candidateSha256,
        provenance,
        sourceCommit,
        command: [
          "npm",
          "run",
          "test:host:vsix",
          "--",
          "--product",
          product,
          "--trusted",
        ],
        result: normal.result,
        identity: { product, ...editor, ...(runtime ?? {}) },
        context: "trusted",
        startedAt: normal.startedAt ?? new Date().toISOString(),
        endedAt: normal.endedAt ?? new Date().toISOString(),
        detail: { editor, runtime, ...normal.detail },
        cleanup: normal.result === "pass" ? "complete" : "survivors-recorded",
        validate: validateEvidence,
      });
      console.log(
        `${normal.result.toUpperCase()} process normal: ${await writeEvidence(root, null, `${product}-normal`, evidence, "process")}`,
      );
    }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
/* c8 ignore stop */
