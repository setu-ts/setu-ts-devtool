import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  mergeRoles,
  parseTrace,
  rolesFrom,
  rolesFromTrace,
  threadGroups,
} from "../../scripts/release/audit-network.mjs";

// Lines in the shapes `strace -f -yy` printed for Code OSS 1.138.0.
const TRACE = [
  '100 connect(23<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(49191), sin_addr=inet_addr("127.0.0.1")}, 16) = -1 EINPROGRESS (Operation now in progress)',
  '100 connect(24<TCP:[2]>, {sa_family=AF_INET, sin_port=htons(49191), sin_addr=inet_addr("127.0.0.1")}, 16 <unfinished ...>',
  "100 <... connect resumed>) = 0",
  '101 connect(25<UNIX:[3]>, {sa_family=AF_UNIX, sun_path="/run/user/1000/bus"}, 110) = 0',
  '200 connect(26<UDPv6:[4]>, {sa_family=AF_INET6, sin6_port=htons(443), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "2001:4860:4860::8888", &sin6_addr), sin6_scope_id=0}, 28) = 0',
  '200 sendto(27<UDP:[5]>, "x", 1, MSG_NOSIGNAL, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("1.1.1.1")}, 16) = 1',
  "201 sendmsg(28<NETLINK:[6]>, {msg_name={sa_family=AF_NETLINK, nl_pid=0, nl_groups=00000000}, msg_namelen=12}, 0) = 20",
  '202 connect(29<UNIX:[7]>, {sa_family=AF_UNIX, sun_path=@"abstract\\"name"}, 20) = 0',
  '203 sendto(30<UDP:[8]>, "x", 1, 0, NULL, 0) = 1',
  "not a trace line",
  "",
].join("\n");

test("trace lines yield one event per destination-naming call", () => {
  assert.deepEqual(parseTrace(TRACE), [
    {
      tid: 100,
      call: "connect",
      family: "inet",
      address: "127.0.0.1",
      port: 49191,
    },
    {
      tid: 100,
      call: "connect",
      family: "inet",
      address: "127.0.0.1",
      port: 49191,
    },
    { tid: 101, call: "connect", family: "unix", path: "/run/user/1000/bus" },
    {
      tid: 200,
      call: "connect",
      family: "inet6",
      address: "2001:4860:4860::8888",
      port: 443,
    },
    { tid: 200, call: "sendto", family: "inet", address: "1.1.1.1", port: 53 },
    { tid: 201, call: "sendmsg", family: "af_netlink" },
    { tid: 202, call: "connect", family: "unix", path: '@abstract\\"name' },
  ]);
});

const host = (tid, event) => ({ tid, call: "connect", ...event });
const roles = new Map([
  [100, "extension-host"],
  [101, "extension-host"],
  [300, "application"],
]);

test("the extension host may reach only the diagnostics port", () => {
  const result = classify(
    [
      host(100, { family: "inet", address: "127.0.0.1", port: 49191 }),
      host(100, { family: "inet", address: "127.0.0.1", port: 49191 }),
      host(101, { family: "unix", path: "/run/user/1000/bus" }),
      host(101, { family: "af_netlink" }),
    ],
    { roles, diagnosticsPort: 49191 },
  );
  assert.deepEqual(result.extensionHost, [
    {
      call: "connect",
      family: "inet",
      address: "127.0.0.1",
      port: 49191,
      count: 2,
    },
  ]);
  assert.deepEqual(result.unix, [
    { call: "connect", family: "unix", path: "/run/user/1000/bus", count: 1 },
  ]);
  assert.deepEqual(result.others, [
    { role: "extension-host", call: "connect", family: "af_netlink", count: 1 },
  ]);
  assert.deepEqual(result.violations, []);
});

test("DNS, IPv6, remote and other loopback ports from the extension host are violations", () => {
  const { violations } = classify(
    [
      host(100, {
        family: "unix",
        path: "/run/systemd/resolve/io.systemd.Resolve",
      }),
      host(100, { family: "unix", path: "/var/run/nscd/socket" }),
      host(100, { family: "inet6", address: "::1", port: 49191 }),
      host(100, { family: "inet", address: "10.0.0.1", port: 443 }),
      host(100, { family: "inet", address: "127.0.0.1", port: 3000 }),
    ],
    { roles, diagnosticsPort: 49191 },
  );
  assert.deepEqual(
    violations.map(({ reason }) => reason),
    ["dns", "dns", "ipv6", "remote", "loopback-port"],
  );
});

