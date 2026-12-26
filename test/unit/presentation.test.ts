import { test } from "node:test";
import assert from "node:assert/strict";
import type { DiagnosticsEvent } from "@setu-ts/common";
import { Capture } from "../../src/model/capture";
import { requestRoute } from "../../src/model/names";
import { presentation } from "../../src/model/presentation";
import type { DisplayDetail } from "../../src/model/presentation";
import { Application, NODES } from "../fixtures/application";

const steps = (detail: DisplayDetail | null) => {
  assert.equal(detail?.kind, "request");
  return detail.steps;
};

test("an empty capture has no state, records or selection", () => {
  const model = presentation(new Capture(), {}, "e1");
  assert.equal(model.state, null);
  assert.equal(model.detail, null);
  assert.deepEqual(model.requests, []);
  assert.deepEqual(model.page, {
    filter: "",
    component: 0,
    components: 1,
    route: 0,
    routes: 1,
    request: 0,
    requests: 1,
  });
});

test("requests are listed newest first with the route their handler names", () => {
  const { capture } = new Application()
    .request("op1", "r1", 200, 10)
    .request("op2", "r3", 201, 5)
    .request("op3", null, 404, 1)
    .request("op4", "r2", 500, 20)
    // A handler without a route: a protocol dispatch.
    .event({
      parentOperationId: "op5",
      kind: "handler",
      stage: "websocket-upgrade",
    })
    .event({ operationId: "op5" });
  const model = presentation(capture);
  assert.ok(Object.isFrozen(model) && Object.isFrozen(model.requests));
  assert.deepEqual(
    model.requests.map((r) => [
      r.operationId,
      r.method,
      r.route,
      r.reached,
      r.status,
      r.failed,
    ]),
    [
      ["op5", null, null, "handler", null, false],
      ["op4", "POST", "/orders", "handler", 500, true],
      ["op3", null, null, "none", 404, false],
      ["op2", "GET", null, "handler", 201, false],
      ["op1", "GET", "/orders", "handler", 200, false],
    ],
  );
  assert.equal(model.requests[3]?.routeId, "r3");
  assert.equal(model.totals.requests, 5);
  assert.equal(model.totals.plugins, 2);
  assert.equal(model.totals.routes, 3);
  assert.equal(model.totals.unnamedRoutes, 1);
  assert.equal(model.totals.unnamedComponents, 0);
});

test("a request running at Clear does not claim to have missed its handler", () => {
  const reached = (app: Application) =>
    presentation(app.capture).requests.map((r) => [
      r.operationId,
      requestRoute(r),
    ]);
  const handler = (operationId: string) => ({
    parentOperationId: operationId,
    kind: "handler" as const,
    stage: "handler" as const,
    nodeId: "r1",
    atMs: 1010,
    durationMs: 10,
  });
  const cleared = "Unknown, cleared while running";
  // The handler ended at 1020 and was cleared; its request ends later.
  const app = new Application().event(handler("op1"));
  app.capture.clear();
  app.event({ operationId: "op1", atMs: 1000, durationMs: 50 });
  // A second Clear with nothing new keeps the first one's time.
  assert.deepEqual(reached(app), [["op1", cleared]]);
  const twice = new Application().event(handler("op1"));
  twice.capture.clear();
  twice.capture.clear();
  twice.event({ operationId: "op1", atMs: 1000, durationMs: 50 });
  assert.deepEqual(reached(twice), [["op1", cleared]]);
  // Requests that began after the last cleared record lost nothing.
  app.request("op2", null, 404, 1, 1021).request("op3", "r1", 200, 1, 1022);
  assert.deepEqual(reached(app), [
    ["op3", "/orders"],
    ["op2", "Did not reach a handler"],
    ["op1", cleared],
  ]);
  // Clear resets the loss counters, and a loss before it still counts.
  const lossy = new Application().event({ atMs: 1025, durationMs: 1 }, 3);
  lossy.capture.clear();
  lossy.event({ operationId: "op1", atMs: 1000, durationMs: 50 });
  assert.equal(presentation(lossy.capture).quality.frameworkLost, 0);
  assert.deepEqual(reached(lossy), [["op1", cleared]]);
  // A request that began as the last cleared record ended may overlap it.
  const edge = new Application().event(handler("op1"));
  edge.capture.clear();
  edge.event({ operationId: "op2", atMs: 1020, durationMs: 1 });
  assert.deepEqual(reached(edge), [["op2", cleared]]);
  // So may one without a time.
  edge.event({ operationId: "op3", atMs: null, durationMs: null });
  assert.deepEqual(reached(edge)[0], ["op3", cleared]);
  // Records lost after Clear may be the missing step as well.
  edge.event({ operationId: "op4", atMs: 1000, durationMs: 50 }, 1);
  assert.equal(presentation(edge.capture).requests[0]?.reached, "unknown");
  // A request that began after the loss lost nothing.
  edge.event({ operationId: "op5", atMs: 1051, durationMs: 5 });
  assert.equal(presentation(edge.capture).requests[0]?.reached, "none");
  // The handler step itself is proof, whatever was cleared before it.
  const proof = new Application().event({ atMs: 1005, durationMs: 1 });
  proof.capture.clear();
  proof
    .event(handler("op1"))
    .event({ operationId: "op1", atMs: 1000, durationMs: 50 });
  assert.deepEqual(reached(proof), [["op1", "/orders"]]);
});

