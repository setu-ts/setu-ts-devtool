import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Whether Workspace Trust is in effect is fixed when the editor starts: a
 * change to `security.workspace.trust.enabled` applies only after a restart,
 * and no extension API reports the value the editor is enforcing. The
 * extension therefore records the setting once per run of the editor, at its
 * first activation, and keeps that record across extension-host restarts and
 * window reloads (review S1).
 *
 * A run is the editor's main process, the extension host's parent: it
 * outlives extension-host restarts and window reloads, and only a restart of
 * the editor replaces it. Its identity is a hash of the boot, its process id
 * and its start time, so the record holds no readable machine detail.
 */
export interface EditorRun {
  /** The run's identity, or undefined when it cannot be read. */
  readonly key: string | undefined;
  /**
   * This activation is not part of the editor's start: the extension host
   * started, or this activation came, long after the editor did. Then the
   * setting may have changed before the extension could see it.
   */
  readonly late: boolean;
}

/** What one run of the editor started with. */
export interface TrustRecord {
  readonly run: string;
  /** The setting was exactly true at the run's first activation. */
  readonly enabledAtStart: boolean;
  /** The setting changed during the run. */
  readonly changed: boolean;
}

/** The extension's global-state key for the record. */
export const TRUST_RECORD = "setuDevtool.trustAtStart";
/** How long after the editor's start an activation still counts as its start. */
export const START_SECONDS = 30;
/** Linux reports process start times in clock ticks of 1/100 s (USER_HZ). */
const TICKS_PER_SECOND = 100;

/** What `editorRun` reads; replaced only by tests. */
export const runSource = {
  read: (path: string): string => readFileSync(path, "utf8"),
  parent: (): number => process.ppid,
  uptime: (): number => process.uptime(),
};

/** A process's start time, field 22 of `/proc/<pid>/stat`, in clock ticks. */
export function startTicks(stat: string): number | undefined {
  // The command name (field 2) is parenthesized and may hold spaces; the
  // fields after it start at field 3.
  const end = stat.lastIndexOf(")");
  if (end < 0) return undefined;
  const token = stat.slice(end + 2).split(" ")[19];
  if (token === undefined || !/^[0-9]+$/.test(token)) return undefined;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : undefined;
}

export function editorRun(source = runSource): EditorRun {
  try {
    const parent = source.parent();
    const boot = source.read("/proc/sys/kernel/random/boot_id").trim();
    const main = startTicks(source.read(`/proc/${parent}/stat`));
    const self = startTicks(source.read("/proc/self/stat"));
    if (!boot || main === undefined || self === undefined)
      return { key: undefined, late: true };
    return {
      key: createHash("sha256")
        .update(`${boot}\0${parent}\0${main}`)
        .digest("hex"),
      // From the editor's start to now: the host's delay after the editor
      // plus the host's own uptime. Each part alone can stay under the
      // limit while their sum does not.
      late: (self - main) / TICKS_PER_SECOND + source.uptime() > START_SECONDS,
    };
  } catch {
    return { key: undefined, late: true };
  }
}

function isRecord(value: unknown): value is TrustRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.run === "string" &&
    typeof record.enabledAtStart === "boolean" &&
    typeof record.changed === "boolean"
  );
}

/**
 * The record for this run: the stored one when it belongs to this run, a new
 * one when this activation is the run's start, and undefined when the value
 * the run started with cannot be known.
 */
export function trustRecord(
  stored: unknown,
  run: EditorRun,
  enabledNow: boolean,
): TrustRecord | undefined {
  if (run.key === undefined) return undefined;
  if (isRecord(stored) && stored.run === run.key) return stored;
  if (run.late) return undefined;
  return { run: run.key, enabledAtStart: enabledNow, changed: false };
}
