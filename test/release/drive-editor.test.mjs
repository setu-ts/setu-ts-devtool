import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REFUSAL_COMMANDS,
  TITLES,
  answerDialog,
  answerInput,
  attach,
  checkScope,
  closeActiveEditor,
  closeWindow,
  driveControl,
  driveRefusal,
  hostileWebview,
  inspectWorkflow,
  launchScope,
  launchSelected,
  openDocumentation,
  paletteRows,
  panelState,
  pick,
  restartWorkflow,
  runCommand,
  selectProject,
  statusText,
  timeouts,
  until,
} from "../../scripts/release/drive-editor.mjs";

// The real editor's waits, shrunk: the fake answers at once.
Object.assign(timeouts, {
  workbench: 200,
  widget: 200,
  dialog: 200,
  live: 300,
  ready: 300,
  capture: 600,
  link: 200,
  ui: 600,
  palette: 1,
  fill: 50,
  paletteWait: 50,
  refusal: 1,
  decline: 1,
  refresh: 1,
  settle: 1,
  restart: 1,
  poll: 5,
  trace: 5,
});
import { FakePanel, FakeWorkbench, fakeChromium } from "./fake-workbench.mjs";

const DIR = "/fixtures/d04-deno";
const DIALOG = (runtime = "Deno: /usr/bin/deno") =>
  `Launch d04-deno?\nFolder: ${DIR}\nStarts: d04-deno\nInspects: d04-deno\n${runtime}\nDiagnostics port: 49191\n\nStop ends everything this launch starts.`;
const fixture = {
  label: "d04-deno",
  member: null,
  diagnosticsPort: 49191,
  expected: {
    directory: DIR,
    starts: "d04-deno",
    instrumented: "d04-deno",
    runtime: "deno",
    port: 49191,
  },
};

/**
 * The product, scripted: Select picks, Launch asks for the port and confirms,
 * Open Inspection shows the capture, Clear and Stop act on it. `http` adds a
 * request to the capture while Live.
 */
function product(options = {}) {
  const capture = new FakePanel({
    onButton: {
      "Clear capture": () => (capture.rows = []),
      "Stop application": () => (ui.status = "Setu: Idle"),
      Security: () =>
        ui.showDialog(
          "Do you want Code - OSS to open the external website?",
          ["Open", "Copy", "Cancel"],
          () => (ui.opened = true),
        ),
    },
    ...options.panel,
  });
  const ui = new FakeWorkbench({
    commands: {
      [TITLES.refresh]: () => {},
      [TITLES.select]: () =>
        ui.showQuickPick(
          options.projects ?? ["d04-deno", "other"],
          (label) => (ui.selected = label),
        ),
      [TITLES.launch]: () => {
        const confirm = () =>
          ui.showDialog(
            options.dialog ?? DIALOG(),
            ["Launch", "Cancel"],
            (button) => {
              if (button === "Launch")
                ui.status = options.launchedStatus ?? "Setu: Live";
            },
          );
        if (ui.selected === "api") confirm();
        else
          ui.showInput("Diagnostics port", "4919", (value) => {
            ui.port = value;
            confirm();
          });
      },
      [TITLES.inspect]: () => (ui.panel = capture),
      ...options.commands,
    },
    status: options.status ?? "Setu: Idle",
  });
  let operation = 0;
  const http = async (path) => {
    if (ui.status !== "Setu: Live") return 0;
    if (path !== "/ready" || options.captureReady)
      capture.request(`op${++operation}`);
    return options.httpStatus ?? 200;
  };
  return { ui, capture, http };
}

test("until retries, returns the first truthy value and reports the last error", async () => {
  let n = 0;
  assert.equal(
    await until(
      async () => (++n === 3 ? "done" : n === 1 ? undefined : false),
      { poll: 1 },
    ),
    "done",
  );
  await assert.rejects(
    until(
      async () => {
        throw new Error("boom");
      },
      { timeoutMs: 20, poll: 5, what: "x" },
    ),
    /Timed out waiting for x: boom/,
  );
  await assert.rejects(
    until(async () => undefined, { timeoutMs: 10, poll: 5 }),
    /condition$/,
  );
});

test("attaching retries the debugging endpoint and finds the workbench page", async () => {
  const { ui } = product();
  const chromium = fakeChromium(ui, { failures: 2 });
  const { page } = await attach(9400, chromium);
  assert.equal(page, ui);
  assert.equal(chromium.attempts(), 3);
});

test("palette rows, running commands, picks, input and dialogs", async () => {
  const { ui } = product();
  assert.deepEqual(await paletteRows(ui, "Setu-TS: Select"), [TITLES.select]);
  assert.equal(await runCommand(ui, "select"), true);
  await pick(ui, "d04-deno");
  assert.equal(ui.selected, "d04-deno");
  assert.equal(
    await runCommand(ui, "stop"),
    false,
    "a command the palette lacks",
  );
  assert.equal(ui.palette, null);
  await runCommand(ui, "launch");
  await answerInput(ui, "49191");
  assert.equal(ui.port, "49191");
  assert.equal(await answerDialog(ui, "Cancel"), DIALOG());
  assert.equal(ui.status, "Setu: Idle");
  // A box that does not take the typed value is refused.
  ui.showInput("Port", "", () => {});
  ui.keyboard.type = async () => {};
  await assert.rejects(answerInput(ui, "49191"), /holds "", not "49191"/);
});