test("canaries fail for everyone; the proxy fails only for the product", () => {
  const result = classify(
    [
      host(500, { family: "inet", address: "127.0.0.1", port: 7001 }),
      host(500, { family: "inet", address: "127.0.0.1", port: 7002 }),
      host(300, { family: "inet", address: "127.0.0.1", port: 7002 }),
      host(100, { family: "inet", address: "127.0.0.1", port: 7002 }),
      host(500, { family: "inet", address: "8.8.8.8", port: 443 }),
      host(500, { family: "unix", path: "/run/systemd/resolve/x" }),
    ],
    {
      roles,
      diagnosticsPort: 49191,
      canaries: [7001],
      productCanaries: [7002],
    },
  );
  assert.deepEqual(
    result.violations.map(({ role, reason }) => `${role}:${reason}`),
    ["editor:canary", "application:proxy", "extension-host:proxy"],
  );
  assert.deepEqual(result.platformProxy, [
    {
      role: "editor",
      call: "connect",
      family: "inet",
      address: "127.0.0.1",
      port: 7002,
      count: 1,
    },
  ]);
  // The editor platform's own traffic is recorded, not gated.
  assert.deepEqual(
    result.others.map(({ role, address }) => `${role}:${address}`),
    ["editor:8.8.8.8"],
  );
  assert.equal(result.unix.length, 1);
});

test("roles come from the supervisor: its parent is the host, its tree the application", () => {
  const snapshot = [
    {
      pid: 10,
      ppid: 1,
      cmdline: "/usr/lib/electron42/electron --type=utility",
      tids: [10, 11, 12],
    },
    {
      pid: 20,
      ppid: 10,
      cmdline: "/usr/bin/node /x/dist/supervisor.mjs",
      tids: [20],
    },
    { pid: 21, ppid: 20, cmdline: "deno run main.dev.ts", tids: [21, 22] },
    { pid: 22, ppid: 21, cmdline: "deno worker", tids: [23] },
    {
      pid: 30,
      ppid: 1,
      cmdline: "/usr/lib/electron42/electron --type=renderer",
      tids: [30],
    },
  ];
  const { roles: found, extensionHosts, application } = rolesFrom(snapshot);
  assert.deepEqual(extensionHosts, [10]);
  assert.deepEqual(application.sort(), [20, 21, 22]);
  assert.equal(found.get(11), "extension-host");
  assert.equal(found.get(23), "application");
  assert.equal(found.get(30), undefined);
  assert.equal(rolesFrom([]).roles.size, 0);
  assert.deepEqual(rolesFrom(snapshot).supervisors, [20]);
});

test("a thread whose first child is traced before its own clone joins its creator's process", () => {
  // The host thread 1's clone of thread 2 is interrupted; thread 2 creates
  // thread 3 before the resumed half names it. Thread 3 is in no snapshot.
  const groups = threadGroups(
    [
      "1 clone3({flags=CLONE_VM|CLONE_THREAD}, 88 <unfinished ...>",
      "2 clone3({flags=CLONE_VM|CLONE_THREAD}, 88) = 3",
      "1 <... clone3 resumed>) = 2",
      "3 clone(child_stack=NULL, flags=SIGCHLD) = 4",
      '4 execve("/usr/bin/deno", ["deno"], 0x0 /* 1 var */) = 0',
    ].join("\n"),
  );
  assert.equal(groups.tgid.get(3), 1);
  assert.equal(groups.parent.get(4), 1);
  const roles = rolesFromTrace(groups, { extensionHost: 1, supervisors: [] });
  assert.equal(roles.get(3), "extension-host");
  assert.equal(roles.get(4), "extension-host");
  const traffic = classify(
    [{ tid: 3, family: "inet", address: "203.0.113.7", port: 443 }],
    { roles, diagnosticsPort: 9 },
  );
  assert.equal(traffic.violations.length, 1);
  assert.equal(traffic.violations[0].reason, "remote");
});