test("a request whose steps were lost does not claim to have missed its handler", () => {
  const { capture } = new Application().event({ operationId: "op1" }, 3);
  const model = presentation(capture);
  assert.equal(model.requests[0]?.reached, "unknown");
  assert.equal(model.quality.frameworkLost, 3);
  // One that ended before the loss, or began after it, lost nothing.
  const app = new Application()
    .event({ operationId: "op1", atMs: 10, durationMs: 5 })
    .event({ operationId: "op2", atMs: 12, durationMs: 9 }, 2)
    .event({ operationId: "op3", atMs: 21, durationMs: 9 })
    .event({ operationId: "op4", atMs: 22, durationMs: 9 });
  const reached = () =>
    presentation(app.capture).requests.map((r) => [r.operationId, r.reached]);
  assert.deepEqual(reached(), [
    ["op4", "none"],
    ["op3", "unknown"],
    ["op2", "unknown"],
    ["op1", "none"],
  ]);
  // Lost ahead of the first record held, before and after Clear. A record
  // without a time does not say when the loss ended; the next one does.
  const { capture: first } = new Application()
    .event({ kind: "lifecycle", stage: "init", atMs: null }, 1)
    .event({ operationId: "op1", atMs: 5, durationMs: 1 })
    .event({ operationId: "op2", atMs: 7, durationMs: 1 });
  assert.deepEqual(
    presentation(first).requests.map((r) => r.reached),
    ["none", "unknown"],
  );
  app.capture.clear();
  app.event({ operationId: "op5", atMs: 40, durationMs: 5 });
  assert.deepEqual(reached(), [["op5", "none"]]);
  app.capture.clear();
  app.event({ operationId: "op6", atMs: 50, durationMs: 5 }, 1);
  assert.deepEqual(reached(), [["op6", "unknown"]]);
  // Evicted records are known: only requests that began by the last one's end
  // may lack steps.
  const full = new Application().event({ atMs: 1, durationMs: 9 });
  for (let i = 0; i < 4095; i++) full.event({ atMs: 10, durationMs: 1 });
  full.event({ operationId: "last", atMs: 11, durationMs: 1 });
  const { requests, quality } = presentation(full.capture);
  assert.equal(quality.hostEvicted, 1);
  assert.equal(requests[0]?.reached, "none");
  assert.equal(requests[1]?.reached, "unknown");
  // What the application dropped itself could belong to any request.
  const dropped = new Application(undefined, undefined, { droppedEvents: 1 });
  dropped.event({ operationId: "op1", atMs: 5000 });
  assert.equal(presentation(dropped.capture).requests[0]?.reached, "unknown");
  // Steps still waiting for their request are counted, not shown.
  const { capture: open } = new Application()
    .event({ parentOperationId: "op9", kind: "handler", stage: "handler" })
    .event({ parentOperationId: "op9", kind: "middleware", stage: "global" });
  assert.equal(presentation(open).quality.unfinished, 1);
  assert.deepEqual(presentation(open).requests, []);
});

