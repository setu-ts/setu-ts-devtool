// Egress trace classification (plans/d04-release.md, "Egress, stress, crash,
// and cleanup exercises"). Parses `strace -f -yy -e trace=connect,sendto,
// sendmsg` output and classifies each socket address by the process role it
// came from. For the target extension host the only permitted INET
// destination is 127.0.0.1:<diagnostics port>; DNS (including the local
// resolver socket), proxy, IPv6 and any other address fail. Canary ports fail
// for every process. Output keeps numeric addresses and paths only.

const CALL = /^(\d+) +(connect|sendto|sendmsg)\((.*)$/;
const INET =
  /sa_family=AF_INET, sin_port=htons\((\d+)\), sin_addr=inet_addr\("([0-9.]+)"\)/;
const INET6 =
  /sa_family=AF_INET6, sin6_port=htons\((\d+)\),.*?inet_pton\(AF_INET6, "([0-9a-fA-F:.]+)"/;
const UNIX = /sa_family=AF_UNIX, sun_path=(@?)"((?:[^"\\]|\\.)*)"/;
const OTHER = /sa_family=(AF_[A-Z0-9]+)/;
/** Local name-resolution endpoints: using one is a DNS attempt. */
const RESOLVER = /^\/(?:run|var\/run)\/(?:systemd\/resolve\/|nscd\/)/;

/** One socket event per traced call that names a destination. */
export function parseTrace(text) {
  const events = [];
  for (const line of text.split("\n")) {
    const match = CALL.exec(line);
    if (!match) continue;
    const [, tid, call, rest] = match;
    let event;
    let found;
    if ((found = INET.exec(rest)))
      event = { family: "inet", address: found[2], port: Number(found[1]) };
    else if ((found = INET6.exec(rest)))
      event = { family: "inet6", address: found[2], port: Number(found[1]) };
    else if ((found = UNIX.exec(rest)))
      event = { family: "unix", path: (found[1] ? "@" : "") + found[2] };
    else if ((found = OTHER.exec(rest)))
      event = { family: found[1].toLowerCase() };
    else continue;
    events.push({ tid: Number(tid), call, ...event });
  }
  return events;
}

/** Identical events: same role, reason and destination. */
const key = (event) =>
  [
    event.role ?? "",
    event.reason ?? "",
    event.family,
    event.path ?? "",
    event.address ?? "",
    event.port ?? "",
  ].join("|");

/** Counts identical destinations, keeping first-seen order. */
function tally(events) {
  const counts = new Map();
  for (const event of events) {
    const k = key(event);
    const entry = counts.get(k) ?? { ...event, count: 0 };
    delete entry.tid;
    entry.count++;
    counts.set(k, entry);
  }
  return [...counts.values()];
}

/**
 * Classifies events. `roles` maps a thread id to a role ("extension-host",
 * "application", or anything else); `canaries` are loopback ports nothing may
 * reach; `productCanaries` (the proxy) may not be reached by the extension
 * host or the application. Returns the tallies and the violations.
 */
export function classify(
  events,
  { roles, diagnosticsPort, canaries = [], productCanaries = [] },
) {
  const host = [];
  const unix = [];
  const others = [];
  const platform = [];
  const violations = [];
  for (const event of events) {
    const role = roles.get(event.tid) ?? "editor";
    const loopback = event.family === "inet" && event.address === "127.0.0.1";
    if (loopback && canaries.includes(event.port)) {
      violations.push({ role, reason: "canary", ...event });
      continue;
    }
    // A product canary (the proxy) fails only for the product's processes;
    // the editor platform's own use is recorded, attributed by the trace.
    if (loopback && productCanaries.includes(event.port)) {
      if (role === "extension-host" || role === "application")
        violations.push({ role, reason: "proxy", ...event });
      else platform.push({ role, ...event });
      continue;
    }
    if (role === "extension-host") {
      if (event.family === "unix") {
        if (RESOLVER.test(event.path))
          violations.push({ role, reason: "dns", ...event });
        else unix.push(event);
      } else if (loopback && event.port === diagnosticsPort) host.push(event);
      else if (event.family === "inet" || event.family === "inet6")
        violations.push({
          role,
          reason:
            event.family === "inet6"
              ? "ipv6"
              : loopback
                ? "loopback-port"
                : "remote",
          ...event,
        });
      else others.push({ role, ...event });
    } else if (event.family === "unix") unix.push(event);
    else others.push({ role, ...event });
  }
  return {
    extensionHost: tally(host),
    unix: tally(unix),
    others: tally(others).map(({ role, ...rest }) => ({ role, ...rest })),
    platformProxy: tally(platform),
    violations: tally(violations),
  };
}

