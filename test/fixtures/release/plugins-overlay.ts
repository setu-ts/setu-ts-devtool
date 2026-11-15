// The D04 stress overlay for the CLI-owned plugins seam (plans/d04-release.md,
// "Egress, stress, crash, and cleanup exercises"). Inert unless the launch
// environment sets SETU_D04_STRESS=1: then 16 plugins each declare 256
// optional capability tokens (exactly the 4,096-edge maximum) and the last
// one registers 900 routes, so the node count passes the 1,024 maximum and
// both truncation indicators must appear. Optional tokens may stay absent.
import type { IPlugin } from "@setu-ts/common";

declare const Deno:
  | { env: { get(name: string): string | undefined } }
  | undefined;
declare const process: { env: Record<string, string | undefined> } | undefined;

const stress =
  (typeof Deno !== "undefined"
    ? Deno.env.get("SETU_D04_STRESS")
    : process?.env.SETU_D04_STRESS) === "1";

const PLUGINS = 16;
const TOKENS = 256;
const ROUTES = 900;

function stressPlugin(index: number): IPlugin {
  return {
    name: `d04-stress-${index}`,
    version: "0.0.0",
    optionalDependencies: Array.from(
      { length: TOKENS },
      (_, token) => `d04-token-${token}`,
    ),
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
