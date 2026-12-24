import type { DisplayModel, DisplayNode } from "../src/model/presentation";
import { button, el, svg } from "./dom";
import { nodeName } from "../src/model/names";

const ROW = 50;
const CENTER = 21;

/** Of several relations between two nodes, the line shows the strongest. */
const STRENGTH = ["optional", "consumes", "requires", "owns", "provides"];
const lineOf = (kind: string): string =>
  kind === "provides" || kind === "owns"
    ? "provides"
    : kind === "optional"
      ? "optional"
      : "requires";

function subtitle(node: DisplayNode): string {
  const parts = [];
  if (node.version !== null) parts.push(node.version);
  if (node.registered === false) parts.push("Not registered");
  if (node.position !== null) parts.push(`Runs ${ordinal(node.position)}`);
  if (node.priority !== null) parts.push(`Priority ${node.priority}`);
  return parts.join(", ");
}
function ordinal(value: number): string {
  const tens = value % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${value}${suffix}`;
}

function key(kind: string, text: string): HTMLElement {
  const item = el("span");
  const view = svg("svg", { class: "swatch", viewBox: "0 0 24 8" });
  view.append(svg("path", { class: `edge ${kind}`, d: "M0 4H24" }));
  item.append(view as unknown as HTMLElement, el("span", "", text));
  return item;
}

/** Plugins on the left, capabilities on the right, middleware in run order. */
export function composition(
  model: DisplayModel,
  selected: string | null,
  select: (id: string) => void,
): readonly HTMLElement[] {
  const of = (kind: string) =>
    model.components.filter((node) => node.kind === kind);
  const plugins = of("plugin");
  const left = new Map(plugins.map((node, index) => [node.id, index]));
  const lines = new Map<string, { from: string; to: string; kind: string }>();
  for (const edge of model.edges) {
    const pair = JSON.stringify([edge.from, edge.to]);
    const known = lines.get(pair);
    if (!known || STRENGTH.indexOf(edge.kind) > STRENGTH.indexOf(known.kind))
      lines.set(pair, edge);
  }
  // A capability sits near the plugin that provides it, so lines cross less.
  const home = new Map<string, number>();
  for (const { from, to, kind } of lines.values())
    if (lineOf(kind) === "provides" && left.has(from) && !home.has(to))
      home.set(to, left.get(from)!);
  const capabilities = of("capability")
    .map((node, index) => ({ node, index }))
    .sort(
      (a, b) =>
        (home.get(a.node.id) ?? Infinity) - (home.get(b.node.id) ?? Infinity) ||
        a.index - b.index,
    )
    .map(({ node }) => node);
  const right = new Map(capabilities.map((node, index) => [node.id, index]));

  const near = new Set<string>();
  for (const { from, to } of lines.values()) {
    if (from === selected) near.add(to);
    if (to === selected) near.add(from);
  }
  const focused =
    selected !== null && (left.has(selected) || right.has(selected));
  const card = (node: DisplayNode): HTMLElement => {
    const item = button(
      "",
      `node${node.id === selected ? " selected" : focused && !near.has(node.id) ? " dim" : ""}`,
      () => select(node.id),
    );
    item.dataset.id = node.id;
    item.setAttribute("aria-pressed", String(node.id === selected));
    item.append(
      el("span", "name", nodeName(node.label, node.kind, node.id)),
      el("span", "sub", subtitle(node)),
    );
    return item;
  };
  const column = (title: string, nodes: readonly DisplayNode[]) => {
    const value = el("div", "column");
    value.append(el("h2", "", title), ...nodes.map(card));
    return value;
  };

  const height = Math.max(plugins.length, capabilities.length) * ROW;
  const wires = svg("svg", {
    class: "wires",
    viewBox: `0 0 100 ${height}`,
    height: String(height),
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const drawn: SVGElement[] = [];
  for (const { from, to, kind } of lines.values()) {
    const a = left.get(from);
    const b = right.get(to);
    if (a === undefined || b === undefined) continue;
    const lit = from === selected || to === selected;
    const y1 = a * ROW + CENTER;
    const y2 = b * ROW + CENTER;
    const path = svg("path", {
      class: `edge ${lineOf(kind)}${lit ? " lit" : focused ? " dim" : ""}`,
      d: `M0 ${y1}C50 ${y1} 50 ${y2} 100 ${y2}`,
    });
    // Highlighted lines are drawn last, over the others.
    if (lit) drawn.push(path);
    else drawn.unshift(path);
  }
  wires.append(...drawn);

  const result: HTMLElement[] = [];
  if (plugins.length || capabilities.length) {
    const legend = el("div", "legend");
    legend.append(
      key("provides", "provides"),
      key("requires", "requires"),
      key("optional", "uses if present"),
    );
    const graph = el("div", "graph");
    graph.append(
      column("Plugins", plugins),
      wires as unknown as HTMLElement,
      column("Capabilities", capabilities),
    );
    result.push(legend, graph);
  }
  const middleware = of("middleware").sort(
    (a, b) => (a.position ?? Infinity) - (b.position ?? Infinity),
  );
  if (middleware.length) {
    const value = column("Middleware, in the order it runs", middleware);
    value.className = "column middleware";
    result.push(value);
  }
  return result;
}