test("the launch dialog's scope is parsed and checked", () => {
  const scope = launchScope(DIALOG());
  assert.deepEqual(scope, {
    title: "d04-deno",
    directory: DIR,
    starts: "d04-deno",
    instrumented: "d04-deno",
    runtime: { kind: "deno", path: "/usr/bin/deno" },
    port: 49191,
  });
  checkScope(scope, fixture.expected);
  const node = launchScope(DIALOG("Node: /usr/bin/node (npm 11.19.1)"));
  checkScope(node, { ...fixture.expected, runtime: "node" });
  assert.throws(
    () =>
      checkScope(launchScope(DIALOG("Node: /usr/bin/node")), {
        ...fixture.expected,
        runtime: "node",
      }),
    /no npm version/,
  );
  assert.deepEqual(launchScope("nothing"), {
    title: null,
    directory: null,
    starts: null,
    instrumented: null,
    runtime: null,
    port: null,
  });
  assert.throws(
    () => checkScope(launchScope("nothing"), fixture.expected),
    /directory null, starts null, instrumented null, runtime undefined, port null/,
  );
});

test("a refusal context records what each command offered and declines dialogs", async () => {
  const { ui } = product();
  ui.restricted = true;
  ui.commands[TITLES.refresh] = () =>
    ui.showDialog("Trust this folder?", ["Trust", "Don't Trust"], () => {});
  ui.commands[TITLES.select] = () => ui.showQuickPick(["d04-deno"], () => {});
  ui.commands[TITLES.launch] = () =>
    ui.notifications.push("Setu-TS could not prepare");
  delete ui.commands[TITLES.inspect];
  const result = await driveRefusal(ui);
  assert.equal(result.restrictedBadge, true);
  assert.deepEqual(Object.keys(result.commands), REFUSAL_COMMANDS);
  assert.deepEqual(result.commands.refresh.dialogs, [
    {
      text: "Trust this folder?",
      buttons: ["Trust", "Don't Trust"],
      chose: "Don't Trust",
    },
  ]);
  assert.equal(result.commands.select.quickInput, "quick input");
  assert.deepEqual(result.commands.launch.notifications, [
    "Setu-TS could not prepare",
  ]);
  assert.deepEqual(result.commands.inspect, {
    offered: false,
    dialogs: [],
    notifications: [],
  });
  // A dialog with only a granting button stops the run.
  ui.commands[TITLES.refresh] = () =>
    ui.showDialog("Trust?", ["Trust"], () => {});
  await assert.rejects(
    driveRefusal(ui),
    /No declining button in a dialog offering Trust/,
  );
});

test("the trusted control waits for a refused access, and needs one", async () => {
  const { ui } = product();
  let refreshed = 0;
  ui.commands[TITLES.refresh] = () => refreshed++;
  const host = { tids: [4] };
  const brackets = [];
  // The access is traced late, as a slow editor's is.
  const driven = await driveControl(ui, host, async (so) => {
    assert.equal(refreshed, 1);
    assert.equal(so.extensionHost, host);
    brackets.push(so.bracket);
    return brackets.length < 4 ? 0 : 2;
  });
  assert.equal(brackets.length, 4);
  assert.deepEqual(driven, { bracket: brackets[3], extensionHost: host });
  assert.ok(driven.bracket[1] > brackets[0][1], "the bracket stays open");
  assert.equal(driven.bracket[0], brackets[0][0]);
  await assert.rejects(
    driveControl(ui, host, async () => 0),
    /Timed out waiting for the trusted control to read a project file/,
  );
  delete ui.commands[TITLES.refresh];
  await assert.rejects(
    driveControl(ui, host, async () => 1),
    /The control's palette has no Refresh/,
  );
});

test("closing the window and the active editor go through the palette", async () => {
  const { ui } = product();
  let closed = false;
  await closeWindow(ui, { close: async () => (closed = true) });
  assert.equal(ui.closed, true);
  assert.equal(closed, true);
  ui.panel = new FakePanel();
  await closeActiveEditor(ui);
  assert.equal(ui.panel, null);
  delete ui.commands["Close Window"];
  delete ui.commands["View: Close Editor"];
  await assert.rejects(
    closeWindow(ui, { close: async () => {} }),
    /no Close Window/,
  );
  await assert.rejects(closeActiveEditor(ui), /no Close Editor/);
});

test("status, selection and launch through the real commands", async () => {
  const { ui } = product();
  assert.equal(await statusText(ui), "Setu: Idle");
  await selectProject(ui, "d04-deno");
  const scope = await launchSelected(ui, fixture);
  assert.equal(scope.port, 49191);
  assert.equal(ui.port, "49191");
  assert.equal(await statusText(ui), "Setu: Live");
  ui.status = null;
  assert.equal(await statusText(ui), null);
  // A workspace member takes its port from the manifest: no prompt.
  const member = product({
    projects: ["api"],
    dialog: DIALOG().replace("Starts: d04-deno", "Starts: api, worker"),
  });
  await selectProject(member.ui, "api");
  await launchSelected(member.ui, {
    ...fixture,
    label: "api",
    member: "api",
    expected: { ...fixture.expected, starts: "api, worker" },
  });
  assert.equal(member.ui.port, undefined);
  for (const key of ["refresh", "select", "launch"]) {
    const { ui: missing } = product();
    delete missing.commands[TITLES[key]];
    const run =
      key === "launch"
        ? launchSelected(missing, fixture)
        : selectProject(missing, "d04-deno");
    await assert.rejects(
      run,
      new RegExp(
        `no ${key === "refresh" ? "Refresh" : key === "select" ? "Select" : "Launch"} command`,
      ),
    );
  }
});

