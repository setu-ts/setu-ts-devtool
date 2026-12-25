import type {
  CaptureQuality,
  DisplayModel,
  DisplayRequest,
  DisplayRoute,
} from "../src/model/presentation";
import { requestRoute } from "../src/model/names";
import { composition } from "./composition";
import { detail, startup, statusTone } from "./detail";
import { button, el, Table } from "./dom";
import { duration, routeName, stateName } from "./text";

interface Frame {
  readonly kind: "frame";
  readonly version: 1;
  readonly generation: string;
  readonly frame: number;
  readonly revision: number;
  readonly selected: string | null;
  readonly sample: boolean;
  readonly model: DisplayModel;
}
type Topic = "architecture" | "security" | "framework-contract" | "names";
type Tab = "requests" | "composition" | "routes" | "startup";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const vscode = acquireVsCodeApi();
const applicationRoot = document.getElementById("app");
if (!applicationRoot) throw new Error("Missing application root");
const app: HTMLElement = applicationRoot;

let generation = "";
let frame: Frame | undefined;
let tab: Tab = "requests";
/**
 * Each tab keeps its own filter; the host holds the shown tab's. Only typing
 * and Stop change them: a frame may answer an earlier tab, so it never does.
 */
const filters: Record<Tab, string> = {
  requests: "",
  composition: "",
  routes: "",
  startup: "",
};
/** The filter last sent, which the host has, is about to have or refused. */
let asked = { text: "", eventPage: 0, nodePage: 0 };
/** The tab whose list a selection came from; its pane shows there only. */
const HOME = {
  request: "requests",
  node: "composition",
  route: "routes",
} as const;

const send = (kind: string, extra: Record<string, unknown> = {}): void =>
  vscode.postMessage({ kind, version: 1, generation, ...extra });
const select = (id: string | null): void => send("select", { id });
const documentation = (topic: Topic): void => send("documentation", { topic });
function filter(eventPage: number, nodePage: number): void {
  asked = { text: filters[tab], eventPage, nodePage };
  send("filter", asked);
}

const cell = (className: string, text: string): HTMLElement =>
  el("td", className, text);

/** A fixed scale, so a bar never changes once drawn: 0.1 ms to 10 s. */
function scaleBar(value: DisplayRequest): HTMLElement {
  const holder = el("td", "scale");
  if (value.durationMs !== null) {
    const share = Math.log10(Math.max(value.durationMs, 0.1) / 0.1) / 5;
    const fill = el("i", value.failed ? "bad" : "request");
    fill.style.width = `${Math.min(100, Math.max(1, share * 100))}%`;
    holder.append(fill);
  }
  return holder;
}
const requests = new Table<DisplayRequest>(
  "Requests, newest first",
  [
    { title: "Status", className: "status" },
    { title: "Method", className: "method" },
    { title: "Route" },
    {
      title: "Started",
      className: "number started",
      hint: "Time since the application started",
    },
    { title: "Duration", className: "number" },
    {
      title: "Log scale",
      className: "scale",
      hint: "Duration on a logarithmic scale from 0.1 ms to 10 s",
    },
  ],
  (value) => {
    const route = cell(
      value.route === null ? "muted" : "mono",
      requestRoute(value),
    );
    route.title = requestRoute(value);
    return [
      cell(
        `mono status ${statusTone(value.status, value.failed)}`,
        value.status === null ? "–" : String(value.status),
      ),
      cell("mono method", value.method ?? "–"),
      route,
      cell("number muted started", duration(value.atMs)),
      cell("number", duration(value.durationMs)),
      scaleBar(value),
    ];
  },
  select,
);
const routes = new Table<DisplayRoute>(
  "Routes",
  [
    { title: "Method", className: "method" },
    { title: "Route" },
    { title: "Requests", className: "number" },
    { title: "Failed", className: "number" },
    { title: "Slowest", className: "number slowest" },
  ],
  (value) => {
    const name = cell(
      value.label === null ? "muted" : "mono",
      routeName(value),
    );
    name.title = routeName(value);
    return [
      cell("mono method", value.method ?? "–"),
      name,
      cell(value.requests ? "number" : "number muted", String(value.requests)),
      cell(value.failed ? "number bad" : "number muted", String(value.failed)),
      cell("number slowest", duration(value.slowestMs)),
    ];
  },
  select,
);

