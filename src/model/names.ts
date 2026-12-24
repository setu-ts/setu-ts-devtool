import type { DisplayRequest } from "./presentation";

/*
 * The names the panel shows. The filter matches the same text, so whatever is
 * on screen can be typed.
 */
const KINDS: Readonly<Record<string, string>> = {
  plugin: "Plugin",
  capability: "Capability",
  middleware: "Middleware",
  route: "Route",
};
export const kindName = (kind: string): string => KINDS[kind] ?? kind;

/** An unapproved name shows as its kind and the application's own id. */
export const nodeName = (
  label: string | null,
  kind: string,
  id: string,
): string => label ?? `${kindName(kind)} ${id}`;

/** Where a request went, in words when it has no route name. */
export function requestRoute(
  value: Pick<DisplayRequest, "route" | "routeId" | "reached">,
): string {
  if (value.routeId !== null)
    return nodeName(value.route, "route", value.routeId);
  if (value.reached === "handler") return "No route";
  return value.reached === "none"
    ? "Did not reach a handler"
    : "Unknown, records were lost";
}