test("the first-session workflow: capture, filter, select, Clear, reopen", async () => {
  const { ui, http } = product();
  await selectProject(ui, "d04-deno");
  await launchSelected(ui, fixture);
  const evidence = await inspectWorkflow(ui, http);
  assert.deepEqual(evidence.captured, {
    requests: 1,
    quality: "Lost before they were read: 0",
    nodes: 1,
    routes: 1,
  });
  assert.deepEqual(evidence.filtered, { term: "Route r1", rows: 1 });
  assert.deepEqual(evidence.selected, ["Request", "Handler"]);
  assert.equal(evidence.afterClear, 1);
  assert.equal(evidence.reopened, 1);
  assert.equal((await panelState(ui.panel)).state, "Running");
  ui.panel.state = "Not connected";
  assert.equal((await panelState(ui.panel)).state, null);
});

test("the workflow fails on a missing capture, empty graph or restored records", async () => {
  const silent = product({ panel: { nodes: ["n"] } });
  silent.ui.status = "Setu: Live";
  const noCapture = async (path) =>
    path === "/ready" || path === "/items" ? 200 : 0;
  await assert.rejects(
    inspectWorkflow(silent.ui, noCapture),
    /the \/items request.*panel showed/,
  );
  const empty = product({ panel: { nodes: [] } });
  empty.ui.status = "Setu: Live";
  await assert.rejects(
    inspectWorkflow(empty.ui, empty.http),
    /composition is empty/,
  );
  const bare = product({ panel: { routes: [] } });
  bare.ui.status = "Setu: Live";
  await assert.rejects(inspectWorkflow(bare.ui, bare.http), /route list is/);
  // A pane that is not the request's own does not count as a selection.
  const stepless = product();
  stepless.ui.status = "Setu: Live";
  stepless.capture.steps = ["Request"];
  await assert.rejects(
    inspectWorkflow(stepless.ui, stepless.http),
    /the selected request's steps/,
  );
  const failing = product();
  failing.ui.status = "Setu: Live";
  await assert.rejects(
    inspectWorkflow(failing.ui, async (path) =>
      path === "/ready" ? 200 : 500,
    ),
    /\/items did not answer 200$/,
  );
  // A Clear after which /items fails, too.
  const after = product();
  after.ui.status = "Setu: Live";
  let items = 0;
  await assert.rejects(
    inspectWorkflow(after.ui, async (path) => {
      if (path === "/ready") return 200;
      if (++items === 1) return after.http(path);
      return 500;
    }),
    /after Clear/,
  );
  const neverReady = product();
  neverReady.ui.status = "Setu: Live";
  await assert.rejects(
    inspectWorkflow(neverReady.ui, async () => 0),
    /the application's \/ready/,
  );
  // A Clear that leaves old records behind is caught as a rewound cursor.
  const rewinding = product();
  rewinding.ui.status = "Setu: Live";
  rewinding.capture.onButton["Clear capture"] = () => {
    const kept = rewinding.capture.rows.slice(0, 2);
    rewinding.capture.rows = [];
    // A rewound cursor re-delivers the cleared records with the next batch.
    const request = rewinding.capture.request.bind(rewinding.capture);
    rewinding.capture.request = (operation) => {
      rewinding.capture.rows.push(...kept);
      request(operation);
    };
  };
  await assert.rejects(
    inspectWorkflow(rewinding.ui, rewinding.http),
    /Clear restored 1 requests/,
  );
  // A reopened panel with another record that reads the same is not the same.
  const swapped = product();
  swapped.ui.status = "Setu: Live";
  let opened = 0;
  swapped.ui.commands[TITLES.inspect] = () => {
    swapped.ui.panel = swapped.capture;
    if (++opened === 1) return;
    swapped.capture.rows = [];
    swapped.capture.request("older");
  };
  await assert.rejects(
    inspectWorkflow(swapped.ui, swapped.http),
    /restored records it had not shown/,
  );
});

test("the restart workflow: nothing restored, explicit relaunch, Stop from the panel", async () => {
  const { ui, http } = product({ captureReady: true });
  const evidence = await restartWorkflow(ui, fixture, http);
  assert.deepEqual(evidence.atStart, {
    activated: { projects: 2 },
    status: "Setu: Idle",
  });
  assert.ok(evidence.relaunched >= 1);
  assert.equal(evidence.statusAfterStop, "Setu: Idle");
  const live = product({ status: "Setu: Live" });
  await assert.rejects(
    restartWorkflow(live.ui, fixture, live.http),
    /not Idle: restored or reattached/,
  );
  const restored = product();
  restored.ui.panel = new FakePanel();
  await assert.rejects(
    restartWorkflow(restored.ui, fixture, restored.http),
    /panel was restored/,
  );
});

test("hostile webview requests are evaluated inside the panel frame", async () => {
  const panel = new FakePanel({
    evaluate: (url) => ({
      fetch: `blocked: ${url}`,
      image: "blocked",
      socket: "blocked",
    }),
  });
  assert.deepEqual(await hostileWebview(panel, "http://127.0.0.1:1"), {
    fetch: "blocked: http://127.0.0.1:1",
    image: "blocked",
    socket: "blocked",
  });
});

