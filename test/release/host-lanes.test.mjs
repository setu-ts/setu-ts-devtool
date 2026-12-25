import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  canary,
  checkOpened,
  closedPorts,
  crashFixture,
  egressFixture,
  fileTracing,
  rerunOnce,
  stressFixture,
  freePort,
  httpStatus,
  linkRecorder,
  shellQuote,
  linkTrusted,
  measuredBounds,
  SECURITY_DOC,
  parseArgs,
  refusalControl,
  restrictedLane,
  selectionIdle,
  trustedFixture,
  trustOffLane,
  virtualLane,
  writeEvidence,
} from "../../scripts/release/host-lanes.mjs";
import {
  classify,
  classifyFiles,
  mergeRoles,
  parseFileTrace,
  parseTrace,
  rolesFrom,
  rolesFromTrace,
  threadGroups,
} from "../../scripts/release/audit-network.mjs";

const fileDeps = {
  classifyFiles,
  parseFileTrace,
  productActivated: async () => false,
};

/** Writes what strace would have written to the run's -o path. */
async function writeTrace(options, text) {
  const [command, args] = options.wrap("code", ["--x"]);
  assert.equal(command, "strace");
  const path = args[args.indexOf("-o") + 1];
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

async function scratch(run) {
  const root = await mkdtemp(join(tmpdir(), "host-lanes-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("arguments name one product and explicit contexts", () => {
  const products = ["code-oss", "vscode"];
  const contexts = ["trusted", "restricted", "virtual"];
  assert.deepEqual(
    parseArgs(
      ["--product", "code-oss", "--all-local-contexts"],
      products,
      contexts,
    ),
    {
      product: "code-oss",
      contexts,
    },
  );
  assert.deepEqual(
    parseArgs(
      ["--product", "vscode", "--restricted", "--egress"],
      products,
      contexts,
    ).contexts,
    ["restricted", "egress"],
  );
  assert.throws(
    () => parseArgs(["--all-local-contexts"], products, contexts),
    /--product must be one of/,
  );
  assert.throws(
    () => parseArgs(["--product", "code-oss"], products, contexts),
    /Name a context/,
  );
});

test("ports, HTTP probes and closed-port maps", async () => {
  const port = await freePort();
  assert.ok(port > 0);
  await assert.rejects(
    freePort(() => {
      const fake = {
        once: (event, handler) =>
          event === "error" && setTimeout(() => handler(new Error("EACCES"))),
        listen: () => {},
      };
      return fake;
    }),
    /EACCES/,
  );
  assert.equal(
    await httpStatus(1, async () => ({ status: 204 }))("/ready"),
    204,
  );
  assert.equal(
    await httpStatus(1, async () => {
      throw new Error("refused");
    })("/ready"),
    0,
  );
  assert.equal(await httpStatus(port)("/ready"), 0);
  assert.deepEqual(await closedPorts([1, 2], async (p) => p === 1), {
    1: true,
    2: false,
  });
});

/** Fakes for the trusted lane; `state` drives what the checks observe. */
function trustedDeps(state = {}) {
  const calls = [];
  return {
    calls,
    settleGraceMs: 30,
    restoreFixture: async (name) => `/fixtures/${name}`,
    fixtureExpectation: (name, dir) => ({
      name,
      dir,
      workspace: name.endsWith("-ws"),
    }),
    freePort: async () => 45000,
    portClosed: async (port) =>
      !(state.busy ?? []).includes(port) &&
      !(state.leftOpen && calls.length > 0),
    processesUnder: async () => state.processes ?? [],
    httpStatus: (port) => async () => port,
    scratch: (name) => `/scratch/${name}`,
    hostRun: async (options) => {
      calls.push(options);
      const driven = await options.drive({ session: calls.length });
      return {
        driven,
        exit: { code: 0 },
        survivors: state.survivors ?? [],
        dirs: { scratch: "/scratch" },
        startedAt: "s",
        endedAt: "e",
      };
    },
    driveFirst: async (session, fixture, http) => ({
      first: fixture.name,
      port: await http(),
      applicationRecords: state.records ?? [{ pid: 10, startTime: "1" }],
    }),
    stillRunning: async (records) =>
      (state.lingering ?? []).filter((pid) =>
        records.some((record) => record.pid === pid),
      ),
    driveRestart: async (session, fixture) => ({ restart: fixture.name }),
  };
}

test("a trusted fixture runs two sessions on one profile and checks cleanup after each", async () => {
  const deps = trustedDeps();
  const result = await trustedFixture("d04-deno", deps);
  assert.equal(result.appPort, 45000);
  assert.deepEqual(result.first.driven, {
    first: "d04-deno",
    port: 45000,
    applicationRecords: [{ pid: 10, startTime: "1" }],
  });
  assert.equal(result.afterClose.recordedGone, 1);
  assert.deepEqual(result.restart.driven, { restart: "d04-deno" });
  assert.deepEqual(result.afterClose.ports, { 49191: true, 45000: true });
  assert.deepEqual(deps.calls[0].extraEnv, { PORT: "45000" });
  assert.equal(deps.calls[1].reuse.scratch, "/scratch");
  const ws = await trustedFixture("d04-node-ws", trustedDeps());
  assert.deepEqual(
    Object.keys(ws.end.ports).map(Number).sort(),
    [23101, 23102, 49191],
  );
});

test("a busy port, a lingering process or an open port fails the trusted fixture", async () => {
  await assert.rejects(
    trustedFixture("d04-deno", trustedDeps({ busy: [49191] })),
    /Ports 49191 are in use/,
  );
  await assert.rejects(
    trustedFixture("d04-deno", trustedDeps({ processes: [7] })),
    /after the window closed: the launch left/,
  );
  await assert.rejects(
    trustedFixture("d04-deno", trustedDeps({ leftOpen: true })),
    /after the window closed/,
  );
  // Review F10: the recorded application processes must all be gone.
  await assert.rejects(
    trustedFixture("d04-deno", trustedDeps({ records: [] })),
    /No application process was recorded while Live/,
  );
  await assert.rejects(
    trustedFixture("d04-deno", trustedDeps({ lingering: [10] })),
    /Recorded application processes 10 outlived the window/,
  );
});

const refusal = (overrides = {}) => ({
  bracket: [0, 1e12],
  extensionHost: { pid: 1, tids: [1] },
  commands: {
    refresh: { offered: false, dialogs: [], notifications: [] },
    launch: { offered: false, dialogs: [], notifications: [] },
    ...overrides,
  },
  restrictedBadge: true,
});

test("the restricted lane copies the fixture outside trusted folders and requires refusal", () =>
  scratch(async (root) => {
    const source = join(root, "d04-deno");
    await mkdir(join(source, "node_modules/x"), { recursive: true });
    await writeFile(join(source, "deno.json"), "{}");
    let workspace;
    const run = (driven) => async (options) => {
      workspace = options.workspace;
      await writeTrace(options, "");
      assert.ok((await stat(join(workspace, "deno.json"))).isFile());
      await assert.rejects(stat(join(workspace, "node_modules")));
      return { driven, dirs: { user: "/u" } };
    };
    const deps = {
      source,
      scratch: (name) => `/s/${name}`,
      driveRefusal: null,
      ...fileDeps,
    };
    const passed = await restrictedLane({ ...deps, hostRun: run(refusal()) });
    assert.ok(workspace.startsWith(tmpdir()));
    await assert.rejects(stat(workspace), "the copy is removed");
    assert.equal(passed.detail.restrictedBadge, true);
    await assert.rejects(
      restrictedLane({
        ...deps,
        hostRun: run({ ...refusal(), restrictedBadge: false }),
      }),
      /not in Restricted Mode/,
    );
    await assert.rejects(
      restrictedLane({
        ...deps,
        hostRun: run(
          refusal({
            launch: { offered: true, dialogs: [], notifications: [] },
          }),
        ),
      }),
      /let launch through/,
    );
    await assert.rejects(
      restrictedLane({
        ...deps,
        hostRun: run(
          refusal({
            refresh: { offered: false, dialogs: [{}], notifications: [] },
          }),
        ),
      }),
      /let refresh through/,
    );
  }));

test("the virtual lane requires that no product command is offered", () =>
  scratch(async (root) => {
    const deps = (driven, trace = "") => ({
      ...fileDeps,
      scratch: () => join(root, "virtual"),
      driveRefusal: null,
      hostRun: async (options) => {
        await writeTrace(options, trace);
        return { driven, dirs: { user: "/u" } };
      },
    });
    const passed = await virtualLane(deps(refusal()));
    assert.deepEqual(passed.detail.files, { violations: [], editor: [] });
    await assert.rejects(
      virtualLane(
        deps(
          refusal({
            refresh: { offered: true, dialogs: [], notifications: [] },
          }),
        ),
      ),
      /offered refresh/,
    );
    await assert.rejects(
      virtualLane(
        deps(
          refusal(),
          '9 5.000000 openat(AT_FDCWD, "/x/setu.workspace.json", O_RDONLY) = 3',
        ),
      ),
      /File access during refusal/,
    );
    const { bracket, ...unbracketed } = refusal();
    await assert.rejects(
      virtualLane(deps(unbracketed)),
      /did not record its bracket/,
    );
  }));

test("the canary records a request's method and host only", async () => {
  const probe = await canary();
  const send = (text) =>
    new Promise((resolveSend) => {
      const socket = connect(probe.port, "127.0.0.1", () => {
        if (text !== null) socket.write(text);
        else socket.end();
      });
      socket.on("close", resolveSend);
      socket.on("error", resolveSend);
    });
  await send(
    "CONNECT example.org:443 HTTP/1.1\r\nProxy-Authorization: secret\r\n\r\n",
  );
  await send("GET http://example.org/path?q=1 HTTP/1.1\r\n\r\n");
  await send("GET /relative HTTP/1.1\r\n\r\n");
  await send("garbage");
  await send(null);
  await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  await probe.close();
  assert.deepEqual(
    probe.hits.map((hit) => hit.request),
    ["CONNECT example.org:443", "GET example.org", "GET ", "garbage ", null],
  );
  assert.ok(!JSON.stringify(probe.hits).includes("secret"));
  await assert.rejects(
    canary(() => ({
      once: (e, h) =>
        e === "error" && setTimeout(() => h(new Error("EADDRINUSE"))),
      listen: () => {},
    })),
    /EADDRINUSE/,
  );
});

test("the link recorder stands in for xdg-open; one allowlisted URL is required", () =>
  scratch(async (root) => {
    const recorder = await linkRecorder(join(root, "r"));
    assert.deepEqual(await recorder.read(), []);
    spawnSync(join(recorder.bin, "xdg-open"), [
      "https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md",
    ]);
    const [url] = await recorder.read();
    assert.equal(checkOpened([url]), url);
    // A new recorder starts empty.
    assert.deepEqual(await (await linkRecorder(join(root, "r"))).read(), []);
    // A path with an apostrophe stays one shell word.
    const quoted = await linkRecorder(join(root, "it's"));
    spawnSync(join(quoted.bin, "xdg-open"), ["https://example.test/x"]);
    assert.deepEqual(await quoted.read(), ["https://example.test/x"]);
    assert.equal(shellQuote("a'b"), `'a'\\''b'`);
    assert.equal(
      checkOpened([
        `https://github.com/setu-ts/setu-ts/blob/${"a".repeat(40)}/docs/diagnostics-protocol.md`,
      ]).length > 0,
      true,
    );
    assert.throws(() => checkOpened([]), /received 0 URLs/);
    assert.throws(() => checkOpened([url, url]), /received 2 URLs/);
    for (const bad of [
      "http://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md",
      `${url}?x=1`,
      `${url}#top`,
      "https://evil.example/docs/security.md",
    ])
      assert.throws(() => checkOpened([bad]), /The link handler received/);
  }));

/** Fakes for the egress lane; `trace` is what strace would have written. */
function egressDeps(
  root,
  {
    trace,
    hostile,
    opened = [
      "https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md",
    ],
    hits = [],
    snapshot,
  },
) {
  const probes = [];
  return {
    restoreFixture: async (name) => `/fixtures/${name}`,
    fixtureExpectation: (name) => ({
      name,
      workspace: name.endsWith("-ws"),
      diagnosticsPort: 49191,
    }),
    freePort: async () => 45001,
    scratch: (name) => join(root, "profiles", name),
    httpStatus: () => async () => 200,
    canary: async () => {
      const probe = {
        port: 7000 + probes.length,
        hits: probes.length === 0 ? hits : [],
        close: async () => {},
      };
      probes.push(probe);
      return probe;
    },
    linkRecorder: async () => ({
      bin: "/bin-recorder",
      read: async () => opened,
    }),
    procSnapshot: async () => snapshot,
    parseTrace,
    classify,
    rolesFrom,
    rolesFromTrace,
    threadGroups,
    mergeRoles,
    hostRun: async (options) => {
      const [command, args] = options.wrap("code", ["--x"]);
      assert.equal(command, "strace");
      const traceFile = args[args.indexOf("-o") + 1];
      await mkdir(join(root), { recursive: true });
      await writeFile(traceFile, trace(probes));
      assert.equal(
        options.extraEnv.HTTPS_PROXY,
        `http://127.0.0.1:${probes[0].port}`,
      );
      assert.ok(options.extraEnv.PATH.startsWith("/bin-recorder:"));
      const driven = await options.drive({ cdpPort: 1 });
      return {
        driven,
        startedAt: "s",
        endedAt: "e",
        survivors: [],
        dirs: { scratch: options.scratch },
      };
    },
    driveEgress: async (session, fixture, http, cspUrl, sample) => {
      await sample();
      assert.equal(cspUrl, `http://127.0.0.1:${probes[1].port}`);
      return { hostile, confirmation: "Open external website?" };
    },
  };
}

const SNAPSHOT = [
  { pid: 10, ppid: 1, cmdline: "electron --type=utility", tids: [10, 11] },
  { pid: 20, ppid: 10, cmdline: "node /x/dist/supervisor.mjs", tids: [20] },
];
const blocked = {
  fetch: "blocked: TypeError",
  image: "blocked",
  socket: "blocked",
};
const diag =
  '10 connect(1, {sa_family=AF_INET, sin_port=htons(49191), sin_addr=inet_addr("127.0.0.1")}, 16) = 0';
const toProxy = (tid, probes) =>
  `${tid} connect(2, {sa_family=AF_INET, sin_port=htons(${probes[0].port}), sin_addr=inet_addr("127.0.0.1")}, 16) = 0`;

test("the egress lane passes when only the diagnostics port is reached", () =>
  scratch(async (root) => {
    const deps = egressDeps(root, {
      trace: (probes) => [diag, toProxy(99, probes)].join("\n"),
      hostile: blocked,
      snapshot: SNAPSHOT,
      // The editor platform's own proxy use: a process outside both roles.
      hits: [{ request: "CONNECT redirector.gvt1.com:443", pid: 5 }],
    });
    const result = await egressFixture("d04-deno", deps);
    assert.deepEqual(
      result.traffic.extensionHost.map(({ port, count }) => [port, count]),
      [[49191, 1]],
    );
    assert.equal(
      result.traffic.platformProxy.length,
      1,
      "the editor platform's proxy use is recorded",
    );
    assert.deepEqual(result.proxyRequests, [
      { request: "CONNECT redirector.gvt1.com:443", pid: 5, role: "editor" },
    ]);
    assert.equal(
      result.documentation.url,
      "https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md",
    );
    assert.equal(result.threads, 3);
    assert.equal(result.documentation.editorTrustsHost, false);
  }));

test("the egress lane fails on product proxy use, webview escapes or a missing host", () =>
  scratch(async (root) => {
    await assert.rejects(
      egressFixture(
        "d04-deno",
        egressDeps(root, {
          trace: (probes) => [diag, toProxy(11, probes)].join("\n"),
          hostile: blocked,
          snapshot: SNAPSHOT,
        }),
      ),
      /violations .*"reason":"proxy"/,
    );
    // Review F3: each proxy connection is attributed; the product may not
    // use the proxy, and an unattributed connection fails.
    await assert.rejects(
      egressFixture(
        "d04-deno",
        egressDeps(root, {
          trace: () => diag,
          hostile: blocked,
          snapshot: SNAPSHOT,
          hits: [
            { request: "CONNECT example.com:443", pid: 20 },
            { pid: null },
          ],
        }),
      ),
      /the application used the proxy \(CONNECT example.com:443\); an unattributed proxy connection \(no request; hits .*, 0 traced platform connects to port 7000\)/,
    );
    // A thread spawned after the last snapshot is attributed from the trace.
    const spawned = await egressFixture(
      "d04-deno",
      egressDeps(root, {
        trace: () =>
          [
            "20 clone3({flags=CLONE_VM|CLONE_THREAD, exit_signal=0}, 88) = 21",
            diag,
          ].join("\n"),
        hostile: blocked,
        snapshot: SNAPSHOT,
      }),
    );
    assert.equal(spawned.threads, 4);
    await assert.rejects(
      egressFixture(
        "d04-node-ws",
        egressDeps(root, {
          trace: () => diag,
          hostile: { ...blocked, image: "loaded" },
          snapshot: SNAPSHOT,
          opened: [],
        }),
      ),
      /webview image loaded; The link handler received 0 URLs/,
    );
    await assert.rejects(
      egressFixture(
        "d04-deno",
        egressDeps(root, { trace: () => "", hostile: blocked, snapshot: [] }),
      ),
      /never identified; the extension host never reached the diagnostics port/,
    );
    const csp = egressDeps(root, {
      trace: () => diag,
      hostile: blocked,
      snapshot: SNAPSHOT,
    });
    const canaryFn = csp.canary;
    let n = 0;
    csp.canary = async () => {
      const probe = await canaryFn();
      if (n++ === 1) probe.hits = [{ request: "GET 127.0.0.1" }];
      return probe;
    };
    await assert.rejects(
      egressFixture("d04-deno", csp),
      /1 webview canary connections/,
    );
  }));

test("every canary acquired before a failure is closed", () =>
  scratch(async (root) => {
    const closed = [];
    const deps = egressDeps(root, { trace: "" });
    let made = 0;
    deps.canary = async () => {
      if (made === 1) throw new Error("no second canary");
      const port = 7000 + made++;
      return { port, hits: [], close: async () => closed.push(port) };
    };
    await assert.rejects(egressFixture("d04-deno", deps), /no second canary/);
    assert.deepEqual(closed, [7000]);
    made = 0;
    closed.length = 0;
    deps.canary = async () => {
      const port = 7000 + made++;
      return { port, hits: [], close: async () => closed.push(port) };
    };
    deps.linkRecorder = async () => {
      throw new Error("no recorder");
    };
    await assert.rejects(egressFixture("d04-deno", deps), /no recorder/);
    assert.deepEqual(closed, [7000, 7001]);
  }));

test("evidence lands under hosts/<product> or the named area", () =>
  scratch(async (root) => {
    const hosts = await writeEvidence(root, "code-oss", "restricted", { a: 1 });
    assert.equal(
      hosts,
      join(root, ".tmp/release/d04/evidence/hosts/code-oss/restricted.json"),
    );
    assert.deepEqual(JSON.parse(await readFile(hosts, "utf8")), { a: 1 });
    const network = await writeEvidence(
      root,
      null,
      "code-oss-trusted-d04-deno",
      { b: 2 },
      "network",
    );
    assert.equal(
      network,
      join(
        root,
        ".tmp/release/d04/evidence/network/code-oss-trusted-d04-deno.json",
      ),
    );
  }));

test("file tracing wraps the editor in strace with timestamps", () => {
  const [command, args] = fileTracing("/t")("code", ["--a"]);
  assert.equal(command, "strace");
  assert.deepEqual(args.slice(0, 3), ["-f", "-ttt", "-qq"]);
  assert.deepEqual(args.slice(-4), ["-o", "/t", "code", "--a"]);
});

/** Fakes for the crash lane. */
function crashDeps({
  survivors = [],
  open = false,
  extensionHost = 99,
  under = [],
} = {}) {
  const calls = { cleanup: [] };
  return {
    calls,
    restoreFixture: async (name) => `/fixtures/${name}`,
    fixtureExpectation: (name, dir) => ({
      name,
      dir,
      workspace: name.endsWith("-ws"),
    }),
    portClosed: async () => !open,
    processesUnder: async () => under,
    scratch: (name) => `/s/${name}`,
    fixturesRoot: "/fixtures",
    processRecord: async (pid) =>
      survivors.includes(pid)
        ? { pid, startTime: "1", cmdline: "deno run main.ts" }
        : null,
    revalidatedCleanup: async (records, root) => {
      calls.cleanup.push({ records, root });
      return { groups: records.length ? [7] : [], killed: [] };
    },
    hostRun: async (options) => ({
      driven: await options.drive({}),
      survivors: [],
      dirs: { scratch: "/s" },
      startedAt: "s",
      endedAt: "e",
    }),
    driveCrash: async () => ({
      extensionHost,
      records: [
        { pid: 1, startTime: "1" },
        { pid: 2, startTime: "1" },
      ],
      afterCrash: { status: null },
    }),
    driveReopen: async () => ({ status: null }),
  };
}

test("the crash lane records survivors, reopens and cleans up revalidated groups", async () => {
  const clean = await crashFixture("d04-deno-ws", crashDeps());
  assert.deepEqual(clean.applicationSurvivors, []);
  assert.deepEqual(clean.reopened, { status: null });
  assert.equal(clean.crash.recorded, 2);
  const deps = crashDeps({ survivors: [2] });
  const survived = await crashFixture("d04-node-ws", deps);
  assert.deepEqual(survived.applicationSurvivors, [
    { pid: 2, command: "deno run main.ts" },
  ]);
  assert.equal(deps.calls.cleanup[0].root, "/fixtures");
  assert.deepEqual(
    deps.calls.cleanup[0].records.map(({ pid }) => pid),
    [2],
  );
});

test("crash survivors are cleaned up even when reopening fails", async () => {
  const deps = crashDeps({ survivors: [2] });
  deps.driveReopen = async () => {
    throw new Error("reopen broke");
  };
  await assert.rejects(crashFixture("d04-node-ws", deps), /reopen broke/);
  assert.deepEqual(
    deps.calls.cleanup[0].records.map(({ pid }) => pid),
    [2],
  );
  // A cleanup failure after a failed reopen does not hide the reopen error.
  deps.revalidatedCleanup = async () => {
    throw new Error("cleanup broke");
  };
  const logged = [];
  const error = console.error;
  console.error = (line) => logged.push(line);
  try {
    await assert.rejects(crashFixture("d04-node-ws", deps), /reopen broke/);
  } finally {
    console.error = error;
  }
  assert.match(logged.join(), /cleanup broke/);
  // After a successful reopen, a cleanup failure is the lane's error.
  deps.driveReopen = async () => ({ status: null });
  await assert.rejects(crashFixture("d04-node-ws", deps), /cleanup broke/);
});

test("the crash lane fails without a host, with busy ports or with leftovers", async () => {
  await assert.rejects(
    crashFixture("d04-deno-ws", crashDeps({ extensionHost: null })),
    /was not identified/,
  );
  await assert.rejects(
    crashFixture("d04-deno-ws", crashDeps({ open: true })),
    /Ports .* are in use/,
  );
  await assert.rejects(
    crashFixture("d04-deno", crashDeps({ under: [5] })),
    /After cleanup the launch left/,
  );
});

/** Fakes for the stress lane. */
function stressDeps(driven, { evaluate = () => [], under = [] } = {}) {
  const runs = [];
  return {
    runs,
    restoreFixture: async (name) => `/fixtures/${name}`,
    fixtureExpectation: (name, dir) => ({ name, dir }),
    freePort: (() => {
      let next = 45000;
      return async () => next++;
    })(),
    portClosed: async () => true,
    processesUnder: async () => under,
    httpStatus: () => async () => 200,
    scratch: (name) => `/s/${name}`,
    parseQuality: (text) => ({ text }),
    percentile: (values) => (values.length ? Math.max(...values) : null),
    evaluateStress: evaluate,
    hostRun: async (options) => {
      runs.push(options);
      return {
        driven: await options.drive({}),
        survivors: [],
        dirs: {},
        startedAt: "s",
        endedAt: "e",
      };
    },
    driveStress: async (session, fixture, ports) => ({ ...driven, ports }),
  };
}

const DRIVEN = {
  latencies: [10, 20],
  rss: { baseline: 1, settled: 2 },
  heap: { baseline: 1, settled: 2 },
  quality: "host evictions 5",
  burst: { refused: true, recovered: true },
  staleAfterClear: false,
  frames: { maxGapMs: 16 },
  loaded: { count: 50000 },
};

test("the stress lane enables the overlay, opens the inspector and summarises", async () => {
  const deps = stressDeps(DRIVEN);
  const result = await stressFixture("d04-deno", deps);
  assert.equal(deps.runs[0].extraEnv.SETU_D04_STRESS, "1");
  const [, args] = deps.runs[0].wrap("code", ["--x"]);
  assert.equal(args[0], "--inspect-extensions=45001");
  assert.equal(result.p95LatencyMs, 20);
  assert.equal(result.maxLatencyMs, 20);
  assert.deepEqual(result.quality, { text: "host evictions 5" });
  assert.equal(result.actions, 2);
});

test("a stress breach carries its measurements; rerunOnce keeps both", async () => {
  const breach = stressDeps(DRIVEN, {
    evaluate: () => ["UI action p95 900 ms exceeds 500 ms"],
  });
  const error = await stressFixture("d04-deno", breach).catch((e) => e);
  assert.match(error.message, /p95 900 ms/);
  assert.equal(error.measure.actions, 2);
  const leftover = await stressFixture(
    "d04-deno",
    stressDeps({ ...DRIVEN, latencies: [] }, { under: [3] }),
  ).catch((e) => e);
  assert.match(leftover.message, /after Stop the launch left/);
  assert.equal(leftover.measure.p95LatencyMs, -1);
  let attempt = 0;
  const flaky = async () => {
    if (attempt++ === 0)
      throw Object.assign(new Error("outlier"), { measure: { a: 1 } });
    return { ok: true };
  };
  assert.deepEqual(await rerunOnce(flaky), {
    ok: true,
    outlier: { problems: "outlier", measure: { a: 1 } },
  });
  const twice = await rerunOnce(async () => {
    throw Object.assign(new Error(`breach ${attempt++}`), {
      measure: { n: attempt },
    });
  }).catch((e) => e);
  assert.match(twice.message, /breach 3 \(first run: breach 2\)/);
  assert.deepEqual(Object.keys(twice.measure), ["first", "second"]);
  await assert.rejects(
    rerunOnce(async () => {
      throw new Error("not a breach");
    }),
    /not a breach/,
  );
});

import { normalCleanup } from "../../scripts/release/host-lanes.mjs";

test("the normal-cleanup summary passes only when every fixture left nothing", () => {
  const clean = { ports: { 49191: true }, processes: [] };
  const run = {
    afterClose: clean,
    end: clean,
    survivors: [],
    startedAt: "a",
    endedAt: "b",
  };
  const passed = normalCleanup([
    { name: "trusted-d04-deno", run },
    { name: "trusted-d04-node", run: { ...run, endedAt: "c" } },
  ]);
  assert.equal(passed.result, "pass");
  assert.deepEqual([passed.startedAt, passed.endedAt], ["a", "c"]);
  assert.equal(
    normalCleanup([
      {
        name: "x",
        run: { ...run, end: { ports: { 49191: false }, processes: [] } },
      },
    ]).result,
    "fail",
  );
  assert.equal(
    normalCleanup([{ name: "x", run: { ...run, survivors: [5] } }]).result,
    "fail",
  );
  assert.equal(normalCleanup([{ name: "x", error: "boom" }]).result, "fail");
  assert.equal(normalCleanup([]).result, "fail");
  // Cursor stays up after its last window: survivors are recorded, but the
  // product's own ports and processes must still be gone.
  const kept = normalCleanup(
    [
      {
        name: "x",
        run: { ...run, survivors: [5], survivorRecords: [{ pid: 5 }] },
      },
    ],
    { editorKeepsRunning: true },
  );
  assert.equal(kept.result, "pass");
  assert.equal(kept.detail.editorKeepsRunning, true);
  assert.deepEqual(kept.detail.fixtures[0].editorSurvivorRecords, [{ pid: 5 }]);
  assert.equal(
    normalCleanup(
      [
        {
          name: "x",
          run: {
            ...run,
            survivors: [5],
            afterClose: { ports: { 1: false }, processes: [] },
          },
        },
      ],
      { editorKeepsRunning: true },
    ).result,
    "fail",
  );
});

test("a refusal context where the product activated fails", () =>
  scratch(async (root) => {
    const deps = {
      ...fileDeps,
      productActivated: async (userDir) => userDir === "/u",
      scratch: () => join(root, "virtual"),
      driveRefusal: null,
      hostRun: async (options) => {
        await writeTrace(options, "");
        return { driven: refusal(), dirs: { user: "/u" } };
      },
    };
    await assert.rejects(
      virtualLane(deps),
      /The product activated in a refusal context/,
    );
  }));

test("the trusted control must activate the product and trip the file gate", () =>
  scratch(async (root) => {
    const deps = (activated, violations) => ({
      scratch: (name) => `/s/${name}`,
      driveControl: async (session, count) => {
        const driven = { bracket: [0, 1], extensionHost: { tids: [4, 5] } };
        assert.equal(session, "session");
        assert.equal(await count(driven), violations);
        return driven;
      },
      controlRun: async (options) => {
        assert.equal(options.scratch, "/s/restricted-control");
        await writeFile(join(root, "control.trace"), "trace");
        return {
          dirs: { user: "/u" },
          driven: await options.drive("session"),
        };
      },
      productActivated: async (user) => user === "/u" && activated,
      parseFileTrace: (text) => [text],
      classifyFiles: (events, { roles, workspace }) => {
        assert.deepEqual(events, ["trace"]);
        assert.equal(workspace, "/w");
        assert.equal(roles.get(5), "extension-host");
        return { violations: Array(violations).fill({}) };
      },
    });
    assert.deepEqual(await refusalControl(deps(true, 3), root, "/w"), {
      activated: true,
      violations: 3,
    });
    for (const [activated, violations] of [
      [false, 3],
      [true, 0],
    ])
      await assert.rejects(
        refusalControl(deps(activated, violations), root, "/w"),
        /did not trip the refusal gate/,
      );
  }));

test("measured bounds summarize the stress and egress runs", () => {
  assert.deepEqual(measuredBounds("stress", null), {});
  assert.deepEqual(
    measuredBounds("stress", {
      p95LatencyMs: 503,
      maxLatencyMs: 509,
      rss: { baseline: 0, settled: 36909875 },
      heap: { baseline: 1048576, settled: 3460301 },
    }),
    {
      p95LatencyMs: 503,
      maxLatencyMs: 509,
      rssDeltaMiB: 35.2,
      heapDeltaMiB: 2.3,
    },
  );
  assert.deepEqual(
    measuredBounds("egress", {
      traffic: { extensionHost: [{ count: 30 }, { count: 1 }], violations: [] },
    }),
    { extensionHostConnections: 31, violations: 0 },
  );
  assert.deepEqual(measuredBounds("trusted", { any: 1 }), {});
});

test("an abandoned proxy connection is attributed by a traced platform connect", () =>
  scratch(async (root) => {
    // Task 30 is outside both roles: the editor platform. Its connect() to
    // the proxy covers one hit /proc could not name.
    const platform = (probes) =>
      `30 connect(2, {sa_family=AF_INET, sin_port=htons(${probes[0].port}), sin_addr=inet_addr("127.0.0.1")}, 16) = -1 EINPROGRESS (Operation now in progress)`;
    const passed = await egressFixture(
      "d04-deno",
      egressDeps(root, {
        trace: (probes) => [diag, platform(probes)].join("\n"),
        hostile: blocked,
        snapshot: SNAPSHOT,
        hits: [{ request: null, pid: null }],
      }),
    );
    assert.deepEqual(passed.proxyRequests, [
      { request: "no request", pid: null, role: "editor (by trace)" },
    ]);
    // A connect already named through /proc does not cover a second hit.
    await assert.rejects(
      egressFixture(
        "d04-deno",
        egressDeps(root, {
          trace: (probes) => [diag, platform(probes)].join("\n"),
          hostile: blocked,
          snapshot: SNAPSHOT,
          hits: [
            { request: "CONNECT a:443", pid: 5 },
            { request: null, pid: null },
          ],
        }),
      ),
      /an unattributed proxy connection \(no request; hits .*, 1 traced platform connects/,
    );
  }));

test("selection starts nothing; editor tooling in the fixture is recorded", () => {
  const snapshot = [
    { pid: 10, ppid: 1, cmdline: "electron --type=utility", tids: [10] },
    {
      pid: 11,
      ppid: 10,
      cmdline: "electron jsonServerMain --node-ipc",
      tids: [11],
    },
    { pid: 12, ppid: 11, cmdline: "helper", tids: [12] },
    { pid: 40, ppid: 1, cmdline: "deno run main.ts", tids: [40] },
  ];
  const closed = { 49191: true, 45000: true };
  assert.deepEqual(
    selectionIdle("after Select", {
      ports: closed,
      under: [11, 12],
      snapshot,
      editor: [10],
    }),
    {
      ports: closed,
      supervisors: 0,
      editorTooling: ["11 electron jsonServerMain --node-ipc", "12 helper"],
    },
  );
  // A process reparented away from the editor, an open port, a supervisor
  // (and anything under it), or no identified host all fail.
  assert.throws(
    () =>
      selectionIdle("after Select", {
        ports: { ...closed, 49191: false },
        under: [40],
        snapshot,
        editor: [10],
      }),
    /after Select: ports 49191 are open; processes in the fixture: 40 deno run main.ts/,
  );
  const launched = [
    ...snapshot,
    { pid: 20, ppid: 10, cmdline: "node /x/dist/supervisor.mjs", tids: [20] },
    { pid: 21, ppid: 20, cmdline: "deno run main.dev.ts", tids: [21] },
  ];
  assert.throws(
    () =>
      selectionIdle("after Select", {
        ports: closed,
        under: [21],
        snapshot: launched,
        editor: [10],
      }),
    /a supervisor runs \(20\); processes in the fixture: 21 deno run main\.dev\.ts/,
  );
  assert.throws(
    () =>
      selectionIdle("after Select", {
        ports: closed,
        under: [11, 99],
        snapshot,
        editor: [],
      }),
    /processes in the fixture: 11 electron jsonServerMain --node-ipc; 99 $/,
  );
  // Cursor: login shells resolving the environment hang off the editor's
  // main process, not the extension host; any editor process is a root.
  const shells = [
    { pid: 1, ppid: 0, cmdline: "electron cursor.mjs", tids: [1] },
    { pid: 2, ppid: 1, cmdline: "zsh -il", tids: [2] },
  ];
  assert.deepEqual(
    selectionIdle("after Select", {
      ports: closed,
      under: [2],
      snapshot: shells,
      editor: [1],
    }).editorTooling,
    ["2 zsh -il"],
  );
  // A parent cycle cannot hang the walk.
  assert.throws(
    () =>
      selectionIdle("x", {
        ports: closed,
        under: [50],
        snapshot: [
          { pid: 50, ppid: 51, cmdline: "a", tids: [] },
          { pid: 51, ppid: 50, cmdline: "b", tids: [] },
        ],
        editor: [10],
      }),
    /processes in the fixture: 50 a/,
  );
});

test("the trusted lane's Select check sees the fixture's processes and ports", async () => {
  const deps = trustedDeps({ processes: [] });
  let seen;
  deps.procSnapshot = async () => [];
  deps.driveFirst = async (session, fixture, http, checks) => {
    seen = await checks.selected("after Select", [10]);
    return { applicationRecords: [{ pid: 10, startTime: "1" }] };
  };
  await trustedFixture("d04-deno", deps);
  assert.deepEqual(seen, {
    ports: { 49191: true, 45000: true },
    supervisors: 0,
    editorTooling: [],
  });
  // A leftover process is named in the cleanup failure.
  const left = trustedDeps({ processes: [7, 8] });
  left.processRecord = async (pid) =>
    pid === 7 ? { cmdline: "deno run main.ts" } : null;
  await assert.rejects(
    trustedFixture("d04-deno", left),
    /"processes":\["7 deno run main.ts",8\]/,
  );
});

test("cleanup waits briefly for an editor helper that outlives its window", async () => {
  // A language server still present at the first look, gone at the next.
  let looks = 0;
  const deps = trustedDeps();
  deps.processesUnder = async () => (looks++ === 0 ? [7] : []);
  deps.settleGraceMs = 2000;
  const result = await trustedFixture("d04-deno", deps);
  assert.deepEqual(result.afterClose.processes, []);
  assert.ok(result.afterClose.waitedMs >= 200);
});

test("link trust follows the editor's trusted-domain rules", () => {
  assert.equal(linkTrusted(SECURITY_DOC, ["https://open-vsx.org"]), false);
  assert.equal(linkTrusted(SECURITY_DOC, ["https://github.com"]), true);
  assert.equal(linkTrusted(SECURITY_DOC, ["https://*.github.com"]), false);
  assert.equal(
    linkTrusted("https://docs.github.com/x", ["https://*.github.com"]),
    true,
  );
  assert.equal(linkTrusted(SECURITY_DOC, ["http://github.com"]), false);
  assert.equal(
    linkTrusted(SECURITY_DOC, ["https://github.com/setu-ts/"]),
    true,
  );
  assert.equal(linkTrusted(SECURITY_DOC, ["https://github.com/other/"]), false);
  assert.equal(linkTrusted(SECURITY_DOC, ["*"]), true);
  assert.equal(linkTrusted(SECURITY_DOC, ["not a domain"]), false);
  assert.equal(linkTrusted(SECURITY_DOC, []), false);
});

test("the trust-off lane requires the product's own refusal and nothing touched", () =>
  scratch(async (root) => {
    const driven = (overrides = {}) => ({
      viewText: "Setu-TS Projects\nTurn on Workspace Trust",
      launch: { offered: true, dialog: null, input: false },
      startup: ["*"],
      turnedOn: {
        restartPrompt: "A setting has changed that requires a restart",
        viewText: "Restart the editor to apply the Workspace Trust change.",
        launch: { offered: true, dialog: null, input: false },
      },
      hostRestarted: {
        extensionHost: { pid: 2, tids: [2] },
        viewText: "Restart the editor to apply the Workspace Trust change.",
        launch: { offered: true, dialog: null, input: false },
      },
      bracket: [0, 1e12],
      extensionHost: { pid: 1, tids: [1] },
      editor: [1],
      snapshot: [{ pid: 7, ppid: 1, cmdline: "zsh -il", tids: [7] }],
      under: [7],
      ...overrides,
    });
    const deps = (
      run,
      { activated = true, trace = "", open = false } = {},
    ) => ({
      ...fileDeps,
      productActivated: async () => activated,
      restoreFixture: async (name) => `/fx/${name}`,
      portClosed: async () => !open,
      scratch: (name) => join(root, name),
      driveTrustOff: null,
      hostRun: async (options) => {
        assert.equal(options.workspace, "/fx/d04-deno");
        await writeTrace(options, trace);
        return { driven: run, dirs: { user: "/u" } };
      },
    });
    const passed = await trustOffLane(deps(driven()));
    assert.equal(passed.detail.activated, true);
    // Review R2: the machine's process list is not recorded.
    assert.deepEqual(
      ["snapshot", "under", "editor"].filter((key) => key in passed.driven),
      [],
    );
    assert.equal(passed.detail.turnedOn.restartPrompt.length > 0, true);
    // Review R1: turned on but not restarted, Launch must still open nothing.
    await assert.rejects(
      trustOffLane(
        deps(
          driven({
            turnedOn: {
              restartPrompt: null,
              viewText: "x",
              launch: {
                offered: true,
                dialog: "Launch d04-deno?",
                input: false,
              },
            },
          }),
        ),
      ),
      /Launch opened a modal turned on, not restarted \(Launch d04-deno\?\)/,
    );
    await assert.rejects(
      trustOffLane(deps(driven({ turnedOn: undefined }))),
      /no turned on, not restarted phase/,
    );
    // Review S1: the product starts with the editor, and an extension-host
    // restart is not a restart of the editor.
    assert.deepEqual(passed.detail.startup, ["*"]);
    await assert.rejects(
      trustOffLane(
        deps(
          driven({
            hostRestarted: {
              launch: { offered: true, dialog: null, input: true },
            },
          }),
        ),
      ),
      /Launch asked for input extension host restarted/,
    );
    await assert.rejects(
      trustOffLane(deps(driven({ hostRestarted: undefined }))),
      /no extension host restarted phase/,
    );
    await assert.rejects(
      trustOffLane(deps(driven({ startup: ["onCommand"] }))),
      /did not activate at the editor's start \(onCommand\)/,
    );
    await assert.rejects(
      trustOffLane(deps(driven({ startup: undefined }))),
      /did not activate at the editor's start \(no activation\)/,
    );
    assert.deepEqual(passed.detail.after.editorTooling, ["7 zsh -il"]);
    await assert.rejects(
      trustOffLane(
        deps(
          driven({ launch: { offered: true, dialog: "Launch?", input: true } }),
        ),
      ),
      /Launch opened a modal trust off \(Launch\?\); Launch asked for input trust off/,
    );
    await assert.rejects(
      trustOffLane(deps(driven(), { activated: false })),
      /the product never activated/,
    );
    await assert.rejects(
      trustOffLane(
        deps(driven(), {
          trace:
            '1 5.000000 openat(AT_FDCWD, "/fx/d04-deno/deno.json", O_RDONLY) = 3',
        }),
      ),
      /file access during refusal/,
    );
    await assert.rejects(
      trustOffLane(deps(driven(), { open: true })),
      /after the commands: ports 49191 are open/,
    );
    // Missing process data is read as nothing found, not as a pass of
    // a stray: only the editor's descendants count as tooling.
    const bare = await trustOffLane(
      deps(
        driven({ editor: undefined, snapshot: undefined, under: undefined }),
      ),
    );
    assert.deepEqual(bare.detail.after.editorTooling, []);
  }));
