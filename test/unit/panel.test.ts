import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type { DiagnosticsEvent, DiagnosticsSnapshot } from "@setu-ts/common";
import type * as VSCode from "vscode";
import { Capture } from "../../src/model/capture";
import { InspectionPanel } from "../../src/presentation/panel";
import * as editor from "../fixtures/vscode";

function context(): VSCode.ExtensionContext {
  return {
    extensionUri: "extension",
    subscriptions: [],
  } as unknown as VSCode.ExtensionContext;
}
function session() {
  const capture = new Capture();
  const snapshot: DiagnosticsSnapshot = {
    version: 1,
    instanceId: "instance",
    state: "running",
    failureCode: null,
    nodes: [{ id: "p1", kind: "plugin", label: "plugin" }],
    edges: [],
    truncated: false,
    droppedEvents: 0,
  };
  capture.setSnapshot(snapshot);
  let clears = 0;
  let stops = 0;
  return {
    value: {
      get displayCapture() {
        return capture;
      },
      clear: () => {
        clears++;
        capture.clear();
      },
      stop: async () => {
        stops++;
        capture.reset();
      },
    },
    clears: () => clears,
    stops: () => stops,
  };
}
async function frame(index: number, ms = 10) {
  await delay(ms);
  return editor.panels[index]?.messages.at(-1) as {
    generation: string;
    frame: number;
  };
}

test("panel uses packaged-only CSP and accepts only current display IDs", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  panel.reveal();
  assert.match(fake.webview.html, /default-src 'none'/);
  assert.match(fake.webview.html, /connect-src 'none'/);
  assert.doesNotMatch(fake.webview.html, /command:/);
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  assert.ok(first.generation);
  fake.receive({
    kind: "select",
    version: 1,
    generation: first.generation,
    id: "not-present",
  });
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame,
  });
  panel.refresh();
  const second = await frame(index, 550);
  assert.equal(
    (fake.messages.at(-1) as { selected: string | null }).selected,
    null,
  );
  fake.receive({
    kind: "clear",
    version: 1,
    generation: second.generation,
  });
  assert.equal(value.clears(), 1);
  panel.dispose();
});

test("panel applies bounded actions, rejects stale acknowledgements and disposes safely", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.visible = false;
  panel.refresh();
  fake.visible = true;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame + 1,
  });
  fake.receive({
    kind: "filter",
    version: 1,
    generation: first.generation,
    text: "plugin",
    eventPage: 0,
    nodePage: 0,
  });
  fake.receive({
    kind: "documentation",
    version: 1,
    generation: first.generation,
    topic: "security",
  });
  assert.match(String(editor.opened.at(-1)), /security\.md$/);
  fake.receive({
    kind: "select",
    version: 1,
    generation: first.generation,
    id: "p1",
  });
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame,
  });
  const second = await frame(index, 550);
  assert.equal(
    (fake.messages.at(-1) as { selected: string | null }).selected,
    "p1",
  );
  fake.receive({ kind: "stop", version: 1, generation: second.generation });
  assert.equal(value.stops(), 1);
  fake.dispose();
  assert.equal(panel.closed, true);
  assert.deepEqual(fake.listenerCounts(), [0, 0, 0]);
  panel.reveal();
});

test("panel replaces an outstanding frame when native capture state changes", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  value.value.clear();
  panel.refresh();
  const replacement = await frame(index, 550);
  assert.ok(replacement.frame > first.frame);
  panel.dispose();
});

test("a page that starts over gets the current frame although nothing changed", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  const ready = () =>
    fake.receive({ kind: "ready", version: 1, generation: "" });
  ready();
  const first = await frame(index);
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame,
  });
  // Hidden, the page is discarded; shown again, a new one reports in.
  fake.visible = false;
  panel.refresh();
  fake.visible = true;
  panel.refresh();
  assert.equal((await frame(index, 550)).frame, first.frame);
  ready();
  assert.equal((await frame(index)).frame, first.frame + 1);
  // A page moved to another group starts over without being hidden, and never
  // acknowledges the frame its predecessor was sent.
  // Repeated, that still draws no faster than the ordinary rate.
  for (let i = 0; i < 5; i++) ready();
  assert.equal((await frame(index, 50)).frame, first.frame + 1);
  assert.equal((await frame(index, 500)).frame, first.frame + 2);
  panel.dispose();
});

