import type { DisplayNode, DisplayPhase, DisplayRequest } from "./presentation";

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

function ordinal(value: number): string {
  const tens = value % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${value}${suffix}`;
}
/** What the composition says under a component's name. */
export function nodeNote(node: DisplayNode): string {
  const parts = [];
  if (node.version !== null) parts.push(node.version);
  if (node.registered === false) parts.push("Not registered");
  if (node.position !== null) parts.push(`Runs ${ordinal(node.position)}`);
  if (node.priority !== null) parts.push(`Priority ${node.priority}`);
  return parts.join(", ");
}

const STAGES: Readonly<Record<string, string>> = {
  handler: "Handler",
  "websocket-upgrade": "WebSocket upgrade",
  "grpc-dispatch": "gRPC dispatch",
  "request-hook": "Request hooks",
  "response-hook": "Response hooks",
  "error-hook": "Error hooks",
  resolve: "Resolve plugins",
  register: "Register",
  "register-hook": "Registration hooks",
  init: "Initialize",
  bootstrap: "Bootstrap",
  listen: "Start listening",
  stopping: "Stopping",
  shutdown: "Shut down",
  close: "Close",
};
export const stageName = (stage: string): string => STAGES[stage] ?? stage;

/** A startup step, with the plugin it belongs to and whether it failed. */
export function phaseName(phase: DisplayPhase): string {
  const what =
    phase.nodeId === null
      ? stageName(phase.stage)
      : `${stageName(phase.stage)} ${phase.label ?? `plugin ${phase.nodeId}`}`;
  return phase.outcome === "error" ? `${what}, failed` : what;
}

/** Where a request went, in words when it has no route name. */
export function requestRoute(
  value: Pick<DisplayRequest, "route" | "routeId" | "reached">,
): string {
  if (value.routeId !== null)
    return nodeName(value.route, "route", value.routeId);
  if (value.reached === "handler") return "No route";
  if (value.reached === "none") return "Did not reach a handler";
  return value.reached === "cleared"
    ? "Unknown, cleared while running"
    : "Unknown, records were lost";
}
