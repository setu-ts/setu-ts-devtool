import type { DiagnosticsEvent, DiagnosticsSnapshot } from "@setu-ts/common";
import { endOf } from "./capture";
import type { Capture } from "./capture";
import { nodeName, nodeNote, phaseName, requestRoute } from "./names";

const MAX_COMPONENTS = 100;
const MAX_ROUTES = 100;
const MAX_REQUESTS = 100;
const MAX_PHASES = 100;
const MAX_STEPS = 100;
const MAX_EDGES = 200;
const MAX_FILTER = 256;
const MAX_LABEL = 160;

type SnapshotNode = DiagnosticsSnapshot["nodes"][number];

/** A plugin, capability or middleware. Routes are `DisplayRoute`. */
export interface DisplayNode {
  readonly id: string;
  readonly kind: string;
  /** Null until the application approves the name. */
  readonly label: string | null;
  readonly version: string | null;
  readonly registered: boolean | null;
  readonly priority: number | string | null;
  readonly position: number | null;
}

export interface DisplayEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
}

export interface DisplayRequest {
  readonly id: string;
  readonly operationId: string;
  readonly method: string | null;
  readonly route: string | null;
  readonly routeId: string | null;
  /**
   * Only a handler step names the route. Without one it is "unknown" when
   * records were lost, and "cleared" when Clear may have dropped the step.
   */
  readonly reached: "handler" | "none" | "unknown" | "cleared";
  readonly status: number | null;
  readonly outcome: string;
  readonly failed: boolean;
  readonly atMs: number | null;
  readonly durationMs: number | null;
}

/**
 * "raised": the error came from here; "error": it only passed through;
 * "unsure": one of the two, as a failed step inside it may be missing.
 */
export type StepResult =
  | "ok"
  | "raised"
  | "error"
  | "unsure"
  | "stopped"
  | "skipped";

export interface DisplayStep {
  readonly stage: string;
  readonly nodeId: string | null;
  readonly label: string | null;
  readonly result: StepResult;
  readonly depth: number;
  readonly offsetMs: number | null;
  readonly durationMs: number | null;
}

export interface DisplayRoute {
  readonly id: string;
  readonly method: string | null;
  readonly label: string | null;
  readonly requests: number;
  readonly failed: number;
  readonly slowestMs: number | null;
}

export interface DisplayPhase {
  readonly id: string;
  readonly stage: string;
  readonly nodeId: string | null;
  readonly label: string | null;
  readonly outcome: string;
  readonly atMs: number | null;
  readonly durationMs: number | null;
}

export interface DisplayRelation {
  readonly kind: string;
  /** "out": the selected node declares it; "in": the other node does. */
  readonly direction: "out" | "in";
  readonly id: string;
  readonly nodeKind: string;
  readonly label: string | null;
}

export type DisplayDetail =
  | {
      readonly kind: "request";
      readonly request: DisplayRequest;
      readonly steps: readonly DisplayStep[];
      readonly clippedSteps: number;
      /** The request began before Clear, which may have dropped its steps. */
      readonly cleared: boolean;
      /** The request began before a record was lost, maybe one of its steps. */
      readonly lost: boolean;
    }
  | { readonly kind: "route"; readonly route: DisplayRoute }
  | {
      readonly kind: "node";
      readonly node: DisplayNode;
      readonly relations: readonly DisplayRelation[];
      readonly clippedRelations: number;
    };

export interface CaptureQuality {
  readonly frameworkLost: number;
  readonly collectorDropped: number;
  readonly hostEvicted: number;
  readonly snapshotTruncated: boolean;
  /** Operations whose steps arrived without a completed request. */
  readonly unfinished: number;
  readonly clippedNodes: number;
  readonly clippedEdges: number;
  readonly clippedEvents: number;
}

export interface DisplayModel {
  readonly state: string | null;
  readonly failureCode: string | null;
  readonly components: readonly DisplayNode[];
  readonly edges: readonly DisplayEdge[];
  readonly routes: readonly DisplayRoute[];
  readonly requests: readonly DisplayRequest[];
  readonly startup: readonly DisplayPhase[];
  readonly detail: DisplayDetail | null;
  readonly totals: Readonly<{
    plugins: number;
    routes: number;
    requests: number;
    unnamedComponents: number;
    unnamedRoutes: number;
  }>;
  readonly quality: CaptureQuality;
  readonly page: Readonly<{
    filter: string;
    component: number;
    components: number;
    route: number;
    routes: number;
    request: number;
    requests: number;
  }>;
}

