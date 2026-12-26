import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { Capture } from "../../src/model/capture";
import { presentation } from "../../src/model/presentation";
import type { DisplayModel } from "../../src/model/presentation";
import { duration } from "../../webview/text";
import { Application, NODES } from "../fixtures/application";
// The page must exist before the panel script runs.
import { page } from "./dom";
import type { Element } from "./dom";
import "../../webview/main";

assert.deepEqual(page.messages.shift(), {
  kind: "ready",
  version: 1,
  generation: "",
});

/** Stands in for the panel host: applies messages, answers with frames. */
class Host {
  capture = new Capture();
  page = {};
  selected: string | null = null;
  sample = false;
  frame = 0;
  send(change?: (model: DisplayModel) => DisplayModel): void {
    for (const message of page.messages.splice(0)) {
      if (message.kind === "select")
        this.selected = message.id as string | null;
      if (message.kind === "filter")
        this.page = {
          filter: message.text,
          eventPage: message.eventPage,
          nodePage: message.nodePage,
        };
    }
    const model = presentation(this.capture, this.page, this.selected);
    page.receive({
      kind: "frame",
      version: 1,
      generation: "panel",
      frame: ++this.frame,
      revision: 0,
      selected: this.selected,
      sample: this.sample,
      model: change ? change(model) : model,
    });
    const answer = page.messages.pop();
    assert.equal(answer?.kind, "acknowledge");
    assert.equal(answer?.frame, this.frame);
  }
  show(capture: Capture): void {
    this.capture = capture;
    this.send();
  }
}
let host = new Host();
const app = page.app;
const only = (query: string): Element => {
  const found = app.find(query);
  assert.equal(found.length, 1, `${query}: ${found.length}`);
  return found[0]!;
};
const tab = (name: string): Element => {
  const found = app.find(".tab").find((t) => t.dataset.tab === name);
  assert.ok(found);
  return found;
};
/** Opens a tab and lets the host answer whatever that asked. */
const open = (name: string): void => {
  tab(name).fire("click");
  host.send();
};
const rows = (): Element[] =>
  only(".view")
    .find("tr")
    .filter((r) => r.dataset.id);
const cells = (row: Element | undefined): string[] =>
  (row?.children ?? []).map((c) => c.textContent);
const steps = (within: Element): string[] =>
  within
    .find(".step")
    .map((row) =>
      [...row.find(".step-name"), ...row.find(".step-result")]
        .map((s) => s.textContent)
        .join(", "),
    );
const type = (text: string): void => {
  const input = only("input");
  input.value = text;
  input.fire("input");
};
const sample = () =>
  new Application()
    .request("op1", "r1", 200, 10)
    .request("op2", "r3", 422, 2)
    .request("op3", null, 404, 0.3)
    .request("op4", "r2", 500, 1240);

// Until the host says so, nothing claims to be sample data.
assert.equal(page.app.find(".sample")[0]?.hidden, true);
// A panel shown again starts over and takes the filter its host kept.
host.page = { filter: "kept" };
host.send();
assert.equal(only("input").value, "kept");

beforeEach(() => {
  host = new Host();
  page.messages.length = 0;
  for (const name of ["startup", "composition", "routes", "requests"]) {
    tab(name).fire("click");
    type("");
    host.send();
  }
});

test("without an application the panel says how to start one", () => {
  assert.equal(only("h1").textContent, "Setu-TS Inspection");
  assert.equal(only(".state-name").textContent, "Not connected");
  assert.equal(only(".counts").textContent, "");
  for (const name of ["requests", "composition", "routes", "startup"]) {
    open(name);
    assert.match(only(".empty").textContent, /Run Setu-TS: Launch/);
  }
});

test("requests show status, method, route, start and duration, newest first", () => {
  host.show(sample().capture);
  assert.equal(only(".state-name").textContent, "Running");
  assert.equal(only(".counts").textContent, "2 plugins, 3 routes");
  assert.equal(tab("requests").textContent, "Requests4");
  assert.deepEqual(rows().map(cells), [
    ["500", "POST", "/orders", "1.00 s", "1.24 s", ""],
    ["404", "–", "Did not reach a handler", "1.00 s", "0.30 ms", ""],
    ["422", "GET", "Route r3", "1.00 s", "2.0 ms", ""],
    ["200", "GET", "/orders", "1.00 s", "10.0 ms", ""],
  ]);
  assert.deepEqual(
    rows().map((r) => r.children[0]?.className.split(" ").at(-1)),
    ["bad", "warn", "warn", "good"],
  );
  assert.match(only(".hint").textContent, /^1 name is hidden .* approves it/);
  app.button("How to show names").fire("click");
  assert.equal(page.messages.at(-1)?.topic, "names");
});

