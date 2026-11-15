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
import { join } from "node:path";
import {
  canary,
  checkOpened,
  closedPorts,
  egressFixture,
  freePort,
  httpStatus,
  linkRecorder,
  parseArgs,
  restrictedLane,
  trustedFixture,
  virtualLane,
  writeEvidence,
} from "../../scripts/release/host-lanes.mjs";
import {
  classify,
  mergeRoles,
  parseTrace,
  rolesFrom,
} from "../../scripts/release/audit-network.mjs";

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
    }),
    driveRestart: async (session, fixture) => ({ restart: fixture.name }),
  };
}

test("a trusted fixture runs two sessions on one profile and checks cleanup after each", async () => {
  const deps = trustedDeps();
  const result = await trustedFixture("d04-deno", deps);
  assert.equal(result.appPort, 45000);
  assert.deepEqual(result.first.driven, { first: "d04-deno", port: 45000 });
  assert.deepEqual(result.restart.driven, { restart: "d04-deno" });
  assert.deepEqual(result.afterClose.ports, { 49191: true, 45000: true });
  assert.deepEqual(deps.calls[0].extraEnv, { PORT: "45000" });
  assert.equal(deps.calls[1].reuse.scratch, "/scratch");
  const ws = await trustedFixture("d04-node-ws", trustedDeps());
  assert.deepEqual(
    Object.keys(ws.end.ports).map(Number).sort(),
    [43101, 43102, 49191],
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
});

const refusal = (overrides = {}) => ({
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
      assert.ok((await stat(join(workspace, "deno.json"))).isFile());
      await assert.rejects(stat(join(workspace, "node_modules")));
      return { driven };
    };
    const deps = {
      source,
      scratch: (name) => `/s/${name}`,
      driveRefusal: null,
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

test("the virtual lane requires that no product command is offered", async () => {
  const deps = (driven) => ({
    scratch: () => "/s",
    driveRefusal: null,
    hostRun: async () => ({ driven }),
  });
  assert.deepEqual((await virtualLane(deps(refusal()))).detail, refusal());
  await assert.rejects(
    virtualLane(
      deps(
        refusal({ refresh: { offered: true, dialogs: [], notifications: [] } }),
      ),
    ),
    /offered refresh/,
  );
});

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
      hits: [{ request: "CONNECT redirector.gvt1.com:443" }],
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
    assert.deepEqual(result.proxyRequests, ["CONNECT redirector.gvt1.com:443"]);
    assert.equal(
      result.documentation.url,
      "https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md",
    );
    assert.equal(result.threads, 3);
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