test("a selected request nests its steps by time and marks the one that failed", () => {
  const app = new Application().request("op1", "r2", 500, 100);
  const model = presentation(app.capture, {}, "e4");
  assert.deepEqual(
    steps(model.detail).map((s) => [
      s.stage,
      s.label,
      s.depth,
      s.result,
      s.offsetMs,
      Math.round(s.durationMs ?? -1),
    ]),
    [
      ["global", "logging", 0, "error", 10, 80],
      ["global", "auth", 1, "error", 20, 60],
      ["handler", null, 2, "raised", 30, 40],
    ],
  );
  // The selection survives a filter that hides its row.
  const hidden = presentation(app.capture, { filter: "nothing" }, "e4");
  assert.equal(hidden.requests.length, 0);
  assert.equal(hidden.detail?.kind, "request");
});

test("a failed middleware is blamed only when no failed step inside it can be missing", () => {
  const results = (app: Application) => {
    const model = presentation(
      app.capture,
      {},
      `e${app.capture.events.at(-1)!.sequence}`,
    );
    assert.equal(model.detail?.kind, "request");
    return {
      results: model.detail.steps.map((s) => [s.nodeId, s.result]),
      cleared: model.detail.cleared,
      lost: model.detail.lost,
    };
  };
  const step = (
    nodeId: string,
    atMs: number,
    end: number,
    failed = true,
  ): Partial<DiagnosticsEvent> => ({
    parentOperationId: "op1",
    kind: nodeId.startsWith("r") ? "handler" : "middleware",
    stage: nodeId.startsWith("r") ? "handler" : "global",
    nodeId,
    outcome: failed ? "error" : "ok",
    atMs,
    durationMs: end - atMs,
  });
  const root = { operationId: "op1", outcome: "error" as const, atMs: 1000 };
  const ends = { ...root, durationMs: 100 };
  // The handler threw and was cleared; both middleware passed its error on.
  const thrown = new Application().event(step("r1", 1020, 1030));
  thrown.capture.clear();
  thrown
    .event(step("m2", 1010, 1080))
    .event(step("m1", 1005, 1090))
    .event(ends);
  assert.deepEqual(results(thrown), {
    results: [
      ["m1", "error"],
      ["m2", "unsure"],
    ],
    cleared: true,
    lost: false,
  });
  // Lost records leave the same doubt.
  const lossy = new Application().event(step("m1", 1005, 1090), 1).event(ends);
  assert.deepEqual(results(lossy), {
    results: [["m1", "unsure"]],
    cleared: false,
    lost: true,
  });
  // Not about a request that began after them, nor about a middleware that did.
  lossy.event(step("m1", 1105, 1190)).event({ ...ends, atMs: 1100 });
  const op1 = { ...step("m1", 2005, 2090), parentOperationId: "op2" };
  lossy.event(op1).event({ ...ends, operationId: "op2", atMs: 2000 });
  assert.deepEqual(results(lossy), {
    results: [["m1", "raised"]],
    cleared: false,
    lost: false,
  });
  const during = new Application()
    .event({ atMs: 1002, durationMs: 1 }, 1)
    .event(step("m1", 1005, 1090))
    .event(ends);
  assert.deepEqual(results(during), {
    results: [["m1", "raised"]],
    cleared: false,
    lost: true,
  });
  // With every record held, the middleware raised it.
  const whole = new Application().event(step("m1", 1005, 1090)).event(ends);
  assert.deepEqual(results(whole), {
    results: [["m1", "raised"]],
    cleared: false,
    lost: false,
  });
  // So did one that began after the last cleared record ended.
  const later = new Application().event({ atMs: 1001, durationMs: 1 });
  later.capture.clear();
  later.event(step("m1", 1005, 1090)).event(ends);
  assert.deepEqual(results(later), {
    results: [["m1", "raised"]],
    cleared: true,
    lost: false,
  });
  // A held handler proves nothing: a step that gave up waiting for it may have
  // failed first, and been cleared.
  const held = new Application().event({ atMs: 1006, durationMs: 1 });
  held.capture.clear();
  held
    .event(step("r1", 1020, 1030, false))
    .event(step("m1", 1005, 1090))
    .event(ends);
  assert.deepEqual(results(held).results, [
    ["m1", "unsure"],
    ["r1", "ok"],
  ]);
  // Nor does it when the record was lost.
  const heldLossy = new Application()
    .event(step("r1", 1020, 1030, false), 1)
    .event(step("m1", 1005, 1090))
    .event(ends);
  assert.deepEqual(results(heldLossy), {
    results: [
      ["m1", "unsure"],
      ["r1", "ok"],
    ],
    cleared: false,
    lost: true,
  });
  // A handler has no steps inside it, so it answers for itself.
  const handler = new Application()
    .event(step("r1", 1020, 1030), 1)
    .event(ends);
  assert.deepEqual(results(handler).results, [["r1", "raised"]]);
});

