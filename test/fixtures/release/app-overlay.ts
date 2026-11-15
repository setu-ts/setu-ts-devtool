// The D04 fixture overlay (plans/d04-release.md). It replaces only the
// CLI-owned controllers seam of a generated project; the entry, tasks, scripts
// and runner stay CLI output. Deterministic routes: /ready answers once the
// application serves, /items returns a fixed list, and each hostile label is a
// route path: paths reach the graph and timeline, which must show them as text.
import type { IRouterApi, IServiceRegistry } from "@setu-ts/common";
import labels from "./hostile-labels.json" with { type: "json" };

const ITEMS = [
  { id: 1, name: "alpha" },
  { id: 2, name: "beta" },
  { id: 3, name: "gamma" },
];

export function registerGeneratedRoutes(
  router: IRouterApi,
  services?: IServiceRegistry,
): void {
  void services;
  router.get("/ready", (ctx) => ctx.response.json({ ready: true }));
  router.get("/items", (ctx) => ctx.response.json(ITEMS));
  for (const label of labels as string[])
    router.get(`/labels/${label}`, (ctx) => ctx.response.json({ ok: true }));
}