test("the in-page hostile probe reports blocked and completed attempts", async () => {
  const realFetch = globalThis.fetch;
  const realImage = globalThis.Image;
  const realSocket = globalThis.WebSocket;
  try {
    globalThis.fetch = async () => {
      throw new TypeError("CSP");
    };
    globalThis.Image = class {
      set src(value) {
        setTimeout(() => this.onerror(), 1);
      }
    };
    globalThis.WebSocket = class {
      constructor() {
        setTimeout(() => this.onerror(), 1);
      }
    };
    assert.deepEqual(
      await hostileWebview(new FakePanel(), "http://127.0.0.1:1"),
      {
        fetch: "blocked: TypeError",
        image: "blocked",
        socket: "blocked",
      },
    );
    globalThis.fetch = async () => ({});
    globalThis.Image = class {
      set src(value) {
        setTimeout(() => this.onload(), 1);
      }
    };
    globalThis.WebSocket = class {
      constructor() {
        setTimeout(() => this.onopen(), 1);
      }
    };
    assert.deepEqual(
      await hostileWebview(new FakePanel(), "http://127.0.0.1:1"),
      {
        fetch: "completed",
        image: "loaded",
        socket: "opened",
      },
    );
    globalThis.WebSocket = class {
      constructor() {
        throw new SyntaxError("bad url");
      }
    };
    assert.equal(
      (await hostileWebview(new FakePanel(), "http://127.0.0.1:1")).socket,
      "blocked: SyntaxError",
    );
  } finally {
    globalThis.fetch = realFetch;
    globalThis.Image = realImage;
    globalThis.WebSocket = realSocket;
  }
});

test("the documentation link is confirmed through the editor's own dialog", async () => {
  const { ui, capture } = product();
  const text = await openDocumentation(ui, capture);
  assert.match(text, /open the external website/);
  assert.equal(ui.opened, true);
});

import {
  STRESS_TERMS,
  STRESS_TABS,
  STRESS_TAB_ACTIONS,
  burst,
  measuredAction,
  notifications,
  nothingRestored,
  stressWorkflow,
} from "../../scripts/release/drive-editor.mjs";

test("notifications and the nothing-restored check", async () => {
  const { ui } = product();
  ui.notifications.push("x".repeat(400));
  assert.equal((await notifications(ui))[0].length, 300);
  assert.deepEqual(await nothingRestored(ui), {
    activated: { projects: 2 },
    status: "Setu: Idle",
  });
  // Review F4: no status item after activation is nothing restored.
  ui.status = null;
  assert.deepEqual((await nothingRestored(ui)).status, null);
  // Without the activated product's project list nothing is proven.
  const inactive = product({ projects: [] });
  inactive.ui.status = null;
  await assert.rejects(
    nothingRestored(inactive.ui),
    /the activated product's project list/,
  );
  ui.status = "Setu: Live";
  await assert.rejects(nothingRestored(ui), /restored or reattached/);
  ui.status = "Setu: Idle";
  ui.panel = new FakePanel();
  await assert.rejects(nothingRestored(ui), /panel was restored/);
});

test("measured actions alternate filters and selection inside the panel", async () => {
  const panel = new FakePanel();
  const seen = [];
  panel.evaluateResult = (arg) => {
    seen.push(arg);
    return { kind: arg.select ? "select" : "filter", ms: 12 };
  };
  assert.deepEqual(await measuredAction(panel, 0), { kind: "filter", ms: 12 });
  assert.deepEqual(await measuredAction(panel, 2), { kind: "select", ms: 12 });
  await measuredAction(panel, STRESS_TAB_ACTIONS);
  assert.deepEqual(seen, [
    { select: false, term: "200", tab: "requests" },
    { select: true, term: "", tab: "requests" },
    { select: true, term: "", tab: "composition" },
  ]);
  assert.equal(new Set(STRESS_TABS).size, 3);
});

test("a selection is measured to its own details, not to a frame on its way", async () => {
  const item = (id, click = () => {}) => ({ dataset: { id }, click });
  const app = { dataset: { frame: "1", filter: "", shown: "e1" } };
  let observed;
  const clicked = [];
  const rows = ["e1", "e2"].map((id) => item(id, () => clicked.push(id)));
  const input = { dispatchEvent: () => {} };
  const names = ["document", "MutationObserver"];
  const saved = names.map((name) => globalThis[name]);
  globalThis.document = {
    querySelector: (selector) =>
      selector === "#app"
        ? app
        : selector.startsWith("[data-tab")
          ? { getAttribute: () => "true" }
          : input,
    querySelectorAll: () => rows,
  };
  globalThis.MutationObserver = class {
    constructor(callback) {
      observed = callback;
    }
    observe() {}
    disconnect() {}
  };
  try {
    let result;
    const run = measuredAction(new FakePanel(), 2).then((r) => (result = r));
    // Built before the click: a new frame, still showing the old record.
    app.dataset.frame = "2";
    observed();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(result, undefined);
    app.dataset.frame = "3";
    app.dataset.shown = "e2";
    observed();
    await run;
    assert.equal(result.kind, "select");
    assert.ok(result.ms < 3000);
    // The record already shown would answer at once: the other was clicked.
    assert.deepEqual(clicked, ["e2"]);
    // With nothing left to select, the action clears the filter instead.
    rows.length = 1;
    app.dataset.shown = "e1";
    const cleared = measuredAction(new FakePanel(), 2);
    app.dataset.frame = "4";
    observed();
    assert.equal((await cleared).kind, "filter");
  } finally {
    names.forEach((name, i) => (globalThis[name] = saved[i]));
  }
});

