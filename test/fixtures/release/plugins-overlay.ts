// The D04 stress overlay for the CLI-owned plugins seam (plans/d04-release.md,
// "Egress, stress, crash, and cleanup exercises"). Inert unless the launch
// environment sets SETU_D04_STRESS=1. Then 64 plugins each declare the same 40
// capability tokens as both optional dependencies and consumed tokens: 5,120
// declared edges, past the 4,096-edge maximum, densely enough that one panel
// page holds more than its 200 relationships. The last plugin registers 950
// routes, so the node count passes the 1,024 maximum. Optional and consumed
// tokens may stay absent (the kernel only warns about consumed ones).
import type { IPlugin } from "@setu-ts/common";

declare const Deno:
  | { env: { get(name: string): string | undefined } }
  | undefined;
declare const process: { env: Record<string, string | undefined> } | undefined;

const stress =
  (typeof Deno !== "undefined"
    ? Deno.env.get("SETU_D04_STRESS")
    : process?.env.SETU_D04_STRESS) === "1";

const PLUGINS = 64;
const TOKENS = Array.from({ length: 40 }, (_, token) => `d04-token-${token}`);
const ROUTES = 950;

function stressPlugin(index: number): IPlugin {
  return {
    name: `d04-stress-${index}`,
    version: "0.0.0",
    optionalDependencies: TOKENS,
    consumes: TOKENS,
    register(ctx) {
      if (index !== PLUGINS - 1) return;
      for (let route = 0; route < ROUTES; route++)
        ctx.router.get(`/stress/${route}`, (c) => c.response.json({ route }));
    },
  };
}

export const GENERATED_PLUGINS: readonly IPlugin[] = stress
  ? Array.from({ length: PLUGINS }, (_, index) => stressPlugin(index))
  : [];
