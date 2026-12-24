import catalog from "../../.tmp/artifacts/recipes.json";
/** The release whose CLI wrote the catalog; the only one the launch accepts. */
export const FRAMEWORK_VERSION = "0.14.1";
const normalize = (text: string) => text.replace(/\r\n/g, "\n");
/**
 * The CLI's own rule for a dotenv path (its `readEnvFilePath`): relative, only
 * plain segments, and not the committed `.example`. No shell or quoting
 * character passes, so a path cannot add a flag or a command to the script.
 */
function envPath(path: string): boolean {
  return (
    path
      .split("/")
      .every(
        (part) =>
          part !== "." && part !== ".." && /^[A-Za-z0-9._-]+$/.test(part),
      ) && !/\.example$/i.test(path)
  );
}
/**
 * A script with each dotenv flag at the catalog's `.env`. A project chooses the
 * path (`setu new --dotenv`), and `setu devtool enable` writes a Node `dev`
 * script one flag per configured file. Everything else must match exactly.
 */
function atDefaultEnvFile(script: string, repeated: boolean): string {
  const text = script.replace(
    / (--env-file(?:-if-exists)?)=(\S+)/g,
    (flag, name: string, path: string) =>
      envPath(path) ? ` ${name}=.env` : flag,
  );
  return repeated
    ? text.replace(/(?: --env-file-if-exists=\.env)+/g, (flags) =>
        flags.slice(0, " --env-file-if-exists=.env".length),
      )
    : text;
}
export function entryMatches(
  text: string,
  port: number,
  member: boolean,
  runtime: "deno" | "node" = "deno",
): boolean {
  const source = runtime === "node" ? catalog.node : catalog;
  return (member ? source.member : source.standalone).some(
    (template) =>
      template.replace("port: 49191,", `port: ${port},`) === normalize(text),
  );
}
/**
 * The port an otherwise matching entry listens on, or null when the entry is
 * not the catalog's at any port. It separates a wrong port from a wrong file.
 */
export function entryPort(
  text: string,
  member: boolean,
  runtime: "deno" | "node" = "deno",
): number | null {
  const found = /\n {2}port: (\d{4,5}), \/\/ IPv4/.exec(text)?.[1];
  const port = Number(found);
  // A port no launch accepts is a wrong file, not a port to suggest.
  return port >= 1024 &&
    port <= 65535 &&
    entryMatches(text, port, member, runtime)
    ? port
    : null;
}
export function runnerMatches(
  text: string,
  runtime: "deno" | "node" = "deno",
): boolean {
  return (runtime === "node" ? catalog.node : catalog).runner.includes(
    normalize(text),
  );
}
/** Deno tasks: the selected project's `dev`, a sibling's `start`. */
export function taskMatches(value: unknown, development: boolean): boolean {
  return (
    typeof value === "string" &&
    (development ? catalog.tasks : catalog.siblingTasks).includes(
      atDefaultEnvFile(value, false),
    )
  );
}
/** Node `package.json` scripts: the selected `dev`, a sibling's `start:dev`. */
export function scriptMatches(value: unknown, development: boolean): boolean {
  if (typeof value !== "string") return false;
  return development
    ? atDefaultEnvFile(value, true) === catalog.node.devScript
    : catalog.node.siblingScripts.includes(atDefaultEnvFile(value, false));
}
export const rootTask = catalog.rootTask;
export const rootScript = catalog.node.rootScript;