test("consecutive filter actions never ask for the filter already applied", () => {
  let applied = null;
  for (let index = 0; index < 1000; index++) {
    if (index % 3 === 2) continue;
    const term = STRESS_TERMS[index % STRESS_TERMS.length];
    assert.notEqual(term, applied, `action ${index}`);
    applied = term;
  }
});

test("the burst is refused when the host keeps an early value, and recovers", async () => {
  const { ui, capture } = product();
  ui.panel = capture;
  capture.request("op1");
  const outcome = async (filters) => {
    capture.evaluateResult = () => filters;
    const { refused, filtersAfterBurst, panelDisposed, recovered } =
      await burst(ui, capture, 100);
    assert.deepEqual(filtersAfterBurst, filters);
    assert.equal(panelDisposed, false);
    return [refused, recovered];
  };
  // The host applied an early message, and the panel asked again by itself.
  assert.deepEqual(await outcome(["zz-no-match", ""]), [true, true]);
  // All 100 applied: the box and the list agree, so nothing was refused.
  assert.deepEqual(await outcome([""]), [false, true]);
  // The list stayed filtered above an empty box, or no frame came at all.
  assert.deepEqual(await outcome(["zz-no-match", "zz-no-match"]), [
    true,
    false,
  ]);
  assert.deepEqual(await outcome([]), [false, false]);
  // A panel that went away counts as refused, is reopened, and did not recover.
  const gone = new FakePanel({
    evaluate: () => {
      throw new Error("frame detached");
    },
  });
  const disposed = await burst(ui, gone, 100);
  assert.deepEqual(
    [disposed.refused, disposed.panelDisposed, disposed.recovered],
    [true, true, false],
  );
  assert.equal(disposed.frame, capture);
  // A panel that never shows rows again has not recovered.
  const empty = product();
  empty.ui.panel = empty.capture;
  empty.capture.evaluateResult = () => ["zz-no-match", ""];
  assert.equal((await burst(empty.ui, empty.capture, 100)).recovered, false);
});

test("the burst follows a frame and reads the filters of the next ones", async () => {
  const app = { dataset: { frame: "1", filter: "" } };
  const typed = [];
  const input = { dispatchEvent: () => typed.push(input.value) };
  let observed;
  let observing = true;
  const names = ["document", "MutationObserver"];
  const saved = names.map((name) => globalThis[name]);
  globalThis.document = {
    querySelector: (selector) => (selector === "#app" ? app : input),
  };
  globalThis.MutationObserver = class {
    constructor(callback) {
      observed = callback;
    }
    observe() {}
    disconnect() {
      observing = false;
    }
  };
  const draw = (frame, filter) => {
    Object.assign(app.dataset, { frame, filter });
    observed();
  };
  try {
    const { ui, capture } = product();
    ui.panel = capture;
    capture.request("op1");
    capture.evaluate = (body, argument) => {
      const filters = body(argument);
      // Nothing is sent before a frame, or by a change that is not a frame.
      observed();
      assert.deepEqual(typed, ["zz-first"]);
      draw("2", "zz-first");
      assert.equal(typed.length, 6);
      assert.deepEqual(typed.slice(-2), ["zz-no-match", ""]);
      draw("3", "zz-no-match");
      assert.equal(observing, true);
      draw("4", "");
      assert.equal(observing, false);
      return filters;
    };
    const result = await burst(ui, capture, 5);
    assert.deepEqual(result.filtersAfterBurst, ["zz-no-match", ""]);
    assert.deepEqual([result.refused, result.recovered], [true, true]);
  } finally {
    names.forEach((name, index) => (globalThis[name] = saved[index]));
  }
});

test("the stress workflow runs load and actions, the burst, Clears and reopens", async () => {
  globalThis.requestAnimationFrame ??= (callback) =>
    setTimeout(() => callback(performance.now()), 2);
  const { ui, capture, http } = product({
    status: "Setu: Live",
  });
  capture.evaluateResult = (arg) =>
    typeof arg === "number" ? ["zz-no-match", ""] : { kind: "filter", ms: 40 };
  // The host still shows another tab's filter, which matches every request:
  // a full page, but not the unfiltered counts.
  let asked = 0;
  Object.defineProperty(capture, "answered", {
    get: () => (++asked <= 2 ? "route" : undefined),
  });
  capture.lost = () => (asked <= 2 ? "7" : "0");
  const calls = [];
  const result = await stressWorkflow(ui, {
    http,
    loadRun: async () => {
      // A full first page, as the unfiltered panel shows after the load.
      for (let i = 0; i < 100; i++) await http("/items");
      return { count: 5 };
    },
    hooks: {
      baseline: async () => calls.push("baseline"),
      settle: async () => calls.push("settle"),
    },
    actions: 6,
    paceMs: 1,
    clears: 2,
    reopens: 2,
  });
  assert.deepEqual(calls, ["baseline", "settle"]);
  assert.deepEqual(result.latencies, [40, 40, 40, 40, 40, 40]);
  assert.deepEqual(result.loaded, { count: 5 });
  assert.equal(result.quality, "Lost before they were read: 0");
  assert.equal(result.burst.refused, true);
  assert.equal(result.staleAfterClear, false);
  assert.ok(
    result.frames === null || typeof result.frames.maxGapMs === "number",
  );
  assert.equal(ui.status, "Setu: Idle");
  // Records reappearing in a reopened panel are reported.
  const stale = product({ status: "Setu: Live" });
  stale.capture.evaluateResult = (arg) =>
    typeof arg === "number" ? ["zz-no-match", ""] : { kind: "filter", ms: 1 };
  stale.ui.commands[TITLES.inspect] = () => {
    stale.ui.panel = stale.capture;
    if (stale.capture.rows.length === 0 && stale.reopened++ > 0)
      stale.capture.request("old");
  };
  stale.reopened = 0;
  const staleResult = await stressWorkflow(stale.ui, {
    http: stale.http,
    loadRun: async () => {
      for (let i = 0; i < 100; i++) await stale.http("/items");
      return {};
    },
    hooks: { baseline: async () => {}, settle: async () => {} },
    actions: 1,
    paceMs: 1,
    clears: 1,
    reopens: 2,
  });
  assert.equal(staleResult.staleAfterClear, true);
});