export interface PageRequest {
  readonly filter?: string;
  /** The page of requests. */
  readonly eventPage?: number;
  /** The page of components or routes, whichever the panel shows. */
  readonly nodePage?: number;
}

function clip(value: string | undefined): string | null {
  if (value === undefined) return null;
  return value.length <= MAX_LABEL
    ? value
    : value.slice(0, MAX_LABEL - 1) + "…";
}

/** Literal, case-insensitive match on the text the panel shows. */
function matcher(filter: string): (...values: unknown[]) => boolean {
  const wanted = filter.toLocaleLowerCase();
  return (...values) =>
    !wanted ||
    values
      .filter((value) => value !== null && value !== undefined)
      .join(" ")
      .toLocaleLowerCase()
      .includes(wanted);
}

function paged<T>(values: readonly T[], wanted: number, limit: number) {
  const pages = Math.max(1, Math.ceil(values.length / limit));
  const index = Math.min(Math.max(0, wanted), pages - 1);
  const items = values.slice(index * limit, (index + 1) * limit);
  return { items, index, pages, clipped: values.length - items.length };
}

function displayNode(node: SnapshotNode): DisplayNode {
  return Object.freeze({
    id: node.id,
    kind: node.kind,
    label: clip(node.label),
    version: clip(node.version),
    registered: node.registered ?? null,
    priority: node.priority ?? null,
    position: node.position ?? null,
  });
}

/**
 * What may be missing. A record that began by the given time may lack a record
 * of something that ran within it; one that began later cannot.
 */
interface Gaps {
  readonly clearedAtMs: number | null;
  /** By the record, as only what is numbered before it can be missing. */
  readonly lostUntilMs: ReadonlyMap<DiagnosticsEvent, number>;
}
const beganBy = (event: DiagnosticsEvent, untilMs: number | null | undefined) =>
  untilMs != null && (event.atMs ?? 0) <= untilMs;
const mayLackLost = (event: DiagnosticsEvent, gaps: Gaps) =>
  beganBy(event, gaps.lostUntilMs.get(event));

/**
 * Records are numbered as they end, so the first one after a gap in the
 * numbers ended after everything in the gap.
 */
function gapsOf(capture: Capture): Gaps {
  const lostUntilMs = new Map<DiagnosticsEvent, number>();
  let until = capture.evictedAtMs;
  let last = capture.droppedThrough;
  for (const event of capture.events) {
    if (event.sequence !== last + 1) until = Infinity;
    last = event.sequence;
    if (until === Infinity && event.atMs !== null) until = endOf(event);
    // The application does not say when it dropped a record itself.
    if (capture.snapshot?.droppedEvents) until = Infinity;
    if (until !== null) lostUntilMs.set(event, until);
  }
  return { clearedAtMs: capture.clearedAtMs, lostUntilMs };
}

function displayRequest(
  event: DiagnosticsEvent,
  steps: readonly DiagnosticsEvent[],
  nodes: ReadonlyMap<string, SnapshotNode>,
  gaps: Gaps,
): DisplayRequest {
  const handler = steps.find((step) => step.kind === "handler");
  const route = handler?.nodeId == null ? undefined : nodes.get(handler.nodeId);
  const status = event.statusCode ?? null;
  return Object.freeze({
    id: `e${event.sequence}`,
    operationId: event.operationId,
    method: route?.method ?? null,
    route: clip(route?.label),
    routeId: handler?.nodeId ?? null,
    reached: handler
      ? "handler"
      : mayLackLost(event, gaps)
        ? "unknown"
        : beganBy(event, gaps.clearedAtMs)
          ? "cleared"
          : "none",
    status,
    outcome: event.outcome,
    failed: event.outcome === "error" || (status !== null && status >= 500),
    atMs: event.atMs,
    durationMs: event.durationMs,
  });
}

/**
 * The framework reports every step as a direct child of its request, with
 * inclusive times. A step whose time lies inside another's ran within it, so
 * the nesting is read from the intervals. Hooks are the request's own stages
 * and never nest.
 */
