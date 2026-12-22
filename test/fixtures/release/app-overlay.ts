// The D04 fixture overlay (plans/d04-release.md). It replaces only the
// CLI-owned controllers seam of a generated project; the entry, tasks, scripts
// and runner stay CLI output. Deterministic routes: /ready answers once the
// application serves, /items returns a fixed list, and each hostile label is a
// route path the application approves as a label (see D04_HOSTILE_ROUTES), so
// the inspection panel receives it and must show it as text.
import type { IRouterApi, IServiceRegistry } from "@setu-ts/common";
import labels from "./hostile-labels.json" with { type: "json" };

const ITEMS = [
  { id: 1, name: "alpha" },
  { id: 2, name: "beta" },
  { id: 3, name: "gamma" },
];

/**
 * The hostile route patterns, approved as labels by the overlay's patch of
 * setu.config.ts: approval is the application's decision, so the panel must
 * render these as inert text.
 */
export const D04_HOSTILE_ROUTES: readonly string[] = (labels as string[])
  // The framework refuses control, format and line-separator characters in an
  // approved label at construction, so those stay unapproved (shown as ids).
  .filter((label) => !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(label))
  .map((label) => `/labels/${label}`);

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