// The page is built once; frames only change what they carry.
const sample = el("p", "sample", "Sample data, not a live application");
// Only a frame says so.
sample.hidden = true;
const dot = el("span", "dot");
const state = el("span", "state-name");
const status = el("span", "state");
status.setAttribute("role", "status");
status.append(dot, state);
const counts = el("span", "muted counts");
const bar = el("header", "bar");
bar.append(
  status,
  counts,
  el("span", "grow"),
  button("Clear capture", "action", () => send("clear")),
  button("Stop application", "action", () => {
    // The host drops its filter with the session.
    for (const [name] of TABS) filters[name] = "";
    asked = { text: "", eventPage: 0, nodePage: 0 };
    send("stop");
  }),
);

const input = el("input") as HTMLInputElement;
input.type = "search";
// The host refuses longer text.
input.maxLength = 256;
input.addEventListener("input", () => {
  filters[tab] = input.value;
  filter(0, 0);
});
const TABS: readonly (readonly [Tab, string])[] = [
  ["requests", "Requests"],
  ["composition", "Composition"],
  ["routes", "Routes"],
  ["startup", "Startup"],
];
const tabButtons = TABS.map(([name, title], index) => {
  const value = button("", "tab", () => show(name));
  value.setAttribute("role", "tab");
  value.setAttribute("aria-controls", "view");
  value.dataset.tab = name;
  value.append(el("span", "", title), el("span", "count"));
  value.addEventListener("keydown", (event) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = (index + step + TABS.length) % TABS.length;
    show(TABS[next]![0]);
    tabButtons[next]!.focus();
  });
  return value;
});
const tabs = el("div", "tabs");
const tabList = el("div", "tab-list");
tabList.setAttribute("role", "tablist");
tabList.append(...tabButtons);
tabs.append(tabList, el("span", "grow"), input);

const view = el("section", "view");
view.id = "view";
view.setAttribute("role", "tabpanel");
const pane = el("aside", "pane");
pane.setAttribute("aria-label", "Details");
const body = el("div", "body");
body.append(view, pane);

const quality = el("details", "quality");
const qualityTitle = el("summary");
const qualityList = el("dl");
quality.append(qualityTitle, qualityList);
const footer = el("footer", "foot");
footer.append(
  quality,
  el("span", "grow"),
  button("Architecture", "link", () => documentation("architecture")),
  button("Security", "link", () => documentation("security")),
  button("Diagnostics contract", "link", () =>
    documentation("framework-contract"),
  ),
);
app.append(
  el("h1", "hidden", "Setu-TS Inspection"),
  sample,
  bar,
  tabs,
  body,
  footer,
);

function show(next: Tab): void {
  if (tab === next) return;
  tab = next;
  if (!frame) return;
  // Each list starts at its first page, with the filter it was left with.
  const { component, route, request } = frame.model.page;
  if (filters[tab] !== asked.text) filter(0, 0);
  else if (component > 0 || route > 0) filter(request, 0);
  render(frame);
}