test("a selected request shows where its time went and which step failed", () => {
  host.show(sample().capture);
  assert.equal(only(".pane").hidden, true);
  rows()[0]?.fire("click");
  host.send();
  assert.equal(rows()[0]?.attributes.get("aria-selected"), "true");
  assert.equal(rows()[1]?.attributes.get("aria-selected"), "false");
  const pane = only(".pane");
  assert.equal(pane.hidden, false);
  assert.equal(pane.find("h2")[0]?.textContent, "POST /orders");
  assert.deepEqual(steps(pane), [
    "Request",
    "logging",
    "auth",
    "Handler, failed",
  ]);
  const fills = pane.find("i");
  assert.deepEqual(
    fills.map((f) => f.className),
    ["request", "middleware", "middleware", "bad"],
  );
  assert.equal(Math.round(parseFloat(fills[3]?.style.left ?? "")), 30);
  assert.equal(Math.round(parseFloat(fills[3]?.style.width ?? "")), 40);
  // The pane belongs to its tab and is there again on return.
  open("composition");
  assert.equal(only(".pane").hidden, true);
  open("requests");
  assert.equal(only(".pane").hidden, false);
  app.button("×").fire("click");
  host.send();
  assert.equal(only(".pane").hidden, true);
});

test("steps are named by what they are and how they ended", () => {
  const { capture } = new Application()
    .event({
      parentOperationId: "op1",
      kind: "middleware",
      stage: "route",
      outcome: "short-circuit",
      atMs: 1,
      durationMs: 1,
    })
    .event({
      parentOperationId: "op1",
      kind: "middleware",
      stage: "global",
      nodeId: "m9",
      outcome: "downstream-skipped",
      atMs: 0.5,
      durationMs: 2,
    })
    .event({ parentOperationId: "op1", stage: "response-hook", atMs: 3 })
    .event({ operationId: "op1", atMs: null, durationMs: null })
    .event({ operationId: "op2", statusCode: 204 });
  host.show(capture);
  rows()[1]?.fire("click");
  host.send();
  assert.deepEqual(steps(only(".pane")), [
    "Request",
    "Middleware m9, had already responded",
    "Middleware, ended the request",
    "Response hooks",
  ]);
  assert.match(only(".pane").textContent, /No status in –/);
  rows()[0]?.fire("click");
  host.send();
  assert.match(only(".pane").textContent, /reported no steps/);
  host.send((model) => ({
    ...model,
    detail:
      model.detail?.kind === "request"
        ? { ...model.detail, clippedSteps: 7 }
        : null,
  }));
  assert.match(only(".pane").textContent, /7 more steps not shown/);
});

test("the pane does not deny steps that Clear dropped", () => {
  const application = new Application().event({
    parentOperationId: "op1",
    kind: "handler",
    stage: "handler",
    nodeId: "r1",
    atMs: 2,
    durationMs: 3,
  });
  application.capture.clear();
  application
    .event({ operationId: "op1", atMs: 1, durationMs: 9 })
    .event({ operationId: "op2", atMs: 20, durationMs: 1 });
  host.show(application.capture);
  rows()[1]?.fire("click");
  host.send();
  assert.match(
    only(".pane").textContent,
    /Unknown, cleared while running.*No steps are held.*ended before Clear/s,
  );
  assert.doesNotMatch(only(".pane").textContent, /reported no steps/);
  rows()[0]?.fire("click");
  host.send();
  assert.match(only(".pane").textContent, /reported no steps/);
  assert.doesNotMatch(only(".pane").textContent, /Clear/);
});