test("thread groups and parents come from the trace's spawn calls", () => {
  const groups = threadGroups(
    [
      // A host thread spawned and gone before any snapshot.
      "10 clone3({flags=CLONE_VM|CLONE_FS|CLONE_THREAD|CLONE_SIGHAND, exit_signal=0}, 88) = 13",
      // The supervisor's child process, then a thread of that thread's process.
      "20 clone(child_stack=NULL, flags=CLONE_CHILD_SETTID|SIGCHLD) = 21",
      "21 clone3({flags=CLONE_VM|CLONE_THREAD}, 88) = 24",
      "24 clone3({flags=CLONE_VM|CLONE_THREAD}, 88) = 25",
      // Interrupted calls resume with the flags of their first half.
      "21 clone3({flags=CLONE_VM|CLONE_THREAD}, 88 <unfinished ...>",
      "21 <... clone3 resumed>) = 26",
      "20 vfork( <unfinished ...>",
      "20 <... vfork resumed>) = 27",
      "27 fork() = 28",
      // Failed spawns and other calls name no child.
      "21 clone3({flags=CLONE_VM}, 88) = -1 EAGAIN (Resource temporarily unavailable)",
      "21 connect(3, {sa_family=AF_UNIX}, 16) = 0",
    ].join("\n"),
  );
  assert.deepEqual(
    [...groups.tgid],
    [
      [13, 10],
      [24, 21],
      [25, 21],
      [26, 21],
    ],
  );
  assert.deepEqual(
    [...groups.parent],
    [
      [21, 20],
      [27, 20],
      [28, 27],
    ],
  );
  const roles = rolesFromTrace(groups, {
    extensionHost: 10,
    supervisors: [20],
  });
  assert.equal(roles.get(13), "extension-host");
  assert.equal(roles.get(10), "extension-host");
  for (const tid of [20, 21, 24, 25, 26, 27, 28])
    assert.equal(roles.get(tid), "application", `task ${tid}`);
  // Without an identified host or supervisor nothing is attributed.
  assert.equal(
    rolesFromTrace(groups, { extensionHost: undefined, supervisors: [] }).size,
    0,
  );
  // A parent cycle cannot hang the walk; only the named roles are attributed.
  const cycle = {
    tgid: new Map(),
    parent: new Map([
      [1, 2],
      [2, 1],
    ]),
  };
  assert.deepEqual(
    [...rolesFromTrace(cycle, { extensionHost: 9, supervisors: [5] })],
    [
      [9, "extension-host"],
      [5, "application"],
    ],
  );
});

test("role maps merge across snapshots, first role kept", () => {
  const merged = mergeRoles([
    new Map([[1, "extension-host"]]),
    new Map([
      [1, "application"],
      [2, "application"],
    ]),
  ]);
  assert.deepEqual(
    [...merged],
    [
      [1, "extension-host"],
      [2, "application"],
    ],
  );
});

import {
  classifyFiles,
  parseFileTrace,
} from "../../scripts/release/audit-network.mjs";

const FILES = [
  '10 100.000000 openat(AT_FDCWD, "/ws/deno.json", O_RDONLY) = 3',
  '10 101.500000 statx(AT_FDCWD, "/ws/src", AT_STATX_SYNC_AS_STAT, STATX_ALL, 0x7ff) = 0',
  '20 101.600000 statx(AT_FDCWD, "/ws/.vscode/settings.json", 0, 0, 0x1) = -1 ENOENT',
  '20 101.700000 openat(AT_FDCWD, "/ws/setu.workspace.json", O_RDONLY) = 3',
  '20 101.800000 openat(AT_FDCWD, "/usr/lib/code/extensions/git/package.json", O_RDONLY) = 3',
  '20 101.900000 openat(AT_FDCWD, "/elsewhere/main.dev.ts", O_RDONLY) = 3',
  '20 102.000000 readlink("/ws", 0x1, 4096) = -1 EINVAL',
  "20 102.100000 close(3) = 0",
  "garbage",
].join("\n");

test("file trace lines yield time-stamped path events", () => {
  const events = parseFileTrace(FILES);
  assert.equal(events.length, 7);
  assert.deepEqual(events[0], {
    tid: 10,
    time: 100,
    call: "openat",
    path: "/ws/deno.json",
  });
});