function pager(
  current: number,
  pages: number,
  go: (page: number) => void,
): readonly HTMLElement[] {
  if (pages < 2) return [];
  const row = el("nav", "pager");
  row.setAttribute("aria-label", "Pages");
  const previous = button("Previous", "action", () => go(current - 1));
  previous.disabled = current === 0;
  const next = button("Next", "action", () => go(current + 1));
  next.disabled = current + 1 >= pages;
  row.append(
    previous,
    el("span", "muted", `Page ${current + 1} of ${pages}`),
    next,
  );
  return [row];
}
function namesHint(count: number): readonly HTMLElement[] {
  if (count === 0) return [];
  const row = el("p", "hint");
  row.append(
    el(
      "span",
      "",
      `${count === 1 ? "1 name is" : `${count} names are`} hidden until the application approves ${count === 1 ? "it" : "them"}. `,
    ),
    button("How to show names", "link", () => documentation("names")),
  );
  return [row];
}
function empty(title: string, text: string): readonly HTMLElement[] {
  const value = el("div", "empty");
  value.append(el("p", "empty-title", title), el("p", "muted", text));
  return [value];
}
function nothing(model: DisplayModel, title: string, text: string) {
  if (model.state === null)
    return empty(
      "No application is connected",
      "Run Setu-TS: Launch to start one.",
    );
  return model.page.filter
    ? empty(
        `Nothing matches “${model.page.filter}”`,
        "Change the filter above.",
      )
    : empty(title, text);
}

/** What the current tab shows around its own content. */
function content(model: DisplayModel, selected: string | null) {
  const { page, totals } = model;
  if (tab === "requests") {
    requests.update(model.requests, selected);
    return model.requests.length
      ? [
          ...namesHint(
            model.requests.some(
              (value) => value.routeId !== null && value.route === null,
            )
              ? totals.unnamedRoutes
              : 0,
          ),
          requests.element,
          ...pager(page.request, page.requests, (next) =>
            filter(next, Math.max(page.component, page.route)),
          ),
        ]
      : nothing(
          model,
          "No requests yet",
          "Send a request to your application and it appears here.",
        );
  }
  if (tab === "routes") {
    routes.update(model.routes, selected);
    return model.routes.length
      ? [
          ...namesHint(totals.unnamedRoutes),
          routes.element,
          ...pager(page.route, page.routes, (next) =>
            filter(page.request, next),
          ),
        ]
      : nothing(model, "No routes", "The application registered no routes.");
  }
  if (tab === "composition")
    return model.components.length
      ? [
          ...namesHint(totals.unnamedComponents),
          ...composition(model, selected, select),
          ...pager(page.component, page.components, (next) =>
            filter(page.request, next),
          ),
        ]
      : nothing(
          model,
          "No components",
          "The application reported no plugins or capabilities.",
        );
  return model.startup.length
    ? startup(model.startup, model.page.filter === "")
    : model.state === null || model.page.filter
      ? nothing(model, "", "")
      : empty(
          "No startup steps",
          "They were cleared, or dropped to make room for newer records.",
        );
}

/** The part of the model a tab draws: unchanged parts are left alone. */
function drawn(value: Frame): string {
  const { model, selected } = value;
  const parts: Record<Tab, unknown> = {
    requests: [model.requests, model.totals.unnamedRoutes],
    routes: [model.routes, model.totals.unnamedRoutes],
    composition: [
      model.components,
      model.edges,
      model.totals.unnamedComponents,
    ],
    startup: model.startup,
  };
  return JSON.stringify([
    tab,
    parts[tab],
    model.page,
    model.state === null,
    tab === "startup" ? null : selected,
  ]);
}
let lastView = "";
let lastTab: Tab | undefined;
let lastPane = "";
let lastQuality = "";