import {
  hostileLabels,
  occupiedLaunch,
} from "../../scripts/release/drive-editor.mjs";

test("an occupied diagnostics port fails the launch with a Setu-TS message", async () => {
  const options = { captureReady: true };
  const { ui, http } = product(options);
  const events = [];
  const occupy = async () => {
    events.push("occupy");
    options.launchedStatus = "Setu: Failed";
    ui.notifications = ["Setu-TS could not start the application."];
    return async () => {
      events.push("release");
      delete options.launchedStatus;
      ui.notifications = [];
    };
  };
  const evidence = await restartWorkflow(ui, fixture, http, occupy);
  assert.deepEqual(evidence.occupiedPort, {
    status: "Setu: Failed",
    messages: ["Setu-TS could not start the application."],
  });
  assert.deepEqual(events, ["occupy", "release"]);
  assert.equal(evidence.statusAfterStop, "Setu: Idle");
  // The port is released even when the launch cannot be attempted.
  const bare = product({ commands: { [TITLES.launch]: undefined } });
  delete bare.ui.commands[TITLES.launch];
  events.length = 0;
  await assert.rejects(
    occupiedLaunch(bare.ui, fixture, occupy),
    /no Launch command/,
  );
  assert.deepEqual(events, ["occupy", "release"]);
});

test("approved hostile labels show as text and nothing they spell takes effect", async () => {
  const labels = ["<img src=x onerror=1>", "${globalThis.__setuHostile=1}"];
  const state = {
    rows: labels.map((label) => `GET\t/labels/${label}\t0\t0\t–`),
  };
  const clean = { hostile: null, images: 0, injected: 0 };
  const frame = (probe) => new FakePanel({ evaluate: () => probe });
  assert.deepEqual(await hostileLabels(frame(clean), state, labels), {
    shown: 2,
    ...clean,
  });
  await assert.rejects(
    hostileLabels(frame(clean), { rows: [] }, labels),
    /does not show 2 approved hostile labels as text/,
  );
  for (const probe of [
    { ...clean, hostile: 1 },
    { ...clean, images: 1 },
    { ...clean, injected: 1 },
  ])
    await assert.rejects(
      hostileLabels(frame(probe), state, labels),
      /A hostile label took effect/,
    );
  // The in-page probe itself, run against a minimal document.
  const realDocument = globalThis.document;
  globalThis.document = {
    images: [],
    scripts: [{ textContent: "__setuHostile = 1" }, { textContent: "" }],
  };
  try {
    await assert.rejects(
      hostileLabels(new FakePanel(), state, labels),
      /"injected":1/,
    );
  } finally {
    globalThis.document = realDocument;
  }
});

test("a failed stress run stops its frame probe", async () => {
  globalThis.requestAnimationFrame ??= (callback) =>
    setTimeout(() => callback(performance.now()), 2);
  // One request: the unfiltered first page never fills, so the run fails.
  const { ui, capture, http } = product({ status: "Setu: Live" });
  capture.evaluateResult = () => ({ kind: "filter", ms: 1 });
  await assert.rejects(
    stressWorkflow(ui, {
      http,
      loadRun: async () => ({}),
      hooks: { baseline: async () => {}, settle: async () => {} },
      actions: 1,
      paceMs: 1,
      clears: 0,
      reopens: 0,
    }),
    /the unfiltered panel after the load/,
  );
  assert.equal(globalThis.__setuFrames, null);
});

test("a command registered after the query is found by re-entering it", async () => {
  const { ui } = product();
  const refresh = ui.commands[TITLES.refresh];
  delete ui.commands[TITLES.refresh];
  setTimeout(() => (ui.commands[TITLES.refresh] = refresh), 20);
  assert.equal(await runCommand(ui, "refresh"), true);
  // An absent command is waited for in full, then reported absent.
  delete ui.commands[TITLES.refresh];
  const started = Date.now();
  assert.equal(await runCommand(ui, "refresh"), false);
  assert.ok(Date.now() - started >= timeouts.paletteWait);
});

test("Select is reopened until discovery lists the project", async () => {
  const options = { projects: ["other"] };
  const { ui } = product(options);
  setTimeout(() => (options.projects = ["other", "d04-deno"]), 30);
  await selectProject(ui, "d04-deno");
  assert.equal(ui.selected, "d04-deno");
  await assert.rejects(
    selectProject(product({ projects: ["other"] }).ui, "d04-deno"),
    /d04-deno in the project list/,
  );
});

test("a lost row click is repeated until the selection holds", async () => {
  const { ui, capture, http } = product();
  await selectProject(ui, "d04-deno");
  await launchSelected(ui, fixture);
  capture.loseClicks = 2;
  const evidence = await inspectWorkflow(ui, http);
  assert.deepEqual(evidence.selected, ["Request", "Handler"]);
  assert.equal(capture.loseClicks, 0);
});

import { projectList } from "../../scripts/release/drive-editor.mjs";