/**
 * Thread roles from /proc snapshots: the extension host is the parent of the
 * supervisor process (its command names dist/supervisor.mjs); the
 * application is every descendant of the supervisor. `snapshot` lists
 * { pid, ppid, cmdline, tids } for the editor's process tree.
 */
export function rolesFrom(snapshot) {
  const roles = new Map();
  const supervisors = snapshot.filter((p) =>
    /\/dist\/supervisor\.mjs(?:\s|\0|$)/.test(p.cmdline),
  );
  const hosts = new Set(supervisors.map((p) => p.ppid));
  const application = new Set(supervisors.map((p) => p.pid));
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of snapshot)
      if (application.has(p.ppid) && !application.has(p.pid)) {
        application.add(p.pid);
        grew = true;
      }
  }
  for (const p of snapshot) {
    const role = hosts.has(p.pid)
      ? "extension-host"
      : application.has(p.pid)
        ? "application"
        : null;
    if (role) for (const tid of [p.pid, ...p.tids]) roles.set(tid, role);
  }
  return {
    roles,
    extensionHosts: [...hosts],
    supervisors: supervisors.map((p) => p.pid),
    application: [...application],
  };
}

/** Merges role maps from several snapshots (threads come and go). */
export function mergeRoles(maps) {
  const merged = new Map();
  for (const map of maps)
    for (const [tid, role] of map) if (!merged.has(tid)) merged.set(tid, role);
  return merged;
}

// File access during refusal invocations (plan: Restricted/virtual runs add
// openat, newfstatat, readlink and readlinkat tracing, bracketed by the
// driver's timestamps). Lines come from `strace -f -ttt`.
const FILE_CALL = /^(\d+) +(\d+\.\d+) +(\w+)\((.*)$/;

/**
 * With no disk workspace (virtual), the files only Setu-TS reads: built-in
 * extensions read their own package.json, so npm manifests are left out.
 */
const SETU_FILE =
  /(?:^|\/)(?:setu\.workspace\.json|setu\.config\.ts|main\.dev\.ts|deno\.jsonc?|deno\.lock|\.npmrc|bun\.lockb?)$/;

/** One event per traced file call that names a path. */
export function parseFileTrace(text) {
  const events = [];
  for (const line of text.split("\n")) {
    const match = FILE_CALL.exec(line);
    if (!match) continue;
    const path = /"((?:[^"\\]|\\.)*)"/.exec(match[4])?.[1];
    if (path === undefined) continue;
    events.push({
      tid: Number(match[1]),
      time: Number(match[2]),
      call: match[3],
      path,
    });
  }
  return events;
}

/**
 * Accesses inside [start, end]. The extension host also runs built-in
 * extensions (the npm extension probes package.json), so within it only
 * Setu-TS files count; in the workspace no process may touch an npm or
 * Setu-TS project file except those editor probes. With no disk workspace
 * (virtual), Setu-TS files anywhere count. Everything else is tallied.
 */
export function classifyFiles(
  events,
  { bracket: [start, end], workspace, roles },
) {
  const violations = [];
  const editor = new Map();
  for (const event of events) {
    if (event.time < start || event.time > end) continue;
    const role = roles.get(event.tid) ?? "editor";
    const inWorkspace =
      workspace !== null &&
      (event.path === workspace || event.path.startsWith(workspace + "/"));
    const relative = inWorkspace
      ? event.path.slice(workspace.length) || "/"
      : event.path;
    const setu = SETU_FILE.test(event.path);
    if ((inWorkspace || workspace === null) && setu)
      violations.push({
        role,
        reason: role === "extension-host" ? "workspace" : "project-file",
        call: event.call,
        path: relative,
      });
    else if (inWorkspace)
      editor.set(
        `${role}:${relative}`,
        (editor.get(`${role}:${relative}`) ?? 0) + 1,
      );
  }
  return {
    violations,
    editor: [...editor].map(([key, count]) => ({ path: key, count })),
  };
}

// Thread groups from the trace itself (review F3): `clone`, `clone3`, `fork`
// and `vfork` lines say which new task is a thread of its caller's process
// (CLONE_THREAD) and which is a new process, so a thread that exits before any
// /proc snapshot is still attributed to its process.
const SPAWN = /^(\d+) +(?:<\.\.\. )?(clone3?|v?fork)(?: resumed>)?(.*)$/;