test("in the bracket no process may touch a Setu-TS file; built-in probes are tallied", () => {
  const roles = new Map([[10, "extension-host"]]);
  const events = parseFileTrace(FILES);
  const result = classifyFiles(events, {
    bracket: [100, 103],
    workspace: "/ws",
    roles,
  });
  assert.deepEqual(
    result.violations.map(
      ({ role, reason, path }) => `${role}:${reason}:${path}`,
    ),
    [
      "extension-host:workspace:/deno.json",
      "editor:project-file:/setu.workspace.json",
    ],
  );
  assert.deepEqual(result.editor, [
    { path: "extension-host:/src", count: 1 },
    { path: "editor:/.vscode/settings.json", count: 1 },
    { path: "editor:/", count: 1 },
  ]);
  // Without a disk workspace, Setu-TS files anywhere count.
  const virtual = classifyFiles(events, {
    bracket: [101, 103],
    workspace: null,
    roles,
  });
  assert.deepEqual(
    virtual.violations.map(({ path }) => path),
    ["/ws/setu.workspace.json", "/elsewhere/main.dev.ts"],
  );
  assert.deepEqual(
    classifyFiles(events, { bracket: [0, 1], workspace: "/ws", roles })
      .violations,
    [],
  );
});

test("the product's helper programs are the product's, editor tooling is not", () => {
  const groups = threadGroups(
    [
      // The extension host (10) spawns a deno version probe, an npm probe
      // (node), git and the JSON language server (electron).
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 31",
      '31 execve("/usr/bin/deno", ["deno", "--version"], 0x1 /* 3 vars */) = 0',
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 32",
      '32 execve("/usr/local/bin/node", ["node", "npm-cli.js"], 0x1 /* 3 vars */ <unfinished ...>',
      "32 <... execve resumed>) = 0",
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 33",
      '33 execve("/usr/bin/git", ["git", "status"], 0x1 /* 3 vars */) = 0',
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 34",
      '34 execve("/usr/lib/electron42/electron", ["electron", "jsonServerMain"], 0x1 /* 3 vars */) = 0',
      // A PATH search's failed attempts name no program.
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 35",
      '35 execve("/home/u/bin/deno", ["deno"], 0x1 /* 3 vars */) = -1 ENOENT (No such file or directory)',
      '35 execve("/usr/bin/git", ["git"], 0x1 /* 3 vars */) = 0',
      // An interrupted exec that failed names none either.
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 36",
      '36 execve("/usr/bin/deno", ["deno"], 0x1 /* 3 vars */ <unfinished ...>',
      "36 <... execve resumed>) = -1 EACCES (Permission denied)",
      // The application's deno, under the supervisor (20), stays application.
      "10 clone(child_stack=NULL, flags=SIGCHLD) = 20",
      "20 clone(child_stack=NULL, flags=SIGCHLD) = 21",
      '21 execve("/usr/bin/deno", ["deno", "task", "dev"], 0x1 /* 9 vars */) = 0',
      // A deno outside the extension host's tree is not the product's.
      "99 clone(child_stack=NULL, flags=SIGCHLD) = 98",
      '98 execve("/usr/bin/deno", ["deno"], 0x1 /* 3 vars */) = 0',
    ].join("\n"),
  );
  assert.equal(groups.execs.get(31), "/usr/bin/deno");
  assert.equal(groups.execs.get(32), "/usr/local/bin/node");
  assert.equal(groups.execs.get(35), "/usr/bin/git");
  assert.equal(groups.execs.has(36), false);
  const roles = rolesFromTrace(groups, {
    extensionHost: 10,
    supervisors: [20],
  });
  assert.equal(roles.get(31), "extension-host");
  assert.equal(roles.get(32), "extension-host");
  for (const pid of [33, 34, 35, 36, 98])
    assert.equal(roles.get(pid), undefined, `task ${pid}`);
  assert.equal(roles.get(21), "application");
  // A trace without execs (an older trace format) attributes no helper.
  const plain = rolesFromTrace(
    { tgid: groups.tgid, parent: groups.parent },
    { extensionHost: 10, supervisors: [20] },
  );
  assert.equal(plain.get(31), undefined);
});