test("the project list is read only from the Select quick pick", async () => {
  const { ui } = product();
  // An open palette lists commands, not projects: nothing is read from it.
  ui.palette = { query: ">Setu-TS: Select" };
  await assert.rejects(
    projectList(ui),
    /Timed out waiting for the project list/,
  );
  ui.palette = null;
  ui.showQuickPick(["a", "b"], () => {});
  assert.deepEqual(await projectList(ui), ["a", "b"]);
  // Another quick pick (another placeholder) is not the project list.
  ui.showQuickPick(["x"], () => {}, "Pick a color");
  await assert.rejects(projectList(ui, "the projects"), /the projects/);
});

test("a missing failure message names what the window showed", async () => {
  const options = { captureReady: true };
  const { ui } = product(options);
  const shots = [];
  ui.screenshot = async ({ path }) => shots.push(path);
  const occupy = async () => {
    options.launchedStatus = "Setu: Failed";
    ui.notifications = ["Another extension's message"];
    return async () => {};
  };
  await assert.rejects(
    occupiedLaunch(ui, fixture, occupy),
    /the failure message; notifications \["Another extension's message"\]/,
  );
  assert.deepEqual(shots, [".tmp/release/d04/occupied-launch.png"]);
});

test("a palette that closed while waiting is reopened before re-entry", async () => {
  const { ui } = product();
  const refresh = ui.commands[TITLES.refresh];
  delete ui.commands[TITLES.refresh];
  // The palette closes on its own, then the command registers.
  setTimeout(() => {
    ui.palette = null;
    ui.commands[TITLES.refresh] = refresh;
  }, 10);
  assert.equal(await runCommand(ui, "refresh"), true);
});

test("the documentation link needs the editor's dialog only for an untrusted host", async () => {
  const { ui, capture } = product();
  ui.panel = capture;
  // The editor trusts the host and opens the link without a dialog.
  capture.onButton.Security = () => (ui.opened = true);
  // Trusted host: no dialog appears, and none is required.
  assert.equal(
    await openDocumentation(ui, capture, "Security", { expectDialog: false }),
    null,
  );
  assert.equal(ui.opened, true);
  // Trusted host, but the editor asks anyway: the answer is still recorded.
  const asked = product();
  asked.ui.panel = asked.capture;
  assert.match(
    await openDocumentation(asked.ui, asked.capture, "Security", {
      expectDialog: false,
    }),
    /open the external website/,
  );
  assert.equal(asked.ui.opened, true);
});

import { declineTrustPrompt } from "../../scripts/release/drive-editor.mjs";

test("the editor's own trust prompt is declined and recorded, nothing else", async () => {
  const { ui } = product();
  assert.equal(await declineTrustPrompt(ui), false);
  let chose = null;
  ui.showDialog(
    "Do you trust the authors of the files in this folder?\nCreating a terminal process requires executing code",
    ["Manage", "Cancel", "Trust Folder & Continue"],
    (button) => (chose = button),
  );
  assert.equal(await declineTrustPrompt(ui), true);
  assert.equal(chose, "Cancel");
  // Any other dialog is left for the workflow that expects it.
  ui.showDialog("Launch d04-deno?", ["Launch", "Cancel"], () => {});
  assert.equal(await declineTrustPrompt(ui), false);
  assert.ok(ui.dialog);
  ui.dialog = null;
  // A refusal run reports the declines it saw, once.
  ui.restricted = true;
  ui.showDialog(
    "Do you trust the authors of the files in this folder?",
    ["Cancel"],
    () => {},
  );
  const refused = await driveRefusal(ui);
  assert.equal(refused.editorPromptsDeclined.length, 1);
  assert.equal((await driveRefusal(ui)).editorPromptsDeclined.length, 0);
});

test("a trust prompt that closes the open palette is declined and the search repeated", async () => {
  for (const entry of [">", `>${TITLES.refresh}`]) {
    const { ui } = product();
    const chosen = [];
    // Cursor asks for a terminal just as the driver starts to type.
    ui.beforeFill = (value) => {
      if (value !== entry || chosen.length || ui.dialog) return;
      ui.palette = null;
      ui.showDialog(
        "Do you trust the authors of the files in this folder?",
        ["Manage", "Cancel", "Trust Folder & Continue"],
        (button) => chosen.push(button),
      );
    };
    assert.equal(await runCommand(ui, "refresh"), true, entry);
    assert.deepEqual(chosen, ["Cancel"], entry);
  }
  // One that closes after each search never says that a command is missing.
  const closing = product().ui;
  closing.beforeFill = (value) => {
    if (value !== ">") setTimeout(() => (closing.palette = null));
  };
  delete closing.commands[TITLES.refresh];
  await assert.rejects(runCommand(closing, "refresh"), /kept closing/);
  // A palette that never takes text is reported, not read as a missing command.
  const { ui } = product();
  ui.beforeFill = () => (ui.palette = null);
  await assert.rejects(
    runCommand(ui, "refresh"),
    /Timed out waiting for the command palette.*fill/,
  );
});

import {
  TRUST_OFF_MESSAGE,
  trustOffWorkflow,
} from "../../scripts/release/drive-editor.mjs";