/** tid → thread-group id, and process → parent process, from a trace. */
export function threadGroups(text) {
  const tgid = new Map();
  const parent = new Map();
  const pending = new Map();
  const execs = new Map();
  const pendingExec = new Map();
  // Every map records the calling thread as it appears in the trace; groups
  // are resolved through the creating threads after the whole trace is read,
  // because a thread's own clone record can come after its first child's.
  for (const line of text.split("\n")) {
    // Which program each process ran (review R4): a successful execve,
    // possibly split into unfinished and resumed halves.
    const exec = EXEC.exec(line);
    if (exec) {
      const [, tidText, path, rest] = exec;
      const tid = Number(tidText);
      if (rest.includes("<unfinished ...>")) pendingExec.set(tid, path);
      else if (/= 0\s*$/.test(rest)) execs.set(tid, path);
      continue;
    }
    const resumedExec = EXEC_RESUMED.exec(line);
    if (resumedExec) {
      const tid = Number(resumedExec[1]);
      if (/= 0\s*$/.test(resumedExec[2]) && pendingExec.has(tid))
        execs.set(tid, pendingExec.get(tid));
      pendingExec.delete(tid);
      continue;
    }
    const match = SPAWN.exec(line);
    if (!match) continue;
    const [, tidText, call, rest] = match;
    const tid = Number(tidText);
    const unfinished = rest.includes("<unfinished ...>");
    const resumed = line.includes("resumed>");
    const flags = resumed
      ? pending.get(tid)
      : /CLONE_THREAD/.test(rest)
        ? "thread"
        : "process";
    if (unfinished) {
      pending.set(tid, flags);
      continue;
    }
    pending.delete(tid);
    const child = Number(/= (\d+)\s*$/.exec(rest)?.[1] ?? NaN);
    if (!Number.isInteger(child) || child <= 0) continue;
    if (flags === "thread" && call !== "fork" && call !== "vfork")
      tgid.set(child, tid);
    else parent.set(child, tid);
  }
  const group = (tid) => {
    let at = tid;
    for (let hops = 0; tgid.has(at) && hops < 64; hops++) at = tgid.get(at);
    return at;
  };
  const resolve = (map, value) =>
    new Map([...map].map(([key, entry]) => [group(key), value(entry)]));
  return {
    tgid: new Map([...tgid.keys()].map((tid) => [tid, group(tid)])),
    parent: new Map([...parent].map(([child, by]) => [child, group(by)])),
    execs: resolve(execs, (path) => path),
  };
}

const EXEC = /^(\d+) +execve\("([^"]+)"(.*)$/;
const EXEC_RESUMED = /^(\d+) +<\.\.\. execve resumed>(.*)$/;

/** The product's own helper programs: runtime and npm version probes. */
export const PRODUCT_HELPERS = /\/(?:deno|node)$/;

/**
 * Roles for every traced task: threads of the extension host's process are
 * the host; the supervisors and every process below them, with their
 * threads, are the application.
 */
export function rolesFromTrace(groups, { extensionHost, supervisors }) {
  const roles = new Map();
  const group = (tid) => groups.tgid.get(tid) ?? tid;
  // A process the extension host started (not through a supervisor) that
  // runs deno or node is the product's helper, not editor tooling (R4).
  const helper = (pid) => {
    if (!PRODUCT_HELPERS.test(groups.execs?.get(pid) ?? "")) return false;
    for (
      let at = groups.parent.get(pid), hops = 0;
      at !== undefined && hops < 64;
      at = groups.parent.get(at), hops++
    ) {
      if (supervisors.includes(at)) return false;
      if (at === extensionHost) return true;
    }
    return false;
  };
  const below = (pid) => {
    for (
      let at = pid, hops = 0;
      at !== undefined && hops < 64;
      at = groups.parent.get(at), hops++
    )
      if (supervisors.includes(at)) return true;
    return false;
  };
  const tasks = new Set([
    ...groups.tgid.keys(),
    ...groups.tgid.values(),
    ...groups.parent.keys(),
    extensionHost,
    ...supervisors,
  ]);
  for (const tid of tasks) {
    if (tid === undefined || tid === null) continue;
    const process = group(tid);
    if (process === extensionHost || helper(process))
      roles.set(tid, "extension-host");
    else if (below(process)) roles.set(tid, "application");
  }
  return roles;
}