const LOSSES: readonly (readonly [keyof CaptureQuality, string])[] = [
  ["frameworkLost", "Lost before they were read"],
  ["collectorDropped", "Dropped by the application"],
  ["hostEvicted", "Dropped here to make room"],
  ["unfinished", "Requests without an end record"],
  ["snapshotTruncated", "Composition cut short"],
  ["clippedNodes", "Components and routes on other pages"],
  ["clippedEdges", "Relationships not drawn"],
  ["clippedEvents", "Requests and steps on other pages"],
];
function renderQuality(value: CaptureQuality): void {
  const key = JSON.stringify(value);
  if (key === lastQuality) return;
  lastQuality = key;
  const lost = value.frameworkLost + value.collectorDropped + value.hostEvicted;
  qualityTitle.textContent = lost
    ? `${lost} ${lost === 1 ? "record" : "records"} lost`
    : value.snapshotTruncated
      ? "Composition incomplete"
      : "No records lost";
  quality.className =
    lost || value.snapshotTruncated ? "quality warn" : "quality";
  qualityList.replaceChildren(
    ...LOSSES.flatMap(([name, title]) => {
      const amount = value[name];
      const text = el(
        "dd",
        "",
        typeof amount === "boolean" ? (amount ? "yes" : "no") : String(amount),
      );
      text.dataset.quality = name;
      return [el("dt", "", title), text];
    }),
  );
}

function render(value: Frame): void {
  const { model, selected } = value;
  if (input.value !== filters[tab]) input.value = filters[tab];
  sample.hidden = !value.sample;
  const name = `${stateName(model.state)}${model.failureCode ? `: ${model.failureCode.replaceAll("-", " ")}` : ""}`;
  // Written only on change: the element announces itself to screen readers.
  if (state.textContent !== name) state.textContent = name;
  dot.className = `dot ${model.state ?? "none"}`;
  counts.textContent =
    model.state === null
      ? ""
      : `${model.totals.plugins} ${model.totals.plugins === 1 ? "plugin" : "plugins"}, ${model.totals.routes} ${model.totals.routes === 1 ? "route" : "routes"}`;
  const numbers: Record<Tab, number> = {
    requests: model.totals.requests,
    composition: 0,
    routes: model.totals.routes,
    startup: 0,
  };
  tabButtons.forEach((item, index) => {
    const key = TABS[index]![0];
    item.setAttribute("aria-selected", String(key === tab));
    item.tabIndex = key === tab ? 0 : -1;
    item.children[1]!.textContent = numbers[key] ? String(numbers[key]) : "";
  });
  const title = `Filter ${tab}`;
  input.placeholder = title;
  input.setAttribute("aria-label", title);

  const key = drawn(value);
  if (key !== lastView) {
    lastView = key;
    const next = content(model, selected);
    // Replacing the table with itself would lose its focus and scroll.
    if (
      next.length !== view.children.length ||
      next.some((item, index) => view.children[index] !== item)
    ) {
      const top = view.scrollTop;
      view.replaceChildren(...next);
      view.scrollTop = lastTab === tab ? top : 0;
    }
    lastTab = tab;
  }
  const shown =
    model.detail !== null && HOME[model.detail.kind] === tab
      ? model.detail
      : null;
  const paneKey = JSON.stringify(shown);
  if (paneKey !== lastPane) {
    lastPane = paneKey;
    pane.hidden = shown === null;
    pane.replaceChildren(
      ...(shown === null
        ? []
        : detail(
            shown,
            () => select(null),
            (id, kind) => {
              if (kind === "route") show("routes");
              select(id);
            },
          )),
    );
  }
  renderQuality(model.quality);
  app.dataset.frame = String(value.frame);
  app.dataset.filter = model.page.filter;
  app.dataset.shown = shown === null ? "" : (selected ?? "");
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  const value = event.data;
  if (
    typeof value !== "object" ||
    value === null ||
    (value as { kind?: unknown }).kind !== "frame"
  )
    return;
  const next = value as Frame;
  // A panel shown again starts over, while the host kept its filter.
  if (!frame) {
    filters[tab] = next.model.page.filter;
    asked = { ...asked, text: filters[tab] };
  }
  frame = next;
  generation = frame.generation;
  render(frame);
  // The host refused the last change, or sent this frame before it arrived;
  // asking twice does no harm. One request per frame at most.
  if (frame.model.page.filter !== asked.text) send("filter", asked);
  send("acknowledge", { frame: frame.frame });
});
vscode.postMessage({ kind: "ready", version: 1, generation });