test("a step that handled an error ends its way out, so a later failure is its own", () => {
  const { capture } = new Application()
    .event({
      parentOperationId: "op1",
      kind: "handler",
      stage: "handler",
      nodeId: "r1",
      outcome: "error",
      atMs: 1003,
      durationMs: 1,
    })
    .event({
      parentOperationId: "op1",
      kind: "middleware",
      stage: "global",
      nodeId: "m2",
      atMs: 1002,
      durationMs: 5,
    })
    .event({
      parentOperationId: "op1",
      kind: "middleware",
      stage: "global",
      nodeId: "m1",
      outcome: "error",
      atMs: 1001,
      durationMs: 9,
    })
    .event({
      operationId: "op1",
      outcome: "error",
      atMs: 1000,
      durationMs: 20,
    });
  assert.deepEqual(
    steps(presentation(capture, {}, "e4").detail).map((s) => [
      s.nodeId,
      s.result,
    ]),
    [
      ["m1", "raised"],
      ["m2", "ok"],
      ["r1", "raised"],
    ],
  );
});

test("steps that follow each other are siblings, even when they start together", () => {
  const at = (parentOperationId: string) => ({ parentOperationId });
  const { capture } = new Application()
    .event({ ...at("op1"), stage: "request-hook", atMs: 5, durationMs: 0 })
    .event({
      ...at("op1"),
      kind: "middleware",
      stage: "route",
      nodeId: "m2",
      outcome: "short-circuit",
      atMs: 5,
      durationMs: 2,
    })
    .event({
      ...at("op1"),
      kind: "middleware",
      stage: "global",
      outcome: "downstream-skipped",
      atMs: 5,
      durationMs: 3,
    })
    .event({ ...at("op1"), stage: "response-hook", atMs: null })
    .event({ operationId: "op1", atMs: 4, durationMs: 6 });
  assert.deepEqual(
    steps(presentation(capture, {}, "e5").detail).map((s) => [
      s.stage,
      s.depth,
      s.result,
      s.offsetMs,
    ]),
    [
      ["response-hook", 0, "ok", null],
      ["request-hook", 0, "ok", 1],
      ["global", 0, "skipped", 1],
      ["route", 1, "stopped", 1],
    ],
  );
});