test("hiding the panel before it acknowledges a frame does not close it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const fake = editor.panels.at(-1)!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  t.mock.timers.tick(600);
  assert.equal(fake.messages.length, 1);
  fake.visible = false;
  panel.refresh();
  t.mock.timers.tick(10_000);
  assert.equal(panel.closed, false);
  // Shown again, the frame it missed is sent; unanswered, that one closes it.
  fake.visible = true;
  panel.refresh();
  t.mock.timers.tick(0);
  assert.equal(fake.messages.length, 2);
  t.mock.timers.tick(5000);
  assert.equal(panel.closed, true);
});

test("panel sends only dirty frames and exposes renderer readiness", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value, true);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  const ready = panel.waitForRenderer();
  fake.receive({ kind: "ready", version: 1, generation: "" });
  assert.equal(await ready, true);
  const first = await frame(index);
  assert.equal((fake.messages[0] as { sample: boolean }).sample, true);
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame,
  });
  await delay(550);
  assert.equal(fake.messages.length, 1);
  panel.update();
  const replacement = await frame(index, 550);
  assert.ok(replacement.frame > first.frame);
  panel.dispose();
  assert.equal(await panel.waitForRenderer(), false);
});

test("panel coalesces input floods within its bounded display frame", async () => {
  const value = session();
  value.value.displayCapture.snapshot = {
    version: 1,
    instanceId: "instance",
    state: "running",
    failureCode: null,
    nodes: Array.from({ length: 100 }, (_, index) => ({
      id: `p${index}`,
      kind: "plugin" as const,
      label: "x".repeat(5000),
    })),
    edges: [],
    truncated: false,
    droppedEvents: 0,
  };
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  for (let count = 0; count < 21; count++)
    fake.receive({ kind: "unknown", version: 1, generation: "x" });
  await delay(10);
  assert.equal(fake.messages.length, 1);
  panel.dispose();
});

test("panel byte-trims a hostile but type-valid capture before posting a frame", async () => {
  const value = session();
  const capture = value.value.displayCapture;
  for (let index = 0; index < 100; index++)
    capture.events.push({
      sequence: index + 1,
      operationId: "x".repeat(5000),
      parentOperationId: null,
      kind: "request",
      stage: "request",
      nodeId: null,
      outcome: "ok",
      atMs: null,
      durationMs: null,
    } satisfies DiagnosticsEvent);
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  await delay(10);
  const message = fake.messages[0] as {
    model: { quality: { clippedEvents: number } };
  };
  assert.ok(Buffer.byteLength(JSON.stringify(message)) <= 256 * 1024);
  assert.ok(message.model.quality.clippedEvents > 0);
  panel.dispose();
});

test("panel clips oversized display nodes and edges before posting a frame", async () => {
  const value = session();
  value.value.displayCapture.snapshot = {
    version: 1,
    instanceId: "instance",
    state: "running",
    failureCode: null,
    nodes: Array.from({ length: 100 }, (_, index) => ({
      id: `p${index}${"x".repeat(3000)}`,
      kind: "plugin",
      label: "plugin",
    })),
    edges: Array.from({ length: 200 }, (_, index) => ({
      from: `p${index % 100}${"x".repeat(3000)}`,
      to: `p${(index + 1) % 100}${"x".repeat(3000)}`,
      kind: "x".repeat(3000),
    })),
    truncated: false,
    droppedEvents: 0,
  } as unknown as DiagnosticsSnapshot;
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  await delay(10);
  const message = fake.messages[0] as {
    model: { quality: { clippedNodes: number; clippedEdges: number } };
  };
  assert.ok(Buffer.byteLength(JSON.stringify(message)) <= 256 * 1024);
  assert.ok(message.model.quality.clippedNodes > 0);
  assert.ok(message.model.quality.clippedEdges > 0);
  panel.dispose();
});

