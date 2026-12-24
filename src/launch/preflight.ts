import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, open } from "node:fs/promises";
import { relative, join, dirname } from "node:path";
import { discover, type Project } from "../discovery/discover";
import { exists, readFile } from "../discovery/files";
import { readJson, object, MAX_BYTES } from "../discovery/json";
import {
  FRAMEWORK_VERSION,
  entryMatches,
  entryPort,
  runnerMatches,
  taskMatches,
  scriptMatches,
  rootTask,
  rootScript,
} from "./recipes";
export interface LaunchDescriptor {
  readonly root: string;
  readonly directory: string;
  readonly member: string | null;
  readonly port: number;
  readonly members: readonly string[];
  readonly fingerprint: string;
  readonly runtime: "deno" | "node";
}
/**
 * A generated file or script is not the one the supported CLI writes. `file`
 * names it by a fixed path inside the project, never by its content.
 */
export class GeneratedFileError extends Error {
  constructor(
    readonly file: string,
    readonly port: number | null = null,
  ) {
    super("PREPARATION_FAILED");
  }
}
/** What to tell the user about a refused generated file. */
export function generatedFileMessage(
  error: GeneratedFileError,
  port: number,
  member: boolean,
): string {
  if (error.port !== null)
    return member
      ? `Not launched: ${error.file} uses diagnostics port ${error.port}, but setu.workspace.json says ${port}. Make them the same, then launch again.`
      : `Not launched: ${error.file} uses diagnostics port ${error.port}, not ${port}. Launch again and enter ${error.port}.`;
  return `Not launched: ${error.file} is not what Setu-TS ${FRAMEWORK_VERSION} generates. It may come from another version, or have been edited. Update the project's Setu-TS packages and CLI to ${FRAMEWORK_VERSION}, run "setu devtool enable" and make any change it asks for.`;
}
/**
 * npm settings that choose which package's script runs. A project `.npmrc`
 * carrying one, directly or through another config file, could hand the
 * session to an unchecked `dev` script (D06 review F1). `--no-workspaces`
 * covers the launch itself; the workspace runner's nested `npm` cannot take
 * that flag, so these keys are refused wherever npm reads project config.
 */
const REDIRECTING_NPM_KEYS = new Set([
  "workspace",
  "workspaces",
  "include-workspace-root",
  "userconfig",
  "globalconfig",
]);
/**
 * A key npm reads exactly as written. npm expands `${VAR}` in keys,
 * JSON-decodes quoted keys and nests `[section]` lines, so any key outside this
 * set could become a refused one at run time (D06 re-review F1).
 */
const PLAIN_KEY = /^[A-Za-z0-9@:/._-]+$/;
export function redirectsNpm(npmrc: string): boolean {
  // ini splits on any run of CR or LF, a lone CR included.
  return npmrc.split(/[\r\n]+/).some((raw) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";"))
      return false;
    const key = (line.includes("=") ? line.slice(0, line.indexOf("=")) : line)
      .trim()
      .replace(/\[\]$/, "");
    if (!PLAIN_KEY.test(key)) return true;
    return REDIRECTING_NPM_KEYS.has(key.toLowerCase().replace(/_/g, "-"));
  });
}
/**
 * `npm run` puts `node_modules/.bin` of the package directory and of every
 * directory above it, up to `/`, ahead of the verified node on `PATH`. The
 * chain looks up `node` (root script, tsx's `env node`), `npm` (the workspace
 * runner) and `tsx` by name, so a directory above the launch root could
 * supply an unverified one that receives the session key (D06 review F7).
 * `tsx` must resolve inside the root; `node` and `npm` must not exist above it.
 */
async function shadowedAboveRoot(root: string): Promise<boolean> {
  try {
    await access(join(root, "node_modules", ".bin", "tsx"), constants.X_OK);
  } catch {
    return true;
  }
  let directory = root;
  do {
    directory = dirname(directory);
    for (const name of ["node", "npm"])
      try {
        await lstat(join(directory, "node_modules", ".bin", name));
        return true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "ENOTDIR") return true;
      }
  } while (dirname(directory) !== directory);
  return false;
}
/**
 * The workspace runner's nested `npm` keeps walking up past the root whenever
 * the root's own workspace map misses the member, and a quirk of that map
 * (an unreadable `apps/`, D06 re-review C1) can make it miss. The walk can only
 * move to a directory whose package.json declares `workspaces`, so none may
 * exist above the root. Anything unreadable or unparsable there is refused.
 */
