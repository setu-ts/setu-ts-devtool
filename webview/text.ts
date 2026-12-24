import type {
  DisplayRequest,
  DisplayRoute,
  DisplayStep,
} from "../src/model/presentation";
import { nodeName, requestRoute } from "../src/model/names";

export function duration(value: number | null): string {
  if (value === null) return "–";
  if (value >= 60_000)
    return `${Math.floor(value / 60_000)} min ${Math.floor((value % 60_000) / 1000)} s`;
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  if (value >= 100) return `${value.toFixed(0)} ms`;
  return `${value.toFixed(value >= 1 ? 1 : 2)} ms`;
}

const STATES: Readonly<Record<string, string>> = {
  created: "Created",
  starting: "Starting",
  running: "Running",
  failed: "Failed",
  stopping: "Stopping",
  closed: "Stopped",
};
export const stateName = (state: string | null): string =>
  state === null ? "Not connected" : (STATES[state] ?? state);

export const requestTitle = (value: DisplayRequest): string =>
  value.method === null
    ? requestRoute(value)
    : `${value.method} ${requestRoute(value)}`;
export const routeName = (value: DisplayRoute): string =>
  nodeName(value.label, "route", value.id);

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

export function stepName(step: DisplayStep): string {
  if (step.stage !== "global" && step.stage !== "route")
    return stageName(step.stage);
  return step.nodeId === null
    ? "Middleware"
    : nodeName(step.label, "middleware", step.nodeId);
}
export const RESULTS: Readonly<Record<DisplayStep["result"], string>> = {
  ok: "",
  raised: "failed",
  // The step that raised it is the one marked.
  error: "",
  stopped: "ended the request",
  skipped: "had already responded",
};

const RELATIONS: Readonly<Record<string, readonly [string, string]>> = {
  provides: ["Provides", "Provided by"],
  owns: ["Registered", "Registered by"],
  requires: ["Requires", "Required by"],
  consumes: ["Consumes", "Consumed by"],
  optional: ["Uses if present", "Used if present by"],
};
export const relationName = (kind: string, direction: "out" | "in"): string =>
  RELATIONS[kind]?.[direction === "out" ? 0 : 1] ?? kind;