function displaySteps(
  request: DiagnosticsEvent,
  events: readonly DiagnosticsEvent[],
  nodes: ReadonlyMap<string, SnapshotNode>,
  gaps: Gaps,
): readonly DisplayStep[] {
  const hook = (event: DiagnosticsEvent) => event.kind === "request";
  // Steps complete inner first: of two that start together, the later record
  // is the outer one. A hook only comes before or after.
  const ordered = [...events].sort(
    (a, b) =>
      (a.atMs ?? 0) - (b.atMs ?? 0) ||
      (hook(a) || hook(b) ? a.sequence - b.sequence : b.sequence - a.sequence),
  );
  const open: DiagnosticsEvent[] = [];
  const parents = new Map<DiagnosticsEvent, DiagnosticsEvent | undefined>();
  const depths = ordered.map((event) => {
    if (hook(event)) {
      open.length = 0;
      return 0;
    }
    while (
      open.length &&
      !(
        open.at(-1)!.sequence > event.sequence &&
        endOf(open.at(-1)!) >= (event.atMs ?? 0)
      )
    )
      open.pop();
    parents.set(event, open.at(-1));
    return open.push(event) - 1;
  });
  // An error passes through the failed steps around it, up to the first that
  // did not fail: that one handled it, so a failure further out is another.
  const passed = new Set<DiagnosticsEvent>();
  for (const event of ordered)
    if (event.outcome === "error") {
      const up = parents.get(event);
      if (up?.outcome === "error") passed.add(up);
    }
  // Only a middleware has steps inside it. A held handler proves nothing: it
  // can outlive the step that gave up waiting for it.
  const unsure = (event: DiagnosticsEvent) =>
    event.kind === "middleware" &&
    (mayLackLost(event, gaps) || beganBy(event, gaps.clearedAtMs));
  const result = (event: DiagnosticsEvent): StepResult =>
    event.outcome === "error"
      ? passed.has(event)
        ? "error"
        : unsure(event)
          ? "unsure"
          : "raised"
      : event.outcome === "short-circuit"
        ? "stopped"
        : event.outcome === "downstream-skipped"
          ? "skipped"
          : "ok";
  return ordered.map((event, index) => {
    const node = event.nodeId === null ? undefined : nodes.get(event.nodeId);
    return Object.freeze({
      stage: event.stage,
      nodeId: event.nodeId,
      label: node?.kind === "route" ? null : clip(node?.label),
      result: result(event),
      depth: depths[index]!,
      offsetMs:
        event.atMs === null || request.atMs === null
          ? null
          : Math.max(0, event.atMs - request.atMs),
      durationMs: event.durationMs,
    });
  });
}