test("after Clear the pane does not blame a middleware that may have passed an error on", () => {
  const application = new Application().event({
    parentOperationId: "op1",
    kind: "handler",
    stage: "handler",
    nodeId: "r1",
    outcome: "error",
    atMs: 2,
    durationMs: 3,
  });
  application.capture.clear();
  application
    .event({
      parentOperationId: "op1",
      kind: "middleware",
      stage: "global",
      nodeId: "m1",
      outcome: "error",
      atMs: 1,
      durationMs: 8,
    })
    .event({ operationId: "op1", outcome: "error", atMs: 1, durationMs: 9 });
  host.show(application.capture);
  rows()[0]?.fire("click");
  host.send();
  assert.deepEqual(steps(only(".pane")), [
    "Request",
    "logging, possible cause",
  ]);
  assert.deepEqual(
    only(".pane")
      .find("i")
      .map((fill) => fill.className),
    ["request", "warn"],
  );
  assert.match(only(".pane").textContent, /ended before Clear/);
});

test("the pane says when lost records leave a request's steps in doubt", () => {
  const middleware = (operationId: string, atMs: number) => ({
    parentOperationId: operationId,
    kind: "middleware" as const,
    stage: "global" as const,
    nodeId: "m1",
    outcome: "error" as const,
    atMs,
    durationMs: 5,
  });
  const root = { outcome: "error" as const, durationMs: 9 };
  const application = new Application()
    .event(middleware("op1", 2), 1)
    .event({ ...root, operationId: "op1", atMs: 1 })
    .event(middleware("op2", 21))
    .event({ ...root, operationId: "op2", atMs: 20 });
  host.show(application.capture);
  rows()[1]?.fire("click");
  host.send();
  assert.deepEqual(steps(only(".pane")), [
    "Request",
    "logging, possible cause",
  ]);
  assert.match(only(".pane").textContent, /Records were lost while/);
  // The result has the bar's tone and its step's indent.
  const result = only(".pane").find(".step-result")[0];
  assert.equal(result?.className, "step-result warn");
  assert.equal(result?.style.paddingLeft, "10px");
  rows()[0]?.fire("click");
  host.send();
  assert.deepEqual(steps(only(".pane")), ["Request", "logging, failed"]);
  assert.doesNotMatch(only(".pane").textContent, /Records were lost/);
});

test("the pane says that steps may be missing although the handler is held", () => {
  const application = new Application().event({
    parentOperationId: "op1",
    stage: "request-hook",
    atMs: 1,
    durationMs: 1,
  });
  application.capture.clear();
  application
    .event({
      parentOperationId: "op1",
      kind: "handler",
      stage: "handler",
      nodeId: "r1",
      atMs: 3,
      durationMs: 3,
    })
    .event({ operationId: "op1", atMs: 1, durationMs: 9 });
  host.show(application.capture);
  rows()[0]?.fire("click");
  host.send();
  assert.match(only(".pane").textContent, /GET \/orders.*ended before Clear/s);
  assert.doesNotMatch(only(".pane").textContent, /Records were lost/);
  // The same holds for a loss.
  application.event(
    {
      parentOperationId: "op2",
      kind: "handler",
      stage: "handler",
      nodeId: "r1",
      atMs: 21,
      durationMs: 3,
    },
    1,
  );
  application.event({ operationId: "op2", atMs: 20, durationMs: 9 });
  host.show(application.capture);
  rows()[0]?.fire("click");
  host.send();
  assert.match(only(".pane").textContent, /GET \/orders.*Records were lost/s);
  assert.doesNotMatch(only(".pane").textContent, /Clear/);
});

test("rows keep their elements, so focus and position survive new frames", () => {
  const application = sample();
  host.show(application.capture);
  const [first, second] = rows();
  assert.equal(first?.fire("keydown", { key: "ArrowDown" }), true);
  assert.equal(page.focused, second);
  second?.fire("keydown", { key: "ArrowUp" });
  assert.equal(page.focused, first);
  assert.equal(first?.fire("keydown", { key: "a" }), false);
  first?.fire("keydown", { key: "Enter" });
  assert.equal(page.messages.at(-1)?.kind, "select");
  application.request("op5", "r1", 200, 3);
  host.send();
  assert.equal(rows().length, 5);
  assert.equal(rows()[1], first);
  assert.equal(rows()[2], second);
  // Cleared records leave.
  application.capture.clear();
  host.send();
  assert.match(only(".empty").textContent, /^No requests yet/);
});