test("a request shows at most 100 steps and says how many it left out", () => {
  const app = new Application();
  for (let i = 0; i < 130; i++)
    app.event({ parentOperationId: "op1", kind: "middleware", atMs: i });
  app.event({ operationId: "op1" });
  const { detail } = presentation(app.capture, {}, "e131");
  assert.equal(steps(detail).length, 100);
  assert.equal(detail?.kind === "request" && detail.clippedSteps, 30);
});

test("routes count the captured requests, failures and slowest time", () => {
  const { capture } = new Application()
    .request("op1", "r1", 200, 10)
    .request("op2", "r1", 503, 40)
    .event({
      parentOperationId: "op3",
      kind: "handler",
      stage: "handler",
      nodeId: "r1",
    })
    .event({ operationId: "op3", durationMs: null });
  const model = presentation(capture, {}, "r1");
  assert.deepEqual(
    model.routes.map((r) => [r.id, r.requests, r.failed, r.slowestMs]),
    [
      ["r1", 3, 1, 40],
      ["r2", 0, 0, null],
      ["r3", 0, 0, null],
    ],
  );
  assert.deepEqual(model.detail, { kind: "route", route: model.routes[0] });
});

test("startup lists the lifecycle steps in order, untimed ones included", () => {
  const { capture } = new Application()
    .event({ kind: "lifecycle", stage: "resolve", atMs: null })
    .event({ kind: "lifecycle", stage: "register", nodeId: "p1", atMs: 1 })
    .event({ kind: "lifecycle", stage: "init", outcome: "error", atMs: 2 });
  assert.deepEqual(
    presentation(capture).startup.map((p) => [
      p.stage,
      p.label,
      p.outcome,
      p.atMs,
    ]),
    [
      ["resolve", null, "ok", null],
      ["register", "config", "ok", 1],
      ["init", null, "error", 2],
    ],
  );
});

test("a selected component lists its relationships in both directions", () => {
  const { capture } = new Application();
  const relations = (id: string) => {
    const { detail } = presentation(capture, {}, id);
    assert.equal(detail?.kind, "node");
    return detail.relations.map((r) => [r.direction, r.kind, r.label]);
  };
  assert.deepEqual(relations("c2"), [
    ["in", "provides", "config"],
    ["in", "owns", "config"],
    ["in", "requires", "orders"],
  ]);
  assert.deepEqual(relations("p2"), [
    ["out", "requires", "config-store"],
    ["out", "optional", "metrics"],
    ["out", "owns", "/orders"],
  ]);
  assert.equal(presentation(capture, {}, "gone").detail, null);
  const dangling = new Application(NODES.slice(0, 1), [
    { from: "p1", to: "c404", kind: "requires" },
  ]);
  const { detail } = presentation(dangling.capture, {}, "p1");
  assert.equal(
    detail?.kind === "node" && detail.relations[0]?.nodeKind,
    "unknown",
  );
});

test("the filter finds what the panel shows, literally and ignoring case", () => {
  const { capture } = new Application()
    .request("op1", "r1", 200, 10)
    .request("op2", "r3", 200, 5)
    .request("op3", null, 404, 1)
    .request("op4", "r2", 500, 20);
  const found = (filter: string) =>
    presentation(capture, { filter }).requests.map((r) => r.operationId);
  assert.deepEqual(found("404"), ["op3"]);
  assert.deepEqual(found("post /ORDERS"), ["op4"]);
  assert.deepEqual(found("Route r3"), ["op2"]);
  assert.deepEqual(found("did not reach"), ["op3"]);
  assert.deepEqual(found("failed"), ["op4"]);
  assert.deepEqual(found("op1"), ["op1"]);
  assert.deepEqual(found(".*"), []);
  const shown = (filter: string) => {
    const model = presentation(capture, { filter });
    return [...model.components, ...model.routes].map((n) => n.id);
  };
  assert.deepEqual(shown("config"), ["p1", "c2"]);
  assert.deepEqual(shown("GET"), ["r1", "r3"]);
  assert.deepEqual(shown("route r3"), ["r3"]);
  assert.equal(
    presentation(capture, { filter: "x".repeat(300) }).page.filter.length,
    256,
  );
});

