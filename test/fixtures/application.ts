import type { DiagnosticsEvent, DiagnosticsSnapshot } from "@setu-ts/common";
import { Capture } from "../../src/model/capture";

type Node = DiagnosticsSnapshot["nodes"][number];
type Edge = DiagnosticsSnapshot["edges"][number];

export const NODES: readonly Node[] = [
  { id: "p1", kind: "plugin", label: "config", version: "1.0.0" },
  { id: "p2", kind: "plugin", label: "orders", version: "2.0.0" },
  { id: "c1", kind: "capability", label: "metrics", registered: false },
  { id: "c2", kind: "capability", label: "config-store", registered: true },
  { id: "m1", kind: "middleware", label: "logging", position: 1, priority: 10 },
  { id: "m2", kind: "middleware", label: "auth", position: 2 },
  { id: "r1", kind: "route", label: "/orders", method: "GET" },
  { id: "r2", kind: "route", label: "/orders", method: "POST" },
  { id: "r3", kind: "route", method: "GET" },
];
export const EDGES: readonly Edge[] = [
  { from: "p1", to: "c2", kind: "provides" },
  { from: "p1", to: "c2", kind: "owns" },
  { from: "p2", to: "c2", kind: "requires" },
  { from: "p2", to: "c1", kind: "optional" },
  { from: "p2", to: "r1", kind: "owns" },
];

/** Builds a capture the way the framework reports one: steps end first. */
export class Application {
  readonly capture = new Capture();
  private sequence = 0;
  constructor(
    nodes: readonly Node[] = NODES,
    edges: readonly Edge[] = EDGES,
    snapshot: Partial<DiagnosticsSnapshot> = {},
  ) {
    this.capture.setSnapshot({
      version: 1,
      instanceId: "instance",
      state: "running",
      failureCode: null,
      nodes: [...nodes],
      edges: [...edges],
      truncated: false,
      droppedEvents: 0,
      ...snapshot,
    });
  }
  event(value: Partial<DiagnosticsEvent>, lost = 0): this {
    // The application numbers its records without gaps.
    this.sequence += 1 + lost;
    this.capture.append(
      {
        version: 1,
        instanceId: "instance",
        events: [
          {
            sequence: this.sequence,
            operationId: `x${this.sequence}`,
            parentOperationId: null,
            kind: "request",
            stage: "request",
            nodeId: null,
            outcome: "ok",
            atMs: 0,
            durationMs: 0,
            ...value,
          },
        ],
        next: this.sequence,
        lost,
        closed: false,
      },
      this.capture.revision,
    );
    return this;
  }
  /** One request through logging, auth and, when it has a route, a handler. */
  request(
    operationId: string,
    routeId: string | null,
    statusCode: number,
    durationMs: number,
    atMs = 1000,
  ): this {
    const outcome = statusCode >= 500 ? "error" : "ok";
    const step = (
      kind: "handler" | "middleware",
      stage: "handler" | "global",
      nodeId: string,
      inset: number,
    ) =>
      this.event({
        parentOperationId: operationId,
        kind,
        stage,
        nodeId,
        outcome,
        atMs: atMs + durationMs * inset,
        durationMs: durationMs * (1 - 2 * inset),
      });
    if (routeId !== null) step("handler", "handler", routeId, 0.3);
    step("middleware", "global", "m2", 0.2);
    step("middleware", "global", "m1", 0.1);
    return this.event({ operationId, outcome, atMs, durationMs, statusCode });
  }
}
