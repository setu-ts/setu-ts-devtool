import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  mergeRoles,
  parseTrace,
  rolesFrom,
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