test("a message flood cannot drop the awaited acknowledgement and close the panel", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  const header = { version: 1, generation: first.generation };
  const flood = () => {
    for (let i = 0; i < 100; i++)
      fake.receive({
        ...header,
        kind: "filter",
        text: "zz",
        eventPage: 0,
        nodePage: 0,
      });
  };
  flood();
  // Not the awaited frame: still charged, still refused.
  fake.receive({ ...header, kind: "acknowledge", frame: first.frame + 1 });
  assert.equal((await frame(index, 600)).frame, first.frame);
  flood();
  fake.receive({ ...header, kind: "acknowledge", frame: first.frame });
  const second = await frame(index, 600);
  assert.equal(second.frame, first.frame + 1);
  // One uncharged attempt per frame: a malformed one spends it.
  flood();
  fake.receive({
    ...header,
    kind: "acknowledge",
    frame: second.frame,
    extra: true,
  });
  fake.receive({ ...header, kind: "acknowledge", frame: second.frame });
  fake.receive({ ...header, kind: "clear" });
  assert.equal(value.clears(), 0);
  panel.update();
  assert.equal((await frame(index, 20)).frame, second.frame);
  assert.equal(panel.closed, false);
  panel.dispose();
});

test("panel fails closed when non-page frame metadata exceeds its byte budget", async () => {
  const value = session();
  value.value.displayCapture.snapshot = {
    version: 1,
    instanceId: "instance",
    state: "x".repeat(300000),
    failureCode: null,
    nodes: [],
    edges: [],
    truncated: false,
    droppedEvents: 0,
  } as unknown as DiagnosticsSnapshot;
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  editor.panels[index]!.receive({ kind: "ready", version: 1, generation: "" });
  await delay(10);
  assert.equal(panel.closed, true);
});

test("panel byte-trims the selected record last and forgets one it cannot show", async () => {
  const value = session();
  const long = "x".repeat(3000);
  value.value.displayCapture.snapshot = {
    version: 1,
    instanceId: "instance",
    state: "running",
    failureCode: null,
    nodes: [
      { id: "p1", kind: "plugin" },
      ...Array.from({ length: 100 }, (_, index) => ({
        id: `r${index}${long}`,
        kind: "route" as const,
      })),
    ],
    edges: Array.from({ length: 200 }, () => ({
      from: "p1",
      to: long,
      kind: "owns" as const,
    })),
    truncated: false,
    droppedEvents: 0,
  };
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  fake.receive({
    kind: "select",
    version: 1,
    generation: first.generation,
    id: "p1",
  });
  fake.receive({
    kind: "acknowledge",
    version: 1,
    generation: first.generation,
    frame: first.frame,
  });
  await delay(550);
  const message = fake.messages.at(-1) as {
    selected: string | null;
    model: { routes: unknown[]; components: unknown[]; detail: unknown };
  };
  assert.ok(Buffer.byteLength(JSON.stringify(message)) <= 256 * 1024);
  assert.equal(message.model.routes.length, 0);
  assert.equal(message.model.detail, null);
  assert.equal(message.selected, null);
  panel.dispose();
});

test("a refused message is answered with a frame, so the panel can ask again", async () => {
  const value = session();
  const panel = new InspectionPanel(context(), value.value);
  const index = editor.panels.length - 1;
  const fake = editor.panels[index]!;
  fake.receive({ kind: "ready", version: 1, generation: "" });
  const first = await frame(index);
  const header = { version: 1, generation: first.generation };
  const acknowledge = (sent: { frame: number }) =>
    fake.receive({ ...header, kind: "acknowledge", frame: sent.frame });
  const filter = (text: string) =>
    fake.receive({
      ...header,
      kind: "filter",
      text,
      eventPage: 0,
      nodePage: 0,
    });
  const applied = () =>
    (fake.messages.at(-1) as { model: { page: { filter: string } } }).model.page
      .filter;
  acknowledge(first);
  // Within the budget nothing is sent that nobody asked for.
  await delay(520);
  fake.receive({ ...header, kind: "unknown" });
  assert.equal((await frame(index, 20)).frame, first.frame);
  // The last accepted text is shown before the budget refuses the next one.
  for (let i = 0; i < 19; i++) filter("zz");
  const second = await frame(index, 5);
  assert.equal(second.frame, first.frame + 1);
  acknowledge(second);
  for (let i = 0; i < 5; i++) filter("");
  assert.equal(applied(), "zz");
  // The refusals share one frame, at the ordinary rate.
  assert.equal((await frame(index, 20)).frame, second.frame);
  assert.equal((await frame(index, 600)).frame, second.frame + 1);
  panel.dispose();
});