test("composition joins plugins to capabilities and follows the selection", () => {
  host.show(sample().capture);
  open("composition");
  const [plugins, capabilities, middleware] = only(".view").find(".column");
  const names = (column: Element | undefined) =>
    column?.find(".name").map((n) => n.textContent);
  assert.deepEqual(names(plugins), ["config", "orders"]);
  // Next to its provider, before the one nobody provides.
  assert.deepEqual(names(capabilities), ["config-store", "metrics"]);
  assert.deepEqual(names(middleware), ["logging", "auth"]);
  assert.deepEqual(
    middleware?.find(".sub").map((s) => s.textContent),
    ["Runs 1st, Priority 10", "Runs 2nd"],
  );
  assert.equal(capabilities?.find(".sub")[1]?.textContent, "Not registered");
  // "owns" and "provides" between the same two share one line.
  const lines = () =>
    only(".wires").children.map((l) => l.className.split(" ").slice(1));
  assert.deepEqual(lines().sort(), [["optional"], ["provides"], ["requires"]]);
  plugins?.find("button")[0]?.fire("click");
  host.send();
  assert.deepEqual(lines().at(-1), ["provides", "lit"]);
  assert.equal(only(".view").find(".dim").length, 6);
  const pane = only(".pane");
  assert.deepEqual(
    pane.find("h3").map((h) => h.textContent),
    ["Provides"],
  );
  pane.button("config-store").fire("click");
  host.send();
  assert.deepEqual(
    only(".pane")
      .find("h3")
      .map((h) => h.textContent),
    ["Provided by", "Required by"],
  );
  // A related route opens where routes are listed.
  only(".view").button("orders2.0.0").fire("click");
  host.send();
  only(".pane").button("/orders").fire("click");
  host.send();
  assert.equal(tab("routes").attributes.get("aria-selected"), "true");
  assert.equal(only(".pane").find("h2")[0]?.textContent, "GET /orders");
});

test("composition orders and names the unusual cases", () => {
  const middleware = [11, undefined, 3, 23].map((position, i) => ({
    id: `m${i}`,
    kind: "middleware" as const,
    ...(position === undefined ? {} : { position }),
  }));
  host.show(
    new Application(
      [
        { id: "p1", kind: "plugin" },
        { id: "p2", kind: "plugin" },
        { id: "c1", kind: "capability" },
        { id: "c2", kind: "capability" },
        ...middleware,
      ],
      [
        // The stronger relation wins, whichever comes first.
        { from: "p1", to: "c1", kind: "optional" },
        { from: "p1", to: "c1", kind: "consumes" },
        { from: "p2", to: "c2", kind: "owns" },
        { from: "p1", to: "c2", kind: "provides" },
      ],
    ).capture,
  );
  open("composition");
  assert.match(only(".hint").textContent, /^8 names are hidden/);
  const columns = only(".view").find(".column");
  assert.deepEqual(
    columns.map((c) => c.find(".name").map((n) => n.textContent)),
    [
      ["Plugin p1", "Plugin p2"],
      ["Capability c2", "Capability c1"],
      ["Middleware m2", "Middleware m0", "Middleware m3", "Middleware m1"],
    ],
  );
  assert.deepEqual(
    columns[2]?.find(".sub").map((s) => s.textContent),
    ["Runs 3rd", "Runs 11th", "Runs 23rd", ""],
  );
  assert.deepEqual(
    only(".wires")
      .children.map((l) => l.className)
      .sort(),
    ["edge provides", "edge provides", "edge requires"],
  );
});

test("a component without relationships, and more of them than fit", () => {
  host.show(new Application(NODES.slice(0, 1), []).capture);
  host.selected = "p1";
  open("composition");
  assert.match(only(".pane").textContent, /No declared relationships/);
  host.send((model) => ({
    ...model,
    detail:
      model.detail?.kind === "node"
        ? { ...model.detail, clippedRelations: 4 }
        : null,
  }));
  assert.match(only(".pane").textContent, /4 more relationships not shown/);
});

