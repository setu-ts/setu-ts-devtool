# Framework compatibility and contract register

Source baseline: Setu-TS commit
[`42057574883ae335caa0d75ca0a4c43b411a4495`](https://github.com/setu-ts/setu-ts/commit/42057574883ae335caa0d75ca0a4c43b411a4495),
the framework `v0.14.1` release commit (2026-12-24), moved during D04 before
its release. D04 first pinned `v0.12.0` (`5b5d0d0f`). D06 pinned `v0.11.0` (`446d9472`), the first release with M126
(setu-ts#521), after building against its `develop` merge (`4e26f834`). D03b qualified the `v0.10.0` release commit
`d7a04734`; `26aebd0e` (2026-09-27) qualified D01–D03. The pin is an
integration reference, not a minimum supported release; manifest versions and
`@since` comments do not establish availability.

**Publication.** `@setu-ts/diagnostics-plugin` first published in `v0.8.0`
(JSR, 2026-10-03). Since `v0.9.0` the framework publishes to npm only. The core
DTOs below are unchanged since `26aebd0e` apart from formatting. Between
`v0.10.0` and `v0.11.0`, M126 adds the Node listener and the CLI's Node
`--devtool` arm, and the generated development entry becomes runtime-neutral
for Deno too (`runtime.env`, `runtime.exit`). Between `4e26f834` and the
release, the only change on the diagnostics surface is `redis` (node-redis,
M117) added to the trace instrumentation vocabulary; the bundled client at the
pin accepts it, and the devtool keeps no list of its own. The development entry,
the workspace runner and the npm script are unchanged.

**`v0.12.0`.** Measured against `v0.11.0` and the published `cli@0.12.0`
(2026-11-11):

- `setu.workspace.json` is **version 2**: `broker`/`brokerUrl` replace
  `transport`/`transportUrl`, and members may carry `inspectPort`, `vitePort`,
  `rpc` and `devBasePort`. Discovery accepts versions 1 and 2, ignores the bus
  fields as before, and validates `inspectPort`/`vitePort` as ports that must not
  collide with any application or diagnostics port.
- Node sibling scripts (`start:dev`, `start`, `start:debug`) gain
  `--import ./instrumentation.mjs` and `--env-file-if-exists=.env`; the Node
  `dev` script stays `tsx main.dev.ts`. The Deno `dev` task of every template that
  writes a dotenv (`rest` and `microservice` in either style, and
  `class-based`; `devtool enable` on such a project too) gains
  `--env-file=.env`; the minimal project's does not, and `full-stack` refuses
  `--devtool`. Node and Deno load a dotenv
  value only for a variable the environment leaves undefined, so the session pair
  cannot be replaced, but `NODE_OPTIONS` was undefined under the fixed npm
  environment; the supervisor now defines it as empty for Node launches.
- `setu devtool enable` formats a Node entry with the project's own Prettier
  settings (`printWidth` 100), so it differs from `setu new --devtool`'s
  rendering in one wrapped line. Both are what a user's project holds, so the
  Node catalog carries both renderings, standalone and member (D06 carried only
  the `new` rendering, and would have refused every enabled Node project). The
  catalog no longer seeds a Deno task from the source-only
  `devtoolTasks(FUNCTIONAL_MODULE_MANIFEST)`: no 0.12.0 scaffold writes it,
  because every dotenv template adds `--env-file`. The published preparation
  checks this by scaffolding every template and style on both runtimes, enabled
  both ways, standalone and as a workspace member, and requires the result to
  equal the source-pin catalog.
- The development entry wraps startup in a `boot()` that reports a failure and
  exits; it still reads only the session ID and key. The workspace runner's
  readiness probe gains a 1 s timeout. The Node listener evicts idle untrusted
  sockets before trusted ones. The trace protocol, collector, client and the
  locked `hono`/`tsx`/Prettier versions are otherwise unchanged.

**`v0.14.1`.** Measured against `v0.12.0` and the published `cli@0.14.1`
(2026-12-24). The wire protocol, core DTOs, connector routes and workspace
runners are unchanged. The launch is not:

- The development entry installs its stop handling before `start()`, answers a
  cancelled start, passes `drainTimeoutMs: 10_000` and removes
  `SETU_DEVTOOL_SESSION_KEY` from its environment before the application reads
  it. A Node entry also prints the application's address. `setu new --devtool`
  and `setu devtool enable` now write the same Node entry.
- The Node `dev` script was `tsx main.dev.ts`; it now adds
  `--import ./instrumentation.mjs` and `--env-file-if-exists=.env`. The selected
  application therefore loads its dotenv and the project's telemetry preload,
  as its siblings already did. The fixed `NODE_OPTIONS=""` covers it too.
- A Deno member's `start` task is `NODE_ENV=production deno run …`, so a
  sibling's task no longer follows from `dev`. The catalog lists `start` tasks
  separately (`siblingTasks`), read from a member of each template.
- A dotenv path is part of each script (`--dotenv config/dev.env`), and
  `setu devtool enable` writes a Node `dev` script one flag per file
  `envFilePath` lists. Preflight reads each path by the CLI's own rule
  (relative, plain segments, not `*.example`) and compares the rest exactly;
  repeated flags are accepted in the Node `dev` script only.
- `setu devtool enable` does not replace a `dev` script or `check` task an
  earlier CLI wrote: it prints the line to use. A refused launch therefore
  names the file and points there.
- The CLI depends on `@setu-ts/secrets-plugin`, which joins the release set,
  and on `smol-toml`. A Deno project's import map also names
  `npm:@setu-ts/cli` itself. `--env-file` was renamed `--dotenv`.
- `token-confined`, `discarded` and the `pg`, `mysql2` and `mongodb` trace kinds
  are added to observation families the devtool does not read.

This register replaces the earlier M98 proposal baseline. It records observed
implementation behavior and extension requirements. D02 now has
[local end-to-end evidence](d02-validation.md); released-package and VSIX
compatibility are still unqualified.

The [architecture](architecture.md) turns these contracts into extension design
decisions; the [security model](security.md) tracks their required acceptance
evidence. Neither document changes the framework contracts recorded here.

## Source register

Links are pinned to the inspected revision. Consume package entrypoint exports,
the documented wire protocol, and generated-project contracts. Do not import
private framework modules into the extension.

| Source                                                                                                                                                                                                                                                                                                                      | Implemented surface                                                   | Consumer                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------- |
| [Common diagnostics types](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/common/src/services/diagnostics.ts) and [application interface](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/common/src/plugin.ts)                        | Optional `IApplication.diagnostics`, snapshot and cursor-based reader | D02 adapter, D03 views    |
| [Kernel collector](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/kernel/src/diagnostics/collector.ts) and [projection rules](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/kernel/src/diagnostics/projection.ts)                    | Opt-in collection, exact label approvals, bounded topology/events     | D03 interpretation        |
| [Connector exports](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/diagnostics-plugin/src/index.ts) and [interfaces](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/diagnostics-plugin/src/interfaces/index.ts)                       | Plugin and injected native client                                     | D02 launch/client adapter |
| [Client implementation](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/diagnostics-plugin/src/client/client.ts) and [protocol validation](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/diagnostics-plugin/src/protocol/protocol.ts) | Authenticated, serialized reads; limitations below                    | D02 connection policy     |
| [Protocol v1](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/docs/diagnostics-protocol.md) and [plugin lifecycle](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/diagnostics-plugin/src/plugin/diagnostics-plugin.ts)                          | Signed loopback HTTP, finite sessions, teardown                       | D02 trust boundary        |
| [Development entry](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/cli/src/devtool/dev-entry.ts) and [enable planner](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/cli/src/devtool/planner.ts)                                      | M98c `main.dev.ts`, `dev` task and credential reads                   | D02 preflight/launch      |
| [Workspace manifest](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/cli/src/workspace/manifest.ts) and [development runner](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/packages/cli/src/workspace/dev-runner.ts)                           | Member `devtoolPort`, selection and credential isolation              | D01 discovery, D02 launch |

## M98a: data and interpretation

Collection requires explicit kernel configuration; enabling collection does not
open a listener. `IApplication.diagnostics` is optional. Its reader exposes
synchronous `snapshot()` and `read(after, limit?)`; the network client exposes
asynchronous equivalents.

| Projection | Fields relevant to the extension                                                                                                                       | Meaning                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Snapshot   | `version: 1`, `instanceId`, `state`, `failureCode`, `nodes`, `edges`, `truncated`, `droppedEvents`                                                     | Bounded composition and lifecycle state; instance can be null before initialization                     |
| Node       | `id`, `kind`, optional `label`, `version`, `method`, `priority`, `position`, `registered`                                                              | Kinds: plugin, capability, route, middleware; positions are one-based                                   |
| Edge       | `from`, `to`, `kind`                                                                                                                                   | `provides`, `requires`, `optional`, `consumes` describe declarations; `owns` records observed ownership |
| Event      | `sequence`, `operationId`, `parentOperationId`, `kind`, `stage`, `nodeId`, `outcome`, `atMs`, `durationMs`, optional `statusCode`, `traceId`, `spanId` | Completion records; nullable fields follow common types                                                 |
| Batch      | `version: 1`, `instanceId`, `events`, `next`, `lost`, `closed`                                                                                         | Cursor advancement, discarded/evicted-event gaps and reader closure                                     |

Use exported common unions for stages and outcomes. Snapshot states are
`created`, `starting`, `running`, `failed`, `stopping`, `closed`; failure codes
are nullable `startup-failed` or `shutdown-failed`. Event kinds are `lifecycle`,
`request`, `middleware`, `handler`.

- IDs such as `p1`, `r1` and `op1` are opaque and instance-local. Never
  correlate across launches. Capability `registered` does not mean ready,
  healthy or instantiated; declarations do not prove runtime calls. This is not
  a complete class-level dependency-injection graph.
- Labels require exact application-side approval per
  plugin/capability/route/middleware family. Each family accepts at most 256
  entries, each at most 160 UTF-8 bytes without control characters. Empty
  approvals suppress names and route patterns. Valid bounded plugin versions are
  still emitted independently of name approval; label-free does not mean
  metadata-free.
- `atMs` is the operation's start offset from runtime initialization;
  `durationMs` is inclusive elapsed time. Events arrive in completion order, so
  parents may follow children. Null timing is valid early in startup. Do not sum
  nested durations as exclusive CPU time. HTTP response timing does not measure
  completion of a streamed response body.
- `read` accepts a non-negative safe-integer cursor and a limit of 1–128,
  default 128. A zero cursor starts from retained history. `next` is the last
  returned sequence, or the requested cursor when nothing is returned. `lost`
  counts sequence gaps from eviction or failed-start discards; snapshot `droppedEvents` counts events rejected
  before ring insertion. Display them separately. A cursor beyond an open
  collector's sequence is invalid. After teardown, a closed reader instead
  returns an empty batch preserving the requested cursor. Reset the extension
  cursor only for an explicitly new session.
- Limits are 1,024 retained events, 1,024 bytes per event, 1,024 nodes, 4,096
  edges and 256 KiB of compact snapshot JSON. Truncation and loss are expected
  under load. Extension retention needs separate bounds.
- Startup failure and final shutdown clear collector buffers. The connector
  starts during bootstrap; failed-startup history is not guaranteed retrievable.
  An open connector socket does not prove the application finished starting.
- HTTP pipeline observations do not describe WebSocket frames, gRPC handler
  internals, queue workers or arbitrary service calls. Optional trace
  identifiers do not constitute a general span feed.
- Kernel reader and public core client results are deeply frozen at this pin.
  The client validates exact wire shapes and binds response headers and bodies
  to the authenticated paired instance before returning them.

## M98b: connection and session contract

`@setu-ts/diagnostics-plugin` exports `DiagnosticsPlugin`,
`createDiagnosticsClient`, and the types `DiagnosticsPluginOptions`,
`IDiagnosticsPlugin`, `DiagnosticsClientOptions`, `IDiagnosticsClient`. Internal
error constants and protocol validators are not public exports.

The plugin requires `enabled: true`, a loopback port from 1024–65535, a
32-character lowercase hex session ID, and a 32-byte `Uint8Array` key. It also
requires kernel diagnostics and the runtime's local diagnostics listener
capability. Its optional `ttlMs` defaults to 900,000 ms and cannot exceed
3,600,000 ms. Optional `maxSessionLifetimeMs` (M98o) opts into renewal; it must
be at least `ttlMs` and at most 43,200,000 ms of awake time. Without it the
status body and expiry behave exactly as before M98o. It reads no environment variables itself. Application-side
`revoke()` closes the connector independently; stopping/closing the app also
revokes it.

The native client takes `endpoint`, `sessionId`, `sessionKey`, injected Web
Crypto `subtle`, `fetch`, and `timing` with `setTimeout`/`clearTimeout`. It
has the following core subset (D02 and D03b consume only these methods):

```typescript
interface IDiagnosticsClient {
  session(): Promise<DiagnosticsSessionLifetime>;
  renew(): Promise<DiagnosticsSessionLifetime>;
  snapshot(): Promise<DiagnosticsSnapshot>;
  read(after: number, limit?: number): Promise<DiagnosticsBatch>;
  close(): void;
}
```

The endpoint must be exactly `http://127.0.0.1:<port>` without credentials,
trailing slash, query or fragment. The extension uses four core signed GET
operations: `/v1/status`, `/v1/snapshot`, `/v1/events?after=N&limit=N` and
(D03b) `/v1/renew`; its transport refuses every other target. Requests with an
`Origin` header are rejected. Use the native extension host, never
browser/webview fetch. HMAC authenticates traffic; HTTP does not encrypt it or
make remote access supported. Use the helper rather than implementing another
signing protocol.

The helper pairs through status on first use, serializes requests, never reuses
a request sequence, refuses redirects, bounds response bodies to 256 KiB, and
applies a five-second abort deadline across response headers and body.
Successful responses are authenticated before JSON parsing. Request sequences
are independent of diagnostic event cursors.

### Session renewal (M98o)

`DiagnosticsSessionLifetime` is `{ expiresInMs, renewal }`, where `renewal` is
`{ maxRemainingMs }` or `null` when the application did not opt in.
`session()` is one signed status exchange; the first call pairs, and its
failure is terminal like any initial pairing failure. A later status whose
renewal support differs from the pairing status is refused. `renew()` throws
locally, sending nothing, when the paired status did not advertise renewal;
otherwise it sends `GET /v1/renew` and validates a signed four-field body
naming the paired instance. The server sets expiry to
`max(current, min(now + ttlMs, activation + maxSessionLifetimeMs))`: renewal
never revives or shortens a session, and stops extending it once
`expiresInMs` equals `maxRemainingMs`. Renewal failures are plain errors with no
typed code. The paired session's rate bucket (20 requests/second, burst 40) has
no total budget.

### Inspector additions at this revision

The helper also exposes `health()`, `configuration()`, `queues()`, `traces()`,
`authorization()`, `cache()`, `events()`, `scheduler()`, `realtime()`,
`storage()` and `outboundHttp()`. The status body's eleven-key `inspectors`
manifest advertises all of them as implemented. Legacy status resolves all addon
support to false, and the helper returns typed unsupported DTOs without probing
unsupported routes. The extension does not call these methods or expose their
data; P03 plans inspectors for them.

The [D02 audit](d02-contract-audit.md) preserves the earlier failing probes and
records requalification after framework PR #370. The identity, core validation
and freezing defects are resolved at this pin; generic errors and the remaining
lifecycle constraints below still apply.

### Integration constraints observed in the client

These are source observations, not new public framework guarantees or a
completed security audit.

| Observation                                                                                    | Required D02 treatment                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any failed initial status exchange makes the client terminal                                   | Validate a bounded startup strategy; never retry initial pairing with the same credentials, even through a newly constructed client. Fresh launch means fresh credentials                             |
| `session()`/`renew()` expose the authenticated lifetime, but there is no typed error-code API  | Derive a local deadline from the send time and `expiresInMs`; renew only while advertised and extendable; use fixed user messages; do not classify failures by private error strings                  |
| Non-200 responses become a generic connection failure before their signed error body is parsed | Do not claim the helper distinguishes expiry, revocation, rate limiting, authorization or network failures                                                                                            |
| Serialization uses an uncapped promise queue                                                   | Keep at most one outstanding extension read and schedule the next after completion; bound retention and avoid timer-created backlogs                                                                  |
| Core snapshot/batch validation enforces exact shapes and cursor invariants                     | Consume the public helper; own bounded allowlisted copies without private-validator imports                                                                                                           |
| Core snapshot/read results are now deeply frozen                                               | Keep independently owned frozen models for extension retention                                                                                                                                        |
| Initial status, subsequent response headers and core bodies are bound to the paired instance   | Retain signed adversarial regression cases and requalify when changing the pin                                                                                                                        |
| Key import is lazy and clears an internal copy, not the caller's original bytes                | Preserve supplied bytes until import has occurred; define launcher-owned buffer cleanup and release references on teardown. Do not promise erasure of environment strings or garbage-collected memory |
| `close()` aborts client reads but does not revoke the application connector                    | Stop the owned launch on disconnect/expiry and exercise complete child cleanup; client close alone is not server revocation                                                                           |

The generated entry uses the default 15-minute TTL and opts into renewal with
`maxSessionLifetimeMs: 28_800_000` (8 hours). The extension renews such a
session at half of its remaining window and re-arms its local deadline from
each renewal. Expired, revoked, capped or failed-renewal sessions require an
explicit relaunch; the extension never extends a session beyond the
application's maximum.

## M98c: scaffolding and launcher handoff

The implemented CLI supports:

```text
setu new <name> --devtool [--devtool-port N]
setu generate app <name> --devtool [--devtool-port N]
setu devtool enable [member] [--dir path] [--devtool-port N] [--dry-run]
```

These emit separate `main.dev.ts` and `dev` tasks while preserving the
production entry. Enabling existing projects checks conflicts and supports
dry-run; it does not guarantee atomic filesystem changes. It refuses unsupported
runtimes (Bun, Workers; Node too before M126), starter-composed templates, incompatible custom
factories, and older workspace runners without credential handoff. Compatible
plugin-list templates include `rest`, `microservice` and `none`. Existing
projects may need reviewed manual migration before enable succeeds; the
extension must not rewrite them automatically.

Generated composition uses the factory's **second** argument:

```typescript
const app = await createApp(undefined, {
  plugins: [diagnostics],
  diagnostics: {},
});
```

The first argument remains reserved for the existing environment/discovery
contract. Empty diagnostics options enable collection without approving labels.
The `dev` task derives from a compatible `start` task ending in `main.ts`,
substitutes `main.dev.ts`, and preserves permissions. Scaffolding does not
automatically restrict arbitrary existing application permissions.

### Credentials

| Variable                   | Required value                                               | Reader                                                                      |
| -------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `SETU_DEVTOOL_SESSION_ID`  | Fresh 16 random bytes encoded as 32 lowercase hex characters | Generated development entry and workspace runner                            |
| `SETU_DEVTOOL_SESSION_KEY` | Fresh 32 random bytes encoded as 64 lowercase hex characters | Development entry decodes to `Uint8Array(32)`; workspace runner forwards it |
| `SETU_DEVTOOL_MEMBER`      | Exact selected manifest member name                          | Workspace root runner; omit for standalone launch                           |

The entry reads the first two variables directly through **`Deno.env.get`**,
validates them and exits with a value-free message when missing/malformed. It
passes `maxSessionLifetimeMs: 28_800_000` to the plugin, and a composition probe
plugin makes it exit when `setu.config.ts` did not pass the devtool composition
through (M101f); that message names the CLI at the pin,
`npm:@setu-ts/cli@0.14.1`. An entry or workspace runner written by an earlier CLI
therefore differs from the catalog, and preflight refuses it as a stale
scaffold. It
never generates credentials, writes an env file, or prints their values. The
plugin itself remains explicitly configured. The launcher must generate
credentials with a cryptographic RNG and pass them only in the owned child
process environment, never in arguments, settings, files, terminal command
strings or webview messages.

Environment handoff exposes credentials to the selected application process and
its descendants. It does not isolate them from application code or privileged
local inspection. Generated code avoiding value output cannot guarantee that
arbitrary app logs omit secrets; inherited stdout/stderr is not a sanitized
diagnostics feed.

### Standalone versus workspace launch

For prepared standalone projects, run `deno task dev` in the project directory
with the fresh pair. The default scaffolded diagnostics port is **4919**,
embedded in `main.dev.ts`, with a CLI override available. There is no standalone
manifest `devtoolPort` to discover. D02 must define an explicit port/recipe
configuration and verify it against the prepared project; do not execute or
import TypeScript to discover a port, scan listeners, or assume every project
uses the default.

For workspaces, read bounded `setu.workspace.json` version 1 or 2. Older manifests
can omit `runtime` (the CLI defaults it to Deno). Member `devtoolPort` is
optional; absence means no recorded diagnostics enablement. It is not a fixed
offset from the application port. Allocation considers application and
diagnostics ports; bind availability remains a launch-time concern. Do not
display `transportUrl` or `brokerUrl`, which can contain credentials.

Launch root `deno task dev` with the pair and selected `SETU_DEVTOOL_MEMBER`.
The runner:

1. Validates that the selected member exists and has a `devtoolPort` before
   spawning children.
2. Starts **all workspace members**, respecting dependency readiness, not just
   the selected member.
3. Runs `deno task dev` for the selected member and `deno task start` for every
   sibling, even siblings that have diagnostics enabled in the manifest.
4. Forwards credentials and selector to the selected child only. It explicitly
   sets all three variables to empty strings for siblings because omission would
   allow inherited environment leakage.

Without a selector, the root runner performs ordinary startup without selecting
a diagnostics entry. Application readiness probes do not authenticate the
diagnostic endpoint. The connector's optional log banner is not a
machine-authenticated readiness API. D02 must disclose the full workspace launch
scope and own teardown of every process it starts. One inspected application
does not mean one launched application process.

## M126: Node applications (D06)

At this release the runtime binds the local diagnostics listener on Node with
plain `node:http`, keeping the request-target as sent; the connector suites and
the two-runtime conformance table run on both runtimes. The CLI's `--devtool`
on a Node project writes the same runtime-neutral `main.dev.ts` and a
`package.json` script `"dev": "tsx main.dev.ts"`, with `tsx` and
`@setu-ts/diagnostics-plugin` as development dependencies. The written entry is
the render formatted by the CLI with Prettier (the framework locks 3.9.10), and
it is Prettier-stable under the scaffold's own `.prettierrc.json`.

A Node workspace has `"runtime": "node"` in `setu.workspace.json`, a root
`package.json` with `"dev": "node scripts/dev.mjs"` and npm `workspaces`, and
members under `apps/<name>` with their own `package.json`. The runner starts the
selected member with `npm run dev` and every other member with
`npm run start:dev`. That is `tsx watch --import ./instrumentation.mjs
--env-file-if-exists=.env main.ts`, or the same flags before `dev.ts` for the
full-stack template. It sets the three session variables to empty strings for
siblings and detaches no child while a member is selected. It spawns the bare
name `npm`, so the launch `PATH` leads with the verified Node directory.

| Observation                                                                                                                                              | Devtool treatment                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm runs the script through a shell and reads `.npmrc`                                                                                                   | Fixed npm environment: no pre/post scripts, `/bin/sh`, `node_options` a single space, no update/fund/audit; inherited npm settings removed                 |
| An empty `npm_config_node_options` does not override a project `.npmrc` (measured, npm 11.19.1)                                                          | A single space, which does                                                                                                                                 |
| With that setting npm leaves `NODE_OPTIONS` undefined, so a sibling's `--env-file-if-exists=.env` could supply one (framework 0.12.0)                    | The supervisor defines `NODE_OPTIONS=""` for Node launches; the extension host still may not pass one                                                      |
| Process chain: npm → `tsx` CLI → application `node`, one group (`/bin/sh` execs the single command)                                                      | Existing supervisor group teardown; exercised with an externally killed npm                                                                                |
| `.npmrc` `workspace`/`workspaces` (directly or through another config file) selects which package's script runs                                          | `npm --no-workspaces run dev`; preflight refuses those keys and any key npm reads differently from its text                                                |
| `npm run` puts `node_modules/.bin` of every directory up to `/` ahead of the verified node on `PATH`; the chain looks up `node`, `npm` and `tsx` by name | Preflight requires an executable `node_modules/.bin/tsx` in the launch root and refuses a `node` or `npm` in `node_modules/.bin` of any directory above it |
| The devtool never installs packages                                                                                                                      | Preflight requires `node_modules/tsx` in the project or workspace root                                                                                     |
| Bun: no listener                                                                                                                                         | Discovery reports Bun projects and workspaces as unsupported                                                                                               |

Node is qualified on 24.22.1 with npm 11.19.1. The launcher accepts Node 24 from
24.22.1 with npm 11 from the same directory.

## Development before publication

D01 and local D02 integration can proceed before publication. Record the source
hash and resolve common, kernel, runtime, CLI and diagnostics-plugin
consistently to that revision through reviewed local mappings/artifacts. The CLI
emits version-based npm imports; running it from source does not automatically
make generated projects use local packages. Do not silently mix a local helper
with older registry packages or commit machine-specific paths.

The extension needs a reproducible npm-compatible delivery route for the helper and
dependencies. Public-source bundling and real Code OSS import/construction were
measured in the [D02 audit](d02-contract-audit.md). Real standalone/workspace
round trips now have [D02 evidence](d02-validation.md); published-package and
VSIX installation remain unverified. Publication is unnecessary for those local
experiments. D04's distributable preview needs pinned published
dependencies and repeatable installation evidence.

## Integration gates and evidence

| Gate                 | Required evidence                                                                                                                                                             | Owner                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Discovery/preflight  | Bounded v1 manifest parsing; absent `devtoolPort`, unsupported runtime, stale scaffold and standalone port mismatch exercised without executing project code during discovery | D01/D02                      |
| DTO mapping          | Compile against common exports; negative shape/version/bounds tests; verify public helper freezing and independently owned extension records                                  | D02                          |
| Helper delivery      | Local artifact provenance and real packaged extension-host import without Deno globals; repeat with pinned published packages                                                 | D02 locally; D04 for release |
| Instance binding     | Signed mismatched status/header/DTO instances rejected; retain the fixed helper contract with framework and devtool regression tests                                          | Framework + D02              |
| Credential handoff   | Real standalone/multi-member launches, fresh credentials, sibling isolation, no credential output/storage/webview transfer                                                    | D02 using M98c               |
| Startup pairing      | Bounded readiness strategy, terminal initial failure and fresh-launch recovery exercised against the actual helper                                                            | D02                          |
| Session lifecycle    | App exit, expiry, disconnect and activation disposal stop reads and owned processes; late responses cannot repopulate cleared state; renewal, cap and deadline stop exercised | D02; D03b for renewal        |
| Capture quality      | Truncation, ring loss, collector drops, late parents, null timing and closed reader represented honestly                                                                      | D03 implemented locally      |
| Compatibility matrix | Exact source/artifact versions, protocol, editor/host versions, OS and app runtime; local evidence distinct from released support                                             | D04                          |

Historical source-review validation on 2026-09-22 (previous reference): `deno test --allow-read --allow-env`
against `packages/diagnostics-plugin/test/unit/client.test.ts` and the CLI's
`devtool-planner.test.ts`, `devtool-refusals.test.ts`,
`devtool-manifest-merge.test.ts` passed: **12 tests, 83 steps, zero failures**.
These focused tests do not satisfy future editor integration, process-cleanup or
adversarial instance-binding gates.

## Framework capabilities outside D02

Raw service APIs remain inappropriate diagnostic feeds. M98d–g now provide
separate minimized contracts for several areas below; their existence does not
add inspectors to D02 or qualify a devtool integration:

| Raw service surface                    | Limitation of that raw surface                                        |
| -------------------------------------- | --------------------------------------------------------------------- |
| Router `listRoutes()`                  | Contains live handlers and schemas; use M98 route projections instead |
| Queue `add`/`process`/`addRecurring`   | No general job enumeration contract                                   |
| Health indicators                      | Execute app code and can return arbitrary `data`                      |
| Configuration `get`/`getOrThrow`/`has` | Expose values; no provenance-only API                                 |
| Authorization methods                  | Decisions without a diagnostic explanation contract                   |
| Telemetry span creation/active IDs     | Not a general span read feed                                          |

Source navigation, health UI and P02/P03 addons remain separate devtool designs
and security reviews. Use the current minimized framework contracts when their
feature plans start; M98a–g implementation does not authorize raw service access.

The [addon assessment](framework-addons.md) is the historical pre-M98d–g
assessment; its missing-contract findings must be refreshed before addon planning. In particular,
existing queue counters/depths and health deadlines are useful foundations; they
do not make job enumeration or raw health reports safe devtool feeds.