/** Creates a bounded, renderer-safe view without exposing capture DTOs. */
export function presentation(
  capture: Capture,
  request: PageRequest = {},
  selected: string | null = null,
): DisplayModel {
  const snapshot = capture.snapshot;
  const filter = (request.filter ?? "").slice(0, MAX_FILTER);
  const matches = matcher(filter);
  const allNodes = snapshot?.nodes ?? [];
  const allEdges = snapshot?.edges ?? [];
  const nodes = new Map(allNodes.map((node) => [node.id, node]));

  const roots: DiagnosticsEvent[] = [];
  const lifecycle: DiagnosticsEvent[] = [];
  const stepsOf = new Map<string, DiagnosticsEvent[]>();
  for (const event of capture.events) {
    if (event.kind === "lifecycle") lifecycle.push(event);
    else if (event.parentOperationId === null) roots.push(event);
    else {
      const steps = stepsOf.get(event.parentOperationId);
      if (steps) steps.push(event);
      else stepsOf.set(event.parentOperationId, [event]);
    }
  }
  const gaps = gapsOf(capture);
  const completed = new Set(roots.map((root) => root.operationId));
  const unfinished = [...stepsOf.keys()].filter(
    (operation) => !completed.has(operation),
  ).length;
  // Newest first: the request just sent is the one looked for.
  const allRequests = roots
    .map((event) =>
      displayRequest(event, stepsOf.get(event.operationId) ?? [], nodes, gaps),
    )
    .reverse();

  const byRoute = new Map<string, DisplayRequest[]>();
  for (const value of allRequests)
    if (value.routeId !== null) {
      const list = byRoute.get(value.routeId);
      if (list) list.push(value);
      else byRoute.set(value.routeId, [value]);
    }
  const displayRoute = (node: SnapshotNode): DisplayRoute => {
    const seen = byRoute.get(node.id) ?? [];
    return Object.freeze({
      id: node.id,
      method: node.method ?? null,
      label: clip(node.label),
      requests: seen.length,
      failed: seen.filter((value) => value.failed).length,
      slowestMs: seen.reduce<number | null>(
        (slowest, value) =>
          value.durationMs === null
            ? slowest
            : Math.max(slowest ?? 0, value.durationMs),
        null,
      ),
    });
  };

  const routeNodes = allNodes.filter((node) => node.kind === "route");
  const componentNodes = allNodes.filter((node) => node.kind !== "route");
  const components = paged(
    componentNodes
      .map(displayNode)
      .filter((node) =>
        matches(
          node.kind,
          nodeName(node.label, node.kind, node.id),
          nodeNote(node),
        ),
      ),
    request.nodePage ?? 0,
    MAX_COMPONENTS,
  );
  const routes = paged(
    routeNodes.filter((node) =>
      matches(node.method, nodeName(clip(node.label), "route", node.id)),
    ),
    request.nodePage ?? 0,
    MAX_ROUTES,
  );
  const requests = paged(
    allRequests.filter((value) =>
      matches(
        value.status,
        value.method,
        requestRoute(value),
        value.operationId,
        value.failed ? "failed" : null,
      ),
    ),
    request.eventPage ?? 0,
    MAX_REQUESTS,
  );
  const shown = new Set(components.items.map((node) => node.id));
  const pageEdges = allEdges.filter(
    (edge) => shown.has(edge.from) && shown.has(edge.to),
  );
  const edges = pageEdges
    .slice(0, MAX_EDGES)
    .map((edge) =>
      Object.freeze({ from: edge.from, to: edge.to, kind: edge.kind }),
    );
  const phases = lifecycle
    .map(
      (event): DisplayPhase =>
        Object.freeze({
          id: `e${event.sequence}`,
          stage: event.stage,
          nodeId: event.nodeId,
          label:
            event.nodeId === null ? null : clip(nodes.get(event.nodeId)?.label),
          outcome: event.outcome,
          atMs: event.atMs,
          durationMs: event.durationMs,
        }),
    )
    .filter((phase) => matches(phaseName(phase)));
  const startup = phases.slice(0, MAX_PHASES);

  // A selection outlives its page: under load a request soon leaves the first
  // one, and stays selected while the capture holds it.
  const detail = (): DisplayDetail | null => {
    if (selected === null) return null;
    const value = allRequests.find((item) => item.id === selected);
    if (value) {
      const root = roots.find((event) => `e${event.sequence}` === selected)!;
      const steps = displaySteps(
        root,
        stepsOf.get(value.operationId) ?? [],
        nodes,
        gaps,
      );
      return Object.freeze({
        kind: "request",
        request: value,
        steps: Object.freeze(steps.slice(0, MAX_STEPS)),
        clippedSteps: Math.max(0, steps.length - MAX_STEPS),
        cleared: beganBy(root, gaps.clearedAtMs),
        lost: mayLackLost(root, gaps),
      });
    }
    const node = nodes.get(selected);
    if (!node) return null;
    if (node.kind === "route")
      return Object.freeze({ kind: "route", route: displayRoute(node) });
    const related = allEdges.filter(
      (edge) => edge.from === selected || edge.to === selected,
    );
    return Object.freeze({
      kind: "node",
      node: displayNode(node),
      relations: Object.freeze(
        related.slice(0, MAX_EDGES).map((edge) => {
          const out = edge.from === selected;
          const id = out ? edge.to : edge.from;
          const other = nodes.get(id);
          return Object.freeze({
            kind: edge.kind,
            direction: out ? ("out" as const) : ("in" as const),
            id,
            nodeKind: other?.kind ?? "unknown",
            label: clip(other?.label),
          });
        }),
      ),
      clippedRelations: Math.max(0, related.length - MAX_EDGES),
    });
  };

  const unnamed = (values: readonly SnapshotNode[]) =>
    values.filter((node) => node.label === undefined).length;
  return Object.freeze({
    state: snapshot?.state ?? null,
    failureCode: snapshot?.failureCode ?? null,
    components: Object.freeze(components.items),
    edges: Object.freeze(edges),
    routes: Object.freeze(routes.items.map(displayRoute)),
    requests: Object.freeze(requests.items),
    startup: Object.freeze(startup),
    detail: detail(),
    totals: Object.freeze({
      plugins: allNodes.filter((node) => node.kind === "plugin").length,
      routes: routeNodes.length,
      requests: allRequests.length,
      unnamedComponents: unnamed(componentNodes),
      unnamedRoutes: unnamed(routeNodes),
    }),
    page: Object.freeze({
      filter,
      component: components.index,
      components: components.pages,
      route: routes.index,
      routes: routes.pages,
      request: requests.index,
      requests: requests.pages,
    }),
    quality: Object.freeze({
      frameworkLost: capture.lost,
      collectorDropped: snapshot?.droppedEvents ?? 0,
      hostEvicted: capture.evicted,
      snapshotTruncated: snapshot?.truncated ?? false,
      unfinished,
      clippedNodes: components.clipped + routes.clipped,
      clippedEdges: pageEdges.length - edges.length,
      clippedEvents: requests.clipped + phases.length - startup.length,
    }),
  });
}