test("routes show their traffic, startup its steps", () => {
  const application = sample();
  for (const [stage, atMs, nodeId] of [
    ["resolve", null, null],
    ["register", 1, "p1"],
    ["register", 2, "p9"],
    ["init", 3, null],
  ] as const)
    application.event({
      kind: "lifecycle",
      stage,
      atMs,
      nodeId,
      durationMs: atMs === null ? null : 1,
      outcome: stage === "init" ? "error" : "ok",
    });
  host.show(application.capture);
  open("routes");
  assert.deepEqual(rows().map(cells), [
    ["GET", "/orders", "1", "0", "10.0 ms"],
    ["POST", "/orders", "1", "1", "1.24 s"],
    ["GET", "Route r3", "1", "0", "2.0 ms"],
  ]);
  open("startup");
  assert.deepEqual(steps(only(".view")), [
    "Resolve plugins",
    "Register config",
    "Register plugin p9",
    "Initialize, failed",
  ]);
  assert.match(only(".view").textContent, /measured steps took 3\.0 ms/);
  assert.match(only(".view").textContent, /A dash means/);
  type("register plugin");
  host.send();
  assert.deepEqual(steps(only(".view")), ["Register plugin p9"]);
  // The time of the steps left over is not the startup's.
  assert.doesNotMatch(only(".view").textContent, /measured steps took/);
  type("nowhere");
  host.send();
  assert.match(only(".empty").textContent, /Nothing matches “nowhere”/);
  type("");
  host.send();
  application.capture.clear();
  host.send();
  assert.match(only(".empty").textContent, /No startup steps/);
});

test("each tab keeps its own filter", () => {
  host.show(sample().capture);
  type("404");
  assert.deepEqual(page.messages.at(-1), {
    kind: "filter",
    version: 1,
    generation: "panel",
    text: "404",
    eventPage: 0,
    nodePage: 0,
  });
  host.send();
  assert.equal(rows().length, 1);
  assert.equal(app.dataset.filter, "404");
  open("routes");
  assert.equal(only("input").value, "");
  assert.equal(rows().length, 3);
  type("nowhere");
  host.send();
  assert.match(only(".empty").textContent, /Nothing matches “nowhere”/);
  open("requests");
  assert.equal(only("input").value, "404");
  assert.equal(rows().length, 1);
  // A frame sent before the host saw the new text does not undo the typing.
  type("5");
  page.messages.length = 0;
  host.send();
  assert.equal(only("input").value, "5");
});

test("a late answer to another tab's filter leaves this tab's alone", () => {
  host.show(sample().capture);
  type("404");
  host.send();
  tab("composition").fire("click");
  const forComposition = page.messages.splice(0);
  tab("requests").fire("click");
  const forRequests = page.messages.splice(0);
  assert.equal(forRequests.at(-1)?.text, "404");
  page.messages.push(...forComposition);
  host.send();
  assert.equal(app.dataset.filter, "");
  assert.equal(only("input").value, "404");
  page.messages.push(...forRequests);
  host.send();
  host.send();
  assert.equal(only("input").value, "404");
  assert.equal(rows().length, 1);
});

test("a filter the host never got is asked for again", () => {
  host.show(sample().capture);
  type("404");
  host.send();
  // The message budget refused the last change of a held Backspace.
  type("");
  page.messages.length = 0;
  host.send();
  assert.equal(rows().length, 1);
  const asked = {
    kind: "filter",
    version: 1,
    generation: "panel",
    text: "",
    eventPage: 0,
    nodePage: 0,
  };
  assert.deepEqual(page.messages, [asked]);
  // Refused again, asked again; once answered, no more is asked.
  page.messages.length = 0;
  host.send();
  assert.deepEqual(page.messages, [asked]);
  host.send();
  assert.equal(rows().length, 4);
  assert.deepEqual(page.messages, []);
  // The host refuses longer text, so the box does not take it.
  assert.equal((only("input") as unknown as HTMLInputElement).maxLength, 256);
});

test("Stop clears every tab's filter, as the host does", () => {
  host.show(sample().capture);
  type("404");
  open("routes");
  type("GET");
  host.send();
  app.button("Stop application").fire("click");
  host.page = {};
  host.send();
  assert.equal(only("input").value, "");
  assert.equal(rows().length, 3);
  // Nor does the panel ask for the old one again.
  assert.deepEqual(page.messages, []);
  open("requests");
  assert.equal(only("input").value, "");
  assert.equal(rows().length, 4);
});

