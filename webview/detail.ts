import type {
  DisplayDetail,
  DisplayPhase,
  DisplayStep,
} from "../src/model/presentation";
import { kindName, nodeName, phaseName } from "../src/model/names";
import { button, el } from "./dom";
import {
  duration,
  relationName,
  requestTitle,
  RESULTS,
  routeName,
  stepName,
} from "./text";

/** One bar of a waterfall; positions are shares of the whole. */
function bar(
  name: string,
  depth: number,
  tone: string,
  start: number | null,
  length: number | null,
  total: number,
  result = "",
): HTMLElement {
  const row = el("div", "step");
  const label = el("span", "step-name", name);
  label.title = name;
  const indent = `${Math.min(depth, 8) * 10}px`;
  label.style.paddingLeft = indent;
  const lane = el("div", "lane");
  if (start !== null && length !== null) {
    const fill = el("i", tone);
    const left = Math.min(100, (start / total) * 100);
    fill.style.left = `${left}%`;
    fill.style.width = `${Math.min(100 - left, (length / total) * 100)}%`;
    lane.append(fill);
  }
  row.append(label, lane, el("span", "number", duration(length)));
  // On a line of its own: a long name must not cut off how the step ended.
  if (result) {
    const note = el("span", `step-result ${tone}`, result);
    note.style.paddingLeft = indent;
    row.append(note);
  }
  return row;
}

function facts(values: readonly (readonly [string, string])[]): HTMLElement {
  const list = el("dl");
  for (const [name, value] of values)
    list.append(el("dt", "", name), el("dd", "", value));
  return list;
}

export function statusTone(status: number | null, failed: boolean): string {
  if (failed) return "bad";
  if (status === null) return "";
  return status >= 400 ? "warn" : "good";
}

function tone(step: DisplayStep): string {
  if (step.result === "raised") return "bad";
  if (step.result === "stopped" || step.result === "unsure") return "warn";
  return step.stage === "global" || step.stage === "route"
    ? "middleware"
    : "handler";
}

export function detail(
  value: DisplayDetail,
  close: () => void,
  select: (id: string, kind: string) => void,
): readonly HTMLElement[] {
  const head = (title: string, mono: boolean): HTMLElement => {
    const row = el("div", "pane-head");
    const dismiss = button("×", "icon", close);
    dismiss.setAttribute("aria-label", "Close details");
    row.append(el("h2", mono ? "mono" : "", title), dismiss);
    return row;
  };
  if (value.kind === "request") {
    const { request, steps } = value;
    const total = Math.max(request.durationMs ?? 0, 0.001);
    const summary = el("p", "summary");
    summary.append(
      el(
        "span",
        statusTone(request.status, request.failed),
        request.status === null ? "No status" : String(request.status),
      ),
      el("span", "muted", ` in ${duration(request.durationMs)}`),
    );
    const result = [
      head(requestTitle(request), true),
      summary,
      el("h3", "", "Where the time went"),
      bar("Request", 0, "request", 0, request.durationMs, total),
      ...steps.map((step) =>
        bar(
          stepName(step),
          step.depth + 1,
          tone(step),
          step.offsetMs,
          step.durationMs,
          total,
          RESULTS[step.result],
        ),
      ),
      el(
        "p",
        "muted note",
        steps.length > 0
          ? "Each duration includes the steps nested inside it."
          : request.reached === "none"
            ? "The application reported no steps for this request."
            : "No steps are held for this request.",
      ),
    ];
    if (value.lost)
      result.push(
        el(
          "p",
          "muted note",
          "Records were lost while this request ran, so steps may be missing.",
        ),
      );
    if (value.cleared)
      result.push(
        el(
          "p",
          "muted note",
          "Steps that ended before Clear are no longer shown.",
        ),
      );
    if (value.clippedSteps)
      result.push(
        el("p", "muted note", `${value.clippedSteps} more steps not shown.`),
      );
    result.push(
      el("h3", "", "Details"),
      facts([
        ["Outcome", request.failed ? "Failed" : "Completed"],
        ["Started", `${duration(request.atMs)} after startup`],
        ["Operation", request.operationId],
      ]),
    );
    return result;
  }
  if (value.kind === "route") {
    const { route } = value;
    return [
      head(`${route.method ?? ""} ${routeName(route)}`.trim(), true),
      el("p", "summary muted", "Route"),
      facts([
        ["Requests", String(route.requests)],
        ["Failed", String(route.failed)],
        ["Slowest", duration(route.slowestMs)],
      ]),
      el(
        "p",
        "muted note",
        "Counts cover the requests this panel still holds.",
      ),
    ];
  }
  const { node } = value;
  const groups = new Map<string, HTMLElement[]>();
  const provided = new Set(
    value.relations
      .filter((relation) => relation.kind === "provides")
      .map((relation) => relation.id),
  );
  for (const relation of value.relations) {
    // Registering what was declared adds nothing to read.
    if (relation.kind === "owns" && provided.has(relation.id)) continue;
    const title = relationName(relation.kind, relation.direction);
    const items = groups.get(title) ?? [];
    items.push(
      button(
        nodeName(relation.label, relation.nodeKind, relation.id),
        "link block",
        () => select(relation.id, relation.nodeKind),
      ),
    );
    groups.set(title, items);
  }
  const result = [
    head(nodeName(node.label, node.kind, node.id), false),
    el(
      "p",
      "summary muted",
      `${kindName(node.kind)}${node.version === null ? "" : ` ${node.version}`}${node.registered === false ? ", not registered" : ""}`,
    ),
    ...[...groups].flatMap(([title, items]) => [el("h3", "", title), ...items]),
  ];
  if (!groups.size)
    result.push(el("p", "muted note", "No declared relationships."));
  if (value.clippedRelations)
    result.push(
      el(
        "p",
        "muted note",
        `${value.clippedRelations} more relationships not shown.`,
      ),
    );
  return result;
}

/** `whole` is false when a filter hides steps: their total says nothing. */
export function startup(
  phases: readonly DisplayPhase[],
  whole: boolean,
): readonly HTMLElement[] {
  const timed = phases.filter(
    (phase) => phase.atMs !== null && phase.durationMs !== null,
  );
  const first = Math.min(...timed.map((phase) => phase.atMs!));
  const last = Math.max(
    ...timed.map((phase) => phase.atMs! + phase.durationMs!),
  );
  const total = timed.length ? Math.max(last - first, 0.001) : 1;
  const result = phases.map((phase) => {
    const failed = phase.outcome === "error";
    return bar(
      phaseName(phase),
      0,
      failed ? "bad" : "request",
      phase.atMs === null ? null : phase.atMs - first,
      phase.durationMs,
      total,
    );
  });
  if (whole && timed.length)
    result.unshift(
      el("p", "muted", `The measured steps took ${duration(last - first)}.`),
    );
  if (timed.length < phases.length)
    result.push(
      el(
        "p",
        "muted note",
        "A dash means the step ran before the application's clock was available.",
      ),
    );
  return result;
}