test("with Workspace Trust off, the view shows the refusal and Launch opens nothing", async () => {
  const refusalText =
    "Turn on Workspace Trust (security.workspace.trust.enabled) to use this extension.";
  const { ui } = product({
    commands: {
      [TITLES.refresh]: () => (ui.refreshed = true),
      [TITLES.projectsView]: () => (ui.viewText = refusalText),
      [TITLES.launch]: () => {},
    },
  });
  const result = await trustOffWorkflow(ui);
  assert.ok(ui.refreshed);
  assert.match(result.viewText, TRUST_OFF_MESSAGE);
  assert.deepEqual(result.launch, {
    offered: true,
    dialog: null,
    input: false,
  });
  // A Launch that still opens its modal is reported, not hidden.
  const opened = product({
    commands: {
      [TITLES.projectsView]: () => (opened.ui.viewText = refusalText),
    },
  });
  opened.ui.selected = "d04-deno";
  opened.ui.commands[TITLES.launch] = () =>
    opened.ui.showDialog("Launch d04-deno?", ["Launch", "Cancel"], () => {});
  assert.match(
    (await trustOffWorkflow(opened.ui)).launch.dialog,
    /Launch d04-deno/,
  );
  // A view without the refusal is not one.
  const silent = product({
    commands: {
      [TITLES.projectsView]: () => (silent.ui.viewText = "d04-deno"),
    },
  });
  await assert.rejects(
    trustOffWorkflow(silent.ui),
    /the Workspace Trust refusal in the projects view/,
  );
  const noView = product();
  delete noView.ui.commands[TITLES.projectsView];
  await assert.rejects(
    trustOffWorkflow(noView.ui),
    /cannot focus the Setu-TS Projects view/,
  );
});

import {
  RESTART_MESSAGE,
  trustTurnedOnWorkflow,
} from "../../scripts/release/drive-editor.mjs";

test("trust turned on without a restart: the prompt is declined and the product still refuses", async () => {
  const restartText = "Restart the editor to apply the Workspace Trust change.";
  const make = () => {
    const made = product({
      commands: {
        [TITLES.projectsView]: () => (made.ui.viewText = restartText),
        [TITLES.launch]: () => {},
      },
    });
    return made;
  };
  const { ui } = make();
  let chose = null;
  const result = await trustTurnedOnWorkflow(ui, async () =>
    ui.showDialog(
      "A setting has changed that requires a restart to take effect.",
      ["Restart", "Cancel"],
      (button) => (chose = button),
    ),
  );
  assert.equal(chose, "Cancel", "the restart is declined, never accepted");
  assert.match(result.restartPrompt, /requires a restart/);
  assert.match(result.viewText, RESTART_MESSAGE);
  assert.deepEqual(result.launch, {
    offered: true,
    dialog: null,
    input: false,
  });
  // An editor that asks nothing still has to refuse.
  const quiet = make();
  assert.equal(
    (await trustTurnedOnWorkflow(quiet.ui, async () => {})).restartPrompt,
    null,
  );
  // A prompt that only offers a restart cannot be declined: an error.
  const forced = make();
  await assert.rejects(
    trustTurnedOnWorkflow(forced.ui, async () =>
      forced.ui.showDialog("Restart now?", ["Restart"], () => {}),
    ),
    /offers no way to decline/,
  );
});

import { hostRestartedWorkflow } from "../../scripts/release/drive-editor.mjs";

test("after an extension-host restart the product still refuses until the editor restarts", async () => {
  const restartText = "Restart the editor to apply the Workspace Trust change.";
  let restarted = false;
  const made = product({
    commands: {
      [TITLES.restartHost]: () => (restarted = true),
      [TITLES.projectsView]: () => (made.ui.viewText = restartText),
      [TITLES.launch]: () => {},
    },
  });
  const result = await hostRestartedWorkflow(made.ui, async () => ({
    pid: 9,
  }));
  assert.ok(restarted);
  assert.deepEqual(result.extensionHost, { pid: 9 });
  assert.match(result.viewText, RESTART_MESSAGE);
  assert.equal(result.launch.dialog, null);
  const missing = product();
  await assert.rejects(
    hostRestartedWorkflow(missing.ui, async () => ({})),
    /no Developer: Restart Extension Host/,
  );
});

test("an empty project list leads to another Refresh, not a failure", async () => {
  // Discovery finds nothing on the first Refresh (slow, under a trace),
  // then the project on the next.
  const options = { projects: [] };
  let refreshes = 0;
  const { ui } = product({
    ...options,
    commands: {
      [TITLES.refresh]: () => {
        if (++refreshes === 2) options.projects = ["d04-deno"];
      },
      [TITLES.select]: () =>
        ui.showQuickPick(options.projects, (label) => (ui.selected = label)),
    },
  });
  await selectProject(ui, "d04-deno");
  assert.equal(ui.selected, "d04-deno");
  assert.ok(refreshes >= 2);
  // Never listed: the error says what Select showed.
  const never = product({
    commands: {
      [TITLES.select]: () => never.ui.showQuickPick([], () => {}),
    },
  });
  await assert.rejects(
    selectProject(never.ui, "d04-deno"),
    /d04-deno in the project list.*it listed \[\]/,
  );
  // The activation proof still needs a non-empty list.
  await assert.rejects(projectList(never.ui), /the project list/);
});

test("a project that leaves the list after discovery settles is reported", async () => {
  // Listed once, then gone (a late Refresh replaced the list).
  let selects = 0;
  const { ui } = product({
    commands: {
      [TITLES.select]: () =>
        ui.showQuickPick(++selects === 1 ? ["d04-deno"] : ["other"], () => {}),
    },
  });
  await assert.rejects(
    selectProject(ui, "d04-deno"),
    /d04-deno left the project list: \["other"\]/,
  );
});