test("the page says which record its details describe", () => {
  host.show(sample().capture);
  const [row] = rows();
  row?.fire("click");
  assert.equal(app.dataset.shown, "");
  host.send();
  assert.equal(app.dataset.shown, row?.dataset.id);
  open("routes");
  assert.equal(app.dataset.shown, "");
});

test("long lists are paged and each tab starts at its first page", () => {
  const application = new Application(
    Array.from({ length: 101 }, (_, i) => ({
      id: `r${i}`,
      kind: "route" as const,
      label: `/r${i}`,
    })).concat(
      Array.from({ length: 101 }, (_, i) => ({
        id: `p${i}`,
        kind: "plugin",
        label: `p${i}`,
      })) as never[],
    ),
    [],
  );
  for (let i = 0; i < 101; i++) application.event({ operationId: `op${i}` });
  host.show(application.capture);
  assert.equal(app.button("Previous").disabled, true);
  app.button("Next").fire("click");
  host.send();
  assert.match(only(".pager").textContent, /Page 2 of 2/);
  assert.equal(rows().length, 1);
  assert.equal(app.button("Next").disabled, true);
  app.button("Previous").fire("click");
  host.send();
  open("routes");
  app.button("Next").fire("click");
  host.send();
  assert.deepEqual(
    rows().map((r) => r.children[1]?.textContent),
    ["/r100"],
  );
  open("composition");
  assert.match(only(".pager").textContent, /Page 1 of 2/);
  app.button("Next").fire("click");
  host.send();
  assert.equal(only(".view").find(".node").length, 1);
  // A page asked for with a filter the host never got is asked for with it.
  open("requests");
  type("reach");
  app.button("Next").fire("click");
  page.messages.length = 0;
  host.send();
  assert.deepEqual(
    page.messages.map((m) => [m.kind, m.text, m.eventPage]),
    [["filter", "reach", 1]],
  );
});

test("tabs move with the arrow keys", () => {
  tab("requests").fire("keydown", { key: "ArrowLeft" });
  assert.equal(page.focused, tab("startup"));
  assert.equal(tab("startup").tabIndex, 0);
  assert.equal(tab("requests").tabIndex, -1);
  tab("startup").fire("keydown", { key: "ArrowRight" });
  assert.equal(page.focused, tab("requests"));
  tab("requests").fire("keydown", { key: "x" });
  assert.equal(tab("requests").attributes.get("aria-selected"), "true");
});

test("losses, failures and sample data are stated plainly", () => {
  const { capture } = new Application([], [], {
    state: "failed",
    failureCode: "startup-failed",
    truncated: true,
  });
  host.sample = true;
  host.show(capture);
  assert.equal(only(".sample").hidden, false);
  assert.equal(only(".state-name").textContent, "Failed: startup failed");
  assert.equal(only("summary").textContent, "Composition incomplete");
  open("composition");
  assert.match(only(".empty").textContent, /No components/);
  open("routes");
  assert.match(only(".empty").textContent, /registered no routes/);
  host.sample = false;
  host.show(new Application().event({}, 1).capture);
  assert.equal(only(".sample").hidden, true);
  assert.equal(only("summary").textContent, "1 record lost");
  host.show(new Application().event({}, 5).capture);
  assert.equal(only("summary").textContent, "5 records lost");
  const values = Object.fromEntries(
    app
      .find("dd")
      .filter((d) => d.dataset.quality)
      .map((d) => [d.dataset.quality, d.textContent]),
  );
  assert.equal(values.frameworkLost, "5");
  assert.equal(values.snapshotTruncated, "no");
});

test("actions go to the host, and other messages are ignored", () => {
  for (const [text, kind] of [
    ["Clear capture", "clear"],
    ["Stop application", "stop"],
    ["Security", "documentation"],
    ["Architecture", "documentation"],
    ["Diagnostics contract", "documentation"],
  ] as const) {
    app.button(text).fire("click");
    assert.equal(page.messages.at(-1)?.kind, kind);
  }
  const before = page.messages.length;
  for (const value of [null, "frame", { kind: "other" }]) page.receive(value);
  assert.equal(page.messages.length, before);
});

test("durations are readable at every size", () => {
  assert.deepEqual(
    [null, 0.18442300000003797, 5.25, 512.4, 1240, 125_000].map(duration),
    ["–", "0.18 ms", "5.3 ms", "512 ms", "1.24 s", "2 min 5 s"],
  );
});
