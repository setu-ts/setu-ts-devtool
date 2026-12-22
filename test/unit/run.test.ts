import { test } from "node:test";
import assert from "node:assert/strict";
import {
  editorRun,
  startTicks,
  trustRecord,
  START_SECONDS,
} from "../../src/editor/run";

/** A `/proc/<pid>/stat` line whose start time (field 22) is `ticks`. */
const stat = (ticks: number | string) =>
  `7 (code (oss) x) S ${Array<number>(18).fill(1).join(" ")} ${ticks} 0 0`;
const source = (patch: Partial<Record<string, unknown>> = {}) => {
  const values = {
    boot: "boot-1\n",
    parent: 4242,
    main: 1000,
    self: 1100,
    uptime: 1,
    ...patch,
  } as {
    boot: string;
    parent: number;
    main: number | string;
    self: number | string;
    uptime: number;
  };
  return {
    read: (path: string) => {
      if (path === "/proc/sys/kernel/random/boot_id") return values.boot;
      if (path === `/proc/${values.parent}/stat`) return stat(values.main);
      if (path === "/proc/self/stat") return stat(values.self);
      throw new Error(`ENOENT ${path}`);
    },
    parent: () => values.parent,
    uptime: () => values.uptime,
  };
};

test("a process start time is field 22, after a command name that may hold spaces and parentheses", () => {
  assert.equal(startTicks(stat(123456)), 123456);
  assert.equal(startTicks("no command name"), undefined);
  assert.equal(startTicks(stat("x")), undefined);
  assert.equal(startTicks(stat(-1)), undefined);
  assert.equal(startTicks("1 (short) S"), undefined);
  // An empty field 22 is not a start time of 0.
  assert.equal(startTicks(stat("")), undefined);
  assert.equal(startTicks(stat("1.5")), undefined);
});

test("a run is the editor's main process: same boot, process and start time, same key", () => {
  const run = editorRun(source());
  assert.match(run.key ?? "", /^[0-9a-f]{64}$/);
  assert.equal(run.late, false);
  // An extension-host restart: a new host, the same main process.
  assert.equal(editorRun(source({ self: 90_000 })).key, run.key);
  // A restart of the editor, or the same process id after a reboot.
  assert.notEqual(editorRun(source({ main: 1001 })).key, run.key);
  assert.notEqual(editorRun(source({ parent: 4243 })).key, run.key);
  assert.notEqual(editorRun(source({ boot: "boot-2" })).key, run.key);
  // The key holds no readable machine detail.
  assert.doesNotMatch(run.key ?? "", /boot|4242/);
});

test("an activation long after the editor started is late", () => {
  assert.equal(editorRun(source({ uptime: START_SECONDS + 1 })).late, true);
  assert.equal(
    editorRun(source({ self: 1000 + (START_SECONDS + 1) * 100 })).late,
    true,
  );
  assert.equal(
    editorRun(source({ self: 1000 + START_SECONDS * 100, uptime: 0 })).late,
    false,
  );
  // The delays add up: a host started 25 s after the editor that activates
  // 25 s after its own start is 50 s into the run.
  assert.equal(
    editorRun(source({ self: 1000 + 25 * 100, uptime: 25 })).late,
    true,
  );
  assert.equal(
    editorRun(source({ self: 1000 + 15 * 100, uptime: 15 })).late,
    false,
  );
});

test("a run that cannot be identified has no key", () => {
  for (const patch of [{ boot: "  " }, { main: "x" }, { self: "x" }])
    assert.deepEqual(editorRun(source(patch)), { key: undefined, late: true });
  const unreadable = {
    ...source(),
    read: (): string => {
      throw new Error("EACCES");
    },
  };
  assert.deepEqual(editorRun(unreadable), { key: undefined, late: true });
  // The real process: identified on Linux, whatever its timing.
  const real = editorRun();
  assert.equal(typeof real.late, "boolean");
});

test("the record is kept for its run, made at a run's start, and unknown otherwise", () => {
  const run = editorRun(source());
  const made = trustRecord(undefined, run, true);
  assert.deepEqual(made, {
    run: run.key,
    enabledAtStart: true,
    changed: false,
  });
  // An extension-host restart keeps the record, whatever the setting is now.
  const kept = { ...made!, changed: true };
  assert.equal(trustRecord(kept, { ...run, late: true }, false), kept);
  // A new run replaces another run's record.
  const next = editorRun(source({ main: 2000, self: 2000 }));
  assert.deepEqual(trustRecord(kept, next, false), {
    run: next.key,
    enabledAtStart: false,
    changed: false,
  });
  // A late first activation, an unidentified run or a malformed record.
  assert.equal(trustRecord(kept, { ...next, late: true }, true), undefined);
  assert.equal(
    trustRecord(kept, { key: undefined, late: false }, true),
    undefined,
  );
  for (const stored of [null, "x", { run: run.key }, { ...made!, changed: 1 }])
    assert.deepEqual(trustRecord(stored, run, false), {
      run: run.key,
      enabledAtStart: false,
      changed: false,
    });
});