test("the filter matches notes, clipped names and startup steps as shown", () => {
  const long = "x".repeat(200);
  const app = new Application(
    [
      { id: "m1", kind: "middleware", position: 3, priority: 10 },
      { id: "c1", kind: "capability", registered: false },
      { id: "p1", kind: "plugin", label: long, version: "1.2.3" },
      { id: "r1", kind: "route", method: "GET", label: long },
    ],
    [],
  );
  for (let i = 0; i < 100; i++)
    app.event({ kind: "lifecycle", stage: "register", nodeId: "p1" });
  app.event({ kind: "lifecycle", stage: "init", outcome: "error" });
  const shown = (filter: string) => {
    const model = presentation(app.capture, { filter });
    return [...model.components, ...model.routes].map((n) => n.id);
  };
  assert.deepEqual(shown("runs 3rd, priority 10"), ["m1"]);
  assert.deepEqual(shown("not registered"), ["c1"]);
  assert.deepEqual(shown("1.2.3"), ["p1"]);
  assert.deepEqual(shown("x".repeat(159) + "…"), ["p1", "r1"]);
  assert.deepEqual(shown("x".repeat(160)), []);
  // Matched before the list is cut, and only what matches counts as cut.
  const steps = (filter: string) => {
    const { startup, quality } = presentation(app.capture, { filter });
    return [startup.length, quality.clippedEvents];
  };
  assert.deepEqual(steps(""), [100, 1]);
  assert.deepEqual(steps("initialize, failed"), [1, 0]);
  assert.deepEqual(steps("nowhere"), [0, 0]);
});

test("lists are paged, and relationships stay within the shown page", () => {
  const plugins = Array.from({ length: 102 }, (_, i) => ({
    id: `p${i}`,
    kind: "plugin" as const,
  }));
  const routes = Array.from({ length: 101 }, (_, i) => ({
    id: `r${i}`,
    kind: "route" as const,
  }));
  const app = new Application(
    [...plugins, ...routes],
    Array.from({ length: 306 }, (_, i) => ({
      from: `p${i % 102}`,
      to: `p${(i + 1) % 102}`,
      kind: "requires" as const,
    })),
    { truncated: true, droppedEvents: 3 },
  );
  for (let i = 0; i < 105; i++) app.event({ operationId: `op${i}` });
  for (let i = 0; i < 103; i++) app.event({ kind: "lifecycle", stage: "init" });
  const first = presentation(app.capture);
  assert.deepEqual(first.page, {
    filter: "",
    component: 0,
    components: 2,
    route: 0,
    routes: 2,
    request: 0,
    requests: 2,
  });
  assert.equal(first.components.length, 100);
  assert.equal(first.edges.length, 200);
  assert.deepEqual(first.quality, {
    frameworkLost: 0,
    collectorDropped: 3,
    hostEvicted: 0,
    snapshotTruncated: true,
    unfinished: 0,
    clippedNodes: 3,
    clippedEdges: 97,
    clippedEvents: 8,
  });
  const last = presentation(app.capture, { nodePage: 9, eventPage: 1 });
  assert.deepEqual(
    [last.components[0]?.id, last.routes[0]?.id, last.requests.length],
    ["p100", "r100", 5],
  );
  assert.equal(last.edges.length, 3);
});

test("labels are clipped and otherwise passed on as they are", () => {
  const { capture } = new Application([
    { id: "p1", kind: "plugin", label: "<script>alert(1)</script>" },
    { id: "m1", kind: "middleware", label: "x".repeat(200), position: 4 },
  ]);
  const [script, long] = presentation(capture).components;
  assert.equal(script?.label, "<script>alert(1)</script>");
  assert.equal(long?.label?.length, 160);
  assert.match(long?.label ?? "", /…$/);
  assert.equal(long?.position, 4);
});