async function workspaceAboveRoot(root: string): Promise<boolean> {
  let directory = root;
  do {
    directory = dirname(directory);
    let text: string;
    try {
      // Non-blocking and bounded, as discovery reads: a FIFO or device there
      // must not hang or flood the extension host (re-review L1).
      const file = await open(
        join(directory, "package.json"),
        constants.O_RDONLY | constants.O_NONBLOCK,
      );
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > MAX_BYTES) return true;
        const buffer = Buffer.alloc(MAX_BYTES + 1);
        let size = 0;
        for (let read = 1; read > 0 && size <= MAX_BYTES; size += read)
          read = (await file.read(buffer, size, buffer.length - size, null))
            .bytesRead;
        if (size > MAX_BYTES) return true;
        text = buffer.subarray(0, size).toString("utf8");
      } finally {
        await file.close();
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") continue;
      return true;
    }
    try {
      if (
        (JSON.parse(text) as { workspaces?: unknown })?.workspaces !== undefined
      )
        return true;
    } catch {
      return true;
    }
  } while (dirname(directory) !== directory);
  return false;
}
export async function prepareLaunch(
  project: Project,
  port: number,
): Promise<LaunchDescriptor> {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("PREPARATION_FAILED");
  const current = await discover([project.root]);
  const selected = current.projects.find(
    (p) => p.directory === project.directory && p.member === project.member,
  );
  if (
    current.issues.length ||
    !selected ||
    (selected.member !== null && selected.diagnosticsPort !== port)
  )
    throw new Error("PREPARATION_FAILED");
  const hash = createHash("sha256");
  const read = async (path: string): Promise<string> => {
    const text = await readFile(project.root, path);
    if (text === undefined) throw new Error("PREPARATION_FAILED");
    hash.update(JSON.stringify([path, text]));
    return text;
  };
  const config = async (directory: string) => {
    const path = relative(project.root, directory);
    const first = await readFile(project.root, join(path, "deno.json"));
    const second = await readFile(project.root, join(path, "deno.jsonc"));
    if ((first === undefined) === (second === undefined))
      throw new Error("PREPARATION_FAILED");
    return readJson(
      await read(join(path, first === undefined ? "deno.jsonc" : "deno.json")),
      true,
    );
  };
  const runtime = selected.runtime;
  const scripts = async (directory: string) => {
    const path = join(relative(project.root, directory), "package.json");
    return object(readJson(await read(path), false).scripts);
  };
  if (runtime === "node") {
    // Project config npm reads: the root, and each member for completeness.
    for (const directory of [
      project.root,
      ...current.projects.map((p) => p.directory),
    ]) {
      const path = join(relative(project.root, directory), ".npmrc");
      if ((await exists(project.root, path)) && redirectsNpm(await read(path)))
        throw new Error("PREPARATION_FAILED");
    }
    if (project.member !== null) {
      await read("setu.workspace.json");
      const manifest = readJson(await read("package.json"), false);
      // The runner's nested `npm run dev` has no --no-workspaces: npm walks up
      // from the member to the first package.json whose workspaces include
      // it and loads that directory's .npmrc (D06 re-review A). Members live
      // in apps/<name>, so the walk must end at the root: `apps/*` listed, no
      // `!` negation that could drop a member (A1), and no package.json in
      // apps/ to end it early (A2).
      const workspaces = manifest.workspaces;
      if (object(manifest.scripts).dev !== rootScript)
        throw new GeneratedFileError('the "dev" script in package.json');
      if (
        !Array.isArray(workspaces) ||
        !workspaces.includes("apps/*") ||
        workspaces.some((e) => typeof e !== "string" || e.includes("!")) ||
        (await exists(project.root, join("apps", "package.json"))) ||
        (await exists(project.root, join("apps", ".npmrc"))) ||
        (await workspaceAboveRoot(project.root))
      )
        throw new Error("PREPARATION_FAILED");
      if (!runnerMatches(await read("scripts/dev.mjs"), "node"))
        throw new GeneratedFileError("scripts/dev.mjs");
    }
    // npm_config_ignore_scripts stops pre/post scripts, so only the named
    // script is compared. The devtool never installs: tsx must be present at
    // the root, where every member's and sibling's lookup reaches it before
    // any directory above the root.
    if (
      !(await exists(
        project.root,
        join("node_modules", "tsx", "package.json"),
      )) ||
      (await shadowedAboveRoot(project.root))
    )
      throw new Error("PREPARATION_FAILED");
  } else if (project.member !== null) {
    await read("setu.workspace.json");
    const root = await config(project.root);
    const tasks = object(root.tasks);
    if (tasks.dev !== rootTask)
      throw new GeneratedFileError('the root "dev" Deno task');
    if (tasks.predev !== undefined || tasks.postdev !== undefined)
      throw new Error("PREPARATION_FAILED");
    if (!runnerMatches(await read("scripts/dev.ts")))
      throw new GeneratedFileError("scripts/dev.ts");
  }
  for (const member of current.projects) {
    const chosen = member.directory === selected.directory;
    const at = (path: string) =>
      join(relative(project.root, member.directory), path);
    if (runtime === "node") {
      const name = chosen ? "dev" : "start:dev";
      const values = await scripts(member.directory);
      if (!scriptMatches(values[name], chosen))
        throw new GeneratedFileError(
          `the "${name}" script in ${at("package.json")}`,
        );
    }
    const tasks =
      runtime === "node" ? {} : object((await config(member.directory)).tasks);
    const task = chosen ? "dev" : "start";
    if (runtime === "deno" && !taskMatches(tasks[task], chosen))
      throw new GeneratedFileError(
        member.member === null
          ? `the "${task}" Deno task`
          : `the "${task}" Deno task in ${at("")}`,
      );
    if (
      tasks.predev !== undefined ||
      tasks.postdev !== undefined ||
      tasks.prestart !== undefined ||
      tasks.poststart !== undefined
    )
      throw new Error("PREPARATION_FAILED");
    if (chosen) {
      const entry = await read(at("main.dev.ts"));
      const inWorkspace = member.member !== null;
      if (!entryMatches(entry, port, inWorkspace, runtime))
        throw new GeneratedFileError(
          at("main.dev.ts"),
          entryPort(entry, inWorkspace, runtime),
        );
    }
    if (member.member !== null) await read(at("src/discovery/services.ts"));
  }
  return Object.freeze({
    root: project.root,
    directory: selected.directory,
    member: selected.member,
    port,
    members: Object.freeze(current.projects.map((p) => p.label)),
    fingerprint: hash.digest("hex"),
    runtime,
  });
}
