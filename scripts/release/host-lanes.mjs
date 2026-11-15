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

export const EVIDENCE = ".tmp/release/d04/evidence";
export const FIXTURES = ".tmp/release-fixtures";
export const TRUSTED_FIXTURES = [
  "d04-deno",
  "d04-node",
  "d04-deno-ws",
  "d04-node-ws",
];

/** Arguments: --product <code-oss|vscode> and the contexts to run. */
export function parseArgs(argv, products, contexts, extra = ["egress"]) {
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
 * One trusted fixture: restore it, check its ports are free, run the first
 * session and the restart, and verify that nothing of the launch remains
 * after each. Returns the evidence detail; throws on any failed check.
 */
export async function trustedFixture(name, deps) {
  const dir = await deps.restoreFixture(name);
  const fixture = deps.fixtureExpectation(name, dir);
  const appPort = fixture.workspace ? 43101 : await deps.freePort();
  const ports = fixture.workspace ? [49191, 43101, 43102] : [49191, appPort];
  const busy = Object.entries(await closedPorts(ports, deps.portClosed)).filter(
    ([, closed]) => !closed,
  );
  if (busy.length)
    throw new Error(
      `Ports ${busy.map(([port]) => port).join(", ")} are in use`,
    );
  const http = deps.httpStatus(appPort);
  const settle = async (label) => {
    const state = {
      ports: await closedPorts(ports, deps.portClosed),
      processes: await deps.processesUnder(dir),
    };
    if (Object.values(state.ports).includes(false) || state.processes.length)
      throw new Error(`${label}: the launch left ${JSON.stringify(state)}`);
    return state;
  };
  const first = await deps.hostRun({
    workspace: dir,
    scratch: deps.scratch(`trusted-${name}`),
    extraEnv: { PORT: String(appPort) },
    drive: (session) => deps.driveFirst(session, fixture, http),
  });
  const afterClose = await settle("after the window closed");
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
    const run = await deps.hostRun({
      workspace,
      scratch: deps.scratch("restricted"),
      drive: deps.driveRefusal,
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
    return {
      ...run,
      detail: {
        workspace: "temporary copy outside trusted folders",
        ...run.driven,
      },
    };
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
}

/** The virtual context: an in-memory folder; no product command is offered. */
export async function virtualLane(deps) {
  const run = await deps.hostRun({
    workspace: null,
    scratch: deps.scratch("virtual"),
    drive: deps.driveRefusal,
  });
  const offered = Object.entries(run.driven.commands)
    .filter(([, result]) => result.offered)
    .map(([key]) => key);
  if (offered.length)
    throw new Error(`The virtual workspace offered ${offered.join(", ")}`);
  return { ...run, detail: run.driven };
}

/** A loopback TCP canary: records every connection and answers nothing. */
export function canary(create = createServer) {
  const hits = [];
  const server = create((socket) => {
    const hit = { at: new Date().toISOString(), request: null };
    hits.push(hit);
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
      socket.destroy();
    });
    setTimeout(() => socket.destroy(), 2000);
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

/** A recorder standing in for xdg-open: it appends each URL it is given. */
export async function linkRecorder(dir) {
  const bin = join(dir, "bin");
  const log = join(dir, "opened.txt");
  await rm(dir, { recursive: true, force: true });
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, "xdg-open"),
    `#!/bin/sh\nprintf '%s\\n' "$@" >> '${log}'\n`,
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
  const appPort = fixture.workspace ? 43101 : await deps.freePort();
  const scratch = deps.scratch(`egress-${name}`);
  await mkdir(scratch, { recursive: true });
  const proxy = await deps.canary();
  const csp = await deps.canary();
  const recorder = await deps.linkRecorder(
    join(scratch, "..", `egress-${name}-recorder`),
  );
  const trace = join(scratch, "..", `egress-${name}.trace`);
  const proxyUrl = `http://127.0.0.1:${proxy.port}`;
  const snapshots = [];
  try {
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
          "trace=connect,sendto,sendmsg",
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
    const roles = deps.mergeRoles(
      snapshots.map((snapshot) => deps.rolesFrom(snapshot).roles),
    );
    const traffic = deps.classify(
      deps.parseTrace(await readFile(trace, "utf8")),
      {
        roles,
        diagnosticsPort: fixture.diagnosticsPort,
        canaries: [csp.port],
        productCanaries: [proxy.port],
      },
    );
    const opened = await recorder.read();
    const problems = [];
    if (![...roles.values()].includes("extension-host"))
      problems.push("the extension host was never identified");
    if (traffic.extensionHost.length === 0)
      problems.push("the extension host never reached the diagnostics port");
    if (traffic.violations.length)
      problems.push(`violations ${JSON.stringify(traffic.violations)}`);
    // Proxy use is attributed by the trace (violations above); the canary's
    // own record names what the editor platform asked for.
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
      proxyRequests: proxy.hits.map((hit) => hit.request ?? "no request"),
      webviewHits: csp.hits.length,
      hostile,
      documentation: { url, confirmation: run.driven.confirmation },
    };
  } finally {
    await proxy.close();
    await csp.close();
  }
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
  let cdpPort = 9400;
  let runtime = null;
  const hostRun = (context) => async (options) => {
    const run = await host.hostRun({
      executable,
      vsix,
      context,
      readEntries,
      cdpPort: cdpPort++,
      ...options,
    });
    return run;
  };
  const attachAnd = (steps) => async (session) => {
    const port = session.cdpPort;
    const { browser, page } = await drive.attach(port, chromium);
    // Identified once the window exists: its renderer names the app path.
    runtime ??= await host
      .editorRuntime(await session.owned())
      .catch(() => null);
    try {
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
    const identity = { product, ...editor, ...(runtime ?? {}) };
    const evidence = host.hostEvidence({
      candidateSha256,
      provenance,
      sourceCommit,
      command:
        context === "egress"
          ? ["npm", "run", "test:egress", "--", "--product", product]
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
      context: context === "egress" ? "trusted" : context,
      startedAt: run?.startedAt ?? started,
      endedAt: run?.endedAt ?? new Date().toISOString(),
      detail: { editor, runtime, ...detail },
      cleanup: (run?.survivors ?? []).length
        ? "survivors-recorded"
        : run
          ? "complete"
          : "not-applicable",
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
        : await writeEvidence(root, product, name, evidence);
    console.log(`${result.toUpperCase()} ${context} ${name}: ${path}`);
  };
  let failed = false;
  for (const context of contexts) {
    const deps = {
      hostRun: hostRun(context),
      scratch: (name) =>
        resolve(root, ".tmp/release/d04/profiles", product, name),
      driveRefusal: attachAnd((page) => drive.driveRefusal(page)),
    };
    const fixtureDeps = {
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
    const network = await import("./audit-network.mjs");
    const egressDeps = {
      ...deps,
      ...fixtureDeps,
      canary: () => canary(),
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
            const confirmation = await drive.openDocumentation(page, frame);
            await new Promise((resolveWait) => setTimeout(resolveWait, 2000));
            return { workflow, hostile, confirmation };
          } finally {
            clearInterval(timer);
          }
        })(session),
    };
    const lanes =
      context === "egress"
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
                  driveFirst: (session, fixture, http) =>
                    attachAnd(async (page) => {
                      await drive.selectProject(page, fixture.label);
                      const scope = await drive.launchSelected(page, fixture);
                      return {
                        scope,
                        workflow: await drive.inspectWorkflow(page, http),
                      };
                    })(session),
                  driveRestart: (session, fixture, http) =>
                    attachAnd((page) =>
                      drive.restartWorkflow(page, fixture, http),
                    )(session),
                }),
            ])
          : [
              [
                context,
                () =>
                  context === "restricted"
                    ? restrictedLane(deps)
                    : virtualLane(deps),
              ],
            ];
    for (const [name, lane] of lanes) {
      const started = new Date().toISOString();
      try {
        const run = await lane();
        const { dirs, ...detail } = run;
        await record(context, name, started, run, detail, "pass");
        if (dirs) await rm(dirs.scratch, { recursive: true, force: true });
      } catch (error) {
        failed = true;
        await record(
          context,
          name,
          started,
          null,
          {
            error: error.message,
            editorLog: error.editorLog?.slice(-4000) ?? null,
          },
          "fail",
        );
      }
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
