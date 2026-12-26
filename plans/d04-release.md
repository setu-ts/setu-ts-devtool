# D04 — Free-preview release qualification

Status: released on 2026-12-25 as the GitHub pre-release
[`v0.0.1`](https://github.com/setu-ts/setu-ts-devtool/releases/tag/v0.0.1).
Version 0.0.2 repeated steps 5 and 6 with fixes to the panel (W1, W3, X1–X3,
Y2, Y4 and Y5): candidate `0cdf619d` passed every row, its independent review
found nothing blocking, and it was released on 2026-12-26 as
[`v0.0.2`](https://github.com/setu-ts/setu-ts-devtool/releases/tag/v0.0.2). Where this plan
names a `0.0.1` file, read the version in `package.json`.
Rebased 2026-11-05 onto framework `0.12.0` and the merged
D06 (Node applications); it was first written 2026-09-28 against `0.7.0` on JSR
and rebased 2026-10-29 onto `v0.10.0`. Facts marked _develop_ were read at
framework `develop` `703ef0c1` and re-checked on 2026-11-11 against the
`v0.12.0` release commit `5b5d0d0f`: they hold. Step 2 below found two things
the plan missed: workspace manifests are version 2, and the Deno `dev` task
catalog must be read from each template's scaffold. This is the single D04 implementation plan. It does not authorize
publication, a Marketplace listing, a framework change, a push, or a merge.

## Outcome and support claim

Produce one reproducible, audited VSIX for the existing free local preview and
evidence that separates exercised behavior from unavailable environments. The
installed extension retains D01–D03's workflow: trusted local discovery;
explicit native selection, Launch and authenticated pairing; bounded
graph/timeline inspection; literal filtering and selection; Clear; Stop;
reload/deactivation cleanup; and no account, analytics, capture persistence,
remote attachment, source inspection, application-output capture, or automatic
launch/restart.

The first support claim is **Linux x64 desktop Code OSS 1.138.0 and Cursor
3.33.38 (VS Code 1.147.0 base) in its editor window, with Workspace Trust on, local `file:` workspaces, and Setu-TS 0.14.1 applications on Deno 2.9.6
or on Node 24 (from 24.22.1) with npm 11 under `tsx`**, standalone or as a
workspace member. Bun projects, and a Setu-TS workspace nested inside another
npm workspace, are refused. Browser, remote/SSH/WSL/container/Codespaces,
virtual, untrusted and non-Linux contexts must refuse. Windows and macOS remain
unsupported; support can expand only after their own real
launch/process-cleanup matrices pass.

A source checkout, `.tmp/framework`, development-host load, unpacked extension,
mock editor, or locally bundled helper cannot close distributable
qualification. D02/D03 local evidence remains useful regression evidence only.

## Verified prerequisites and release set

D06 (merged as setu-ts-devtool#15) pinned the contract to the `v0.11.0` release
commit `446d94723cbb0a853dd303022d6c9896ac17bdcd`. D04's first commit moves the
pin to the `v0.12.0` release commit, regenerates the recipe catalog for both
runtimes and reruns the D02–D06 exercises on it (see "Framework 0.12.0 changes
that reach the launch"). On 2026-12-24 the maintainer moved the pin to the
`v0.14.1` release commit, before the release (see "Framework 0.14.1 changes that
reach the launch"). Since `v0.9.0` the framework publishes only to npm.
`@setu-ts/cli` declares `engines.node` `^22.23.4 || ^24.22.1 || >=26.12.1`
(_develop_); the framework's Deno lane pins Deno `2.9.6`.

| Component                     | Required release | D04 consumer                                                                          |
| ----------------------------- | ---------------- | ------------------------------------------------------------------------------------- |
| `@setu-ts/common`             | `0.14.1`         | Extension DTO types and diagnostics-client dependency                                 |
| `@setu-ts/diagnostics-plugin` | `0.14.1`         | Bundled public `createDiagnosticsClient`; also a fixture development dependency       |
| `@setu-ts/kernel`             | `0.14.1`         | Real standalone/workspace fixture application                                         |
| `@setu-ts/runtime`            | `0.14.1`         | Fixture runtime                                                                       |
| `@setu-ts/testing`            | `0.14.1`         | Listed in every generated project's dependencies                                      |
| `@setu-ts/secrets-plugin`     | `0.14.1`         | A dependency of the published CLI                                                     |
| `@setu-ts/cli`                | `0.14.1`         | Public `setu` bin generates the qualification fixtures                                |
| Node                          | `24.22.1`        | Runs the CLI, the extension host build and the inspected Node fixtures                |
| npm                           | `11.19.1`        | Bundled with that Node; runs the Node fixtures' `dev` script and installs their locks |
| `tsx`                         | `4.23.16`        | Node fixtures' TypeScript runner, the newest at the release set's publication         |
| Deno                          | `2.9.6`          | Inspected Deno application runtime                                                    |
| Code OSS                      | `1.138.0`        | Independently identified installed-extension host                                     |
| Cursor                        | `3.33.38`        | Independently identified installed-extension host (VS Code `1.147.0` base)            |

`scripts/framework-release.json` commits exactly those package names, versions,
the source commit and the Node, npm, tsx and Deno versions. `package-lock.json`
pins `@setu-ts/common` and `@setu-ts/diagnostics-plugin` from the npm registry
with their resolved URLs and integrity. The CLI is installed into its own
`.tmp/framework-published/cli` tree with `npm ci`, from
`scripts/release/cli/package.json` and its committed `package-lock.json` (which
the preparation script copies there first), so its full dependency graph is
pinned too.

Generated projects name the framework with caret ranges: Deno projects as
`npm:@setu-ts/<pkg>@^0.14.1` in the import map, Node projects as
`"@setu-ts/<pkg>": "^0.14.1"` in `package.json`. The preparation step rewrites
each to the exact `0.14.1` and freezes each fixture's own lock (below), so no
caret range, newest release or mixed local/published package is accepted. A
user's project keeps the caret range the CLI wrote; while `0.14.1` is the newest
`0.14.x` release, that range resolves to the qualified set.

The CLI's renderer helpers are internal. D04 does not import
`src/devtool/dev-entry.ts`, `src/workspace/dev-runner.ts` or any other
unpublished subpath. It runs only the published `setu` bin. The checked-in
fixture overlay adds only deterministic `/ready`, `/items`, hostile-label and
stress routes; the generated entry, tasks, scripts, runner and manifests stay
CLI output. The preparation audit rejects any generated framework dependency
that is not rewritten to an exact `0.14.1` specifier and verifies each fixture's
lock hash before launch.

## Framework 0.12.0 changes that reach the launch

Read at framework `develop` `703ef0c1` and measured on 2026-11-05 with Node
24.22.1, npm 11.19.1 and Deno 2.9.6 using standalone probe scripts (no framework
code). Re-checked against the `v0.12.0` tag before implementation.

| Change (M131a)                                                                                                                                                   | Measured effect                                                                                                                                                                                                                                                   | D04 consequence                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deno `dev` task gains `--env-file=.env` for templates that write a dotenv (rest, microservice, class-based)                                                      | Deno loads only variables the environment does not already define: the launch's session ID and key win, and so do the blank values siblings receive                                                                                                               | Catalog regenerated; no credential exposure. An exercise launches a fixture whose `.env` sets both session variables and proves pairing still succeeds                                                                                                                                                  |
| Node `start`, `start:dev`, `start:debug` gain `--import ./instrumentation.mjs` and `--env-file-if-exists=.env`; the devtool `dev` script stays `tsx main.dev.ts` | Same precedence for the session variables. But D06's fixed `npm_config_node_options=" "` leaves `NODE_OPTIONS` undefined in the script environment, so a `.env` `NODE_OPTIONS=--require …` preloads code into every sibling member (siblings hold no credentials) | The Node launch environment adds `NODE_OPTIONS=""` to D06's fixed npm settings, which all stay (including `npm_config_userconfig`, `npm_config_globalconfig` and `npm_config_logs_max`, with their assertions); `.env` cannot replace it and a project `.npmrc` `node-options` still cannot override it |
| `instrumentation.mjs` written into every Node project and member                                                                                                 | Project code, loaded by sibling scripts only; it registers an OpenTelemetry hook when the package is installed                                                                                                                                                    | Authorized by the launch confirmation like any project file; no preflight change                                                                                                                                                                                                                        |
| `hono` 4.13.14 → 4.13.16 in the framework lock (_develop_)                                                                                                       | None for the devtool                                                                                                                                                                                                                                              | `prepare-framework.mjs` reads it from the lock; Node fixtures follow                                                                                                                                                                                                                                    |
| Catalog renderings name `cli@0.12.0`                                                                                                                             | Entries and runners written by `cli@0.11.0` no longer match                                                                                                                                                                                                       | Preflight refuses them as stale; the README tells users to run `setu devtool enable` after upgrading                                                                                                                                                                                                    |

The generated entry still reads only `SETU_DEVTOOL_SESSION_ID` and
`SETU_DEVTOOL_SESSION_KEY`; `SETU_DEVTOOL_MEMBER` is read only by the workspace
runner, whose root script loads no dotenv. These are independent-review items
for the pin-move commit (`AGENTS.md`: credentials and process ownership).

## Framework 0.14.1 changes that reach the launch

Measured on 2026-12-24 against the `v0.14.1` tag and the published `cli@0.14.1`.
The details are in the
[contract register](../docs/framework-compatibility.md).

| Change                                                                                 | D04 consequence                                                                                                                         |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| New development entry; the Node one prints a `localhost` address                       | Catalog regenerated. The auditor sets aside those two exact printed statements; every other `localhost` address still fails             |
| Node `dev` loads `instrumentation.mjs` and the dotenv                                  | The selected application now reads its dotenv: pairing is exercised with a file that sets the session pair, and `NODE_OPTIONS=""` holds |
| Deno members' `start` gains `NODE_ENV=production`                                      | `siblingTasks` in the catalog, from scaffolds, in both preparations                                                                     |
| Dotenv paths are part of the scripts                                                   | Preflight accepts any path the CLI's rule accepts, and compares the rest exactly                                                        |
| `setu devtool enable` leaves an earlier `dev` script alone                             | A refused launch names the file that differs, or the port, and says what to run                                                         |
| The CLI depends on `@setu-ts/secrets-plugin`; Deno import maps name `npm:@setu-ts/cli` | Seven packages in the release set; the pinning step reads that key                                                                      |

## Work that can proceed and hard blockers

| Class                                  | Work                                                                                                                                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can start now                          | Deterministic staging/ZIP canonicalization, archive auditor, release-script unit tests, installed-host orchestration, fixture overlay, acceptance-ledger format, local D01–D03 regression lane |
| Blocked on the `v0.12.0` release       | The pin move and catalog regeneration, published preparation, release build, reproducibility proof, exact VSIX digest, installed launch/pairing and S17 helper-provenance evidence             |
| Available locally after implementation | Linux Code OSS installed trusted/restricted/virtual workflow, Linux crash/stress/egress exercises                                                                                              |
| Needs another installed product        | Cursor Linux matrix (installed 2026-12-03); a product reporting the Code OSS build counts once                                                                                                 |
| Optional, when an environment exists   | Real Remote-SSH window; Windows and macOS installed refusal runs (not release gates; see the refusal matrix)                                                                                   |
| Remains blocked after Linux release    | Windows/macOS support, Marketplace publication, crash-proof cleanup, remote/browser/virtual support, and Bun applications                                                                      |

Missing published or environment evidence is a failed/open gate, never a skip.
D04 cannot declare the Linux preview releasable while a required refusal,
published-provenance, Code OSS or Cursor row is open.

## Build and provenance design

There are two explicit, non-interchangeable artifact modes:

- `npm run build:local` and existing tests use
  `.tmp/framework-local/provenance.json`, created from the clean source pin.
  This preserves D01–D03 regression behavior and cannot feed `package:vsix`.
- `npm run build:release` uses
  `.tmp/framework-published/provenance.json`, the exact npm/Deno locks and
  extracted published artifacts. It refuses a local provenance kind, checkout
  path, missing registry integrity, unexpected package/version, changed export,
  dirty lock or hash mismatch.

`scripts/build.mjs` accepts exactly `--framework=local` or
`--framework=published`; it has no implicit mode. Both aliases point only into
the selected prepared directory. Published mode bundles the npm-compatible
public helper and common package, writes notices from recorded package license
files, and names package versions, npm registry URLs and integrity rather than a local
checkout. Production supervisor source maps are disabled; development/test
maps stay outside the VSIX. The build continues to reject non-`vscode`/Node
runtime imports, development sample markers, fixture modules and temporary
paths.

Published preparation installs the CLI from its committed lockfile:

```sh
npm ci --prefix .tmp/framework-published/cli --ignore-scripts
```

A shared lock cannot govern the fixtures; each fixture freezes its own.

- **Deno.** Every standalone Deno project, and every workspace root, declares
  `nodeModulesDir: "auto"` and resolves through its own `deno.lock` when its
  task runs. After the specifier rewrite, preparation runs `deno install` once in
  each, records the `deno.lock` hash in published provenance, and adds
  `"lock": { "frozen": true }` to that `deno.json`.
- **Node.** After the rewrite, preparation runs
  `npm install --ignore-scripts --no-audit --no-fund` once in each standalone
  project and workspace root with the qualified npm and the launch's fixed npm
  environment, records the resulting `package-lock.json` hash, and before every
  launch restores `node_modules` with `npm ci --ignore-scripts`. Preflight
  requires `tsx` at the root, so a fixture whose install did not hoist it fails
  preparation.

The launcher's preflight compares entries, tasks, scripts and runners, not other
manifest keys; a test proves it still accepts the frozen fixtures, and that a
fixture whose lock no longer matches fails to start rather than re-resolving.

The script, not a human, runs the CLI commands below in an empty
`.tmp/release-fixtures` root, checks each exit status and output, rewrites the
generated framework specifiers to exact versions and applies the fixed fixture
overlay. The flags were checked against `cli@0.10.0` on 2026-10-29 for Deno and
are re-checked against `cli@0.12.0`, Node included, before implementation:

```sh
SETU=.tmp/framework-published/cli/node_modules/.bin/setu
F=.tmp/release-fixtures
for runtime in deno node; do
  $SETU new d04-$runtime --runtime $runtime --devtool --devtool-port 49191 \
    --yes --dir $F
  $SETU new d04-$runtime-ws --workspace --runtime $runtime --yes --dir $F
  $SETU generate app api --devtool --devtool-port 49191 --port 23101 \
    --dir $F/d04-$runtime-ws
  $SETU generate app worker --port 23102 --depends-on api \
    --dir $F/d04-$runtime-ws
done
```

Every fixture entry uses port 49191 because it is the catalog's placeholder:
`entryMatches` substitutes the launch port only for `port: 49191,`, so a
fixture generated at any other port would match only that port. The template
projects below only give up their files: they use ports below 32768, which Linux
never hands to an outgoing connection, and are compared at the placeholder.

The catalog must cover every template a user can enable, on both runtimes. For
each name the published `setu new --help` lists under `--template`, and for each
of `deno` and `node`, preparation runs
`setu new d04-<runtime>-<template> --runtime <runtime> --devtool --devtool-port 29191 --yes`.
A template the CLI refuses with `--devtool` (the starter-composed ones) is
recorded as unsupported, with the refusal text. Each accepted Deno template's
`dev` task, and each Node template's `dev` and sibling `start:dev` scripts, must
be in the catalog. The `.env`-bearing templates are among them, so their
`--env-file` renderings are covered.

It derives the release `recipes.json` only from the generated `main.dev.ts`,
root runners, tasks and scripts, and records their hashes in published
provenance. It then checks the derived catalog against the one built from the
source pin. That pin is the `v0.14.1` release commit, so the two must be equal.
Any difference fails preparation and names the differing entry.

Finally it proves `prepareLaunch` accepts every generated project, including a
copy of each workspace whose member is re-allocated to diagnostics port 49192.
It also proves the support claim's refusals on generated projects: a copy of
the Node workspace placed inside a directory whose `package.json` declares
`workspaces` is refused by the D06 launch preflight check (any directory above
the root with a `package.json` that declares `workspaces`, or one that is not a
regular file within the size bound or cannot be parsed), and a copy carrying a
`bun.lock` is refused by discovery. Each refusal is recorded as release
evidence (`refusal/nested-npm-workspace.json`, `refusal/bun-lock.json`).
No private CLI renderer is bundled or invoked.

Any permission found unnecessary during implementation is removed; no broader
permission may be added without updating and reviewing this plan.

## Deterministic VSIX and exact contents

Add exact development dependencies `@vscode/vsce@4.0.0`,
`@vscode/test-web@0.0.81`, `playwright-core@1.63.0`, `yazl@2.5.1`, and
`yauzl@3.2.1`, with lockfile integrity. `@vscode/vsce` creates the VSIX
metadata; a release script then rewrites the archive in lexical entry order
with timestamp `1980-01-01T00:00:00.000Z`, file mode `0100644`, no directory
entries and DEFLATE level 6 under pinned Node 24. `yauzl`, independent of the
writer, audits the final archive.

Packaging rejects any output from
`git status --porcelain=v1 --untracked-files=all` except ignored `.tmp/`, removes
and rebuilds `dist`, copies the allowlist into a fresh staging root, and invokes
`node_modules/.bin/vsce package --no-dependencies`. The canonical artifact is
`.tmp/release/d04/setu-ts-devtool-0.0.1.vsix`. It must contain exactly:

```text
[Content_Types].xml
extension.vsixmanifest
extension/dist/THIRD_PARTY_NOTICES.txt
extension/dist/extension.cjs
extension/dist/supervisor.mjs
extension/dist/webview/main.js
extension/dist/webview/style.css
extension/package.json
extension/readme.md
```

Measured with `@vscode/vsce@4.0.0` on 2026-11-12: it writes no `_rels/.rels`
and stores the README as `extension/readme.md`, so the list above replaces the
earlier one that named both. The staged `package.json` keeps only manifest keys
(no `scripts`, `devDependencies`, `dependencies`, `c8` or `private`), and the
source manifest gains a `repository` field because VSCE refuses to package a
README with relative links without one. VSCE runs with `--skip-license`: the
archive carries no separate licence file, and the manifest names MIT. yazl 2.5.1
has no level option; it uses zlib's default, which is level 6. Both the
canonicalizer and the auditor verify every entry's CRC-32, which yauzl does not.

The auditor rejects duplicate, directory, absolute, backslash, traversal,
symlink and unexpected entries; missing entries; executable mode; source maps;
source/test/config files; `.tmp` or absolute paths; source-checkout commit/path
fallbacks; fixture/sample markers; `Deno` or workspace module resolution in the
host; credential values, test session IDs/keys and fixture secrets; remote
assets; and runtime imports other
than `vscode` or Node built-ins. The credential variable names
(`SETU_DEVTOOL_SESSION_ID`, `SETU_DEVTOOL_SESSION_KEY`, `SETU_DEVTOOL_MEMBER`)
are expected: the launcher sets them and the supervisor reads and clears them.
They are allowed in `dist/extension.cjs` and `dist/supervisor.mjs` and nowhere
else in the archive. It parses the manifest/XML, verifies
publisher/name/version/preview/engine/main/resource paths, hashes every entry,
and writes:

```text
.tmp/release/d04/setu-ts-devtool-0.0.1.sha256
.tmp/release/d04/package-entries.json
.tmp/release/d04/framework-provenance.json
.tmp/release/d04/package-audit.json
```

Reproducibility verifies the canonical tree is clean, writes a source manifest
containing `HEAD`, its commit timestamp and every archived file hash, then uses
two separate `git archive HEAD` extractions at `.tmp/repro-a` and
`.tmp/repro-b`. The reproducibility orchestrator alone may pass that manifest
to an internal replica-build function; each extraction must match it before
`npm ci`, published preparation and release packaging. The replica function has
no general CLI flag that bypasses the canonical clean-tree check. Both runs use
`TZ=UTC`, `LC_ALL=C`, and the recorded commit time as `SOURCE_DATE_EPOCH`.
Their VSIX SHA-256 values and entry-by-entry hashes must match despite different
absolute source directories.

## Installed-editor driver and context matrix

`scripts/release/host-vsix.mjs` first runs the editor CLI with
`--install-extension <absolute-vsix> --force --extensions-dir <fresh-dir>`.
The editor process then receives the same fresh extension/user/workspace
directories, `--extensionTestsPath=<absolute out/host/index.cjs>`, and a fixed
loopback `--remote-debugging-port`; it receives neither
`--extensionDevelopmentPath` nor `--disable-extensions`. The isolated extension
directory contains only the audited target VSIX. The runner asserts that the
extension path is inside that directory and its package/version/digest match
the candidate.

`scripts/release/drive-editor.mjs` attaches with Playwright over the loopback
Chrome debugging protocol. It opens the command palette, chooses the real
Select and Launch commands, fills the diagnostics port, reads the modal launch
scope, clicks the visible `Launch` button, opens the inspection panel and uses
its actual controls. No product command, hidden setting, exported controller,
or test-only bypass is added. `test/host/index.ts` coordinates through bounded
files under the fresh profile and observes only public VS Code APIs; its
installed lane must not call the existing direct `exerciseConnection()` helper.

The trusted installed workflow performs standalone and workspace runs on each
runtime, Deno and Node:

1. discover and select through native UI;
2. inspect the modal directory/member/instrumented-target/runtime/port scope
   (the Deno path, or the Node path with its npm version);
3. launch, pair, issue `/items`, observe requests, composition and routes;
4. filter, select a request and read its steps, then Clear and prove the cursor is not rewound;
5. hide/reopen the panel, reload the window and prove no capture/session is
   restored or silently reattached;
6. relaunch explicitly, then Stop and deactivate; and
7. verify every ordinary owned fixture process/group and diagnostics/app port
   disappears.

Each product must identify itself through `vscode.env.appName`, editor version,
commit, embedded Node/Electron, executable realpath and package signature/source.
Two paths reporting the same product/build count once.

Required refusal runs are hard gates:

| Context       | Real exercise                                                                                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Restricted    | Fresh profile opens the installed VSIX in Restricted Mode; direct Refresh/Select/Launch/Open Inspection invocations produce no file read beyond host setup, process, credential or INET activity.                                         |
| Virtual       | The host runner registers a bounded in-memory filesystem provider, replaces the workspace with its real virtual URI and invokes every command; the runtime gate refuses.                                                                  |
| Web           | `@vscode/test-web@0.0.81` serves an extraction of the exact VSIX; the main-only UI extension cannot activate and no target command/network route exists.                                                                                  |
| Remote        | A self-hosted Linux qualification runner opens a real Remote-SSH window against an isolated loopback SSH fixture with an exact pinned Remote-SSH extension; the local UI host sees `env.remoteName` and refuses before reading/launching. |
| Windows/macOS | Native runners install the candidate and invoke all commands in trusted local workspaces; the platform refusal occurs before discovery/network/process creation. These runs do not qualify launch or cleanup support.                     |

**Required and optional rows (maintainer decision, 2026-10-29).** Restricted,
virtual and web are required: each runs on the local Linux machine, web through
`@vscode/test-web`. Remote-SSH, Windows and macOS are optional. Their refusal is
proved by the existing context-gate unit tests (`env.remoteName` and
`process.platform`). The validation record marks them "unit-tested only, not
exercised installed" until a real run exists, and the README says so. A real
run, when a machine or runner is available, replaces that wording.

Absence of the real web, restricted, virtual, Code OSS or Cursor result
blocks D04 release qualification. Unit context doubles remain regression tests,
not substitutes.

## Egress, stress, crash, and cleanup exercises

On Linux, the installed editor is launched under
`strace -ff -yy -e trace=connect,sendto,sendmsg`. The host runner records its
extension-host PID; the fixture records the supervisor and application PIDs
(Deno, or the npm → `tsx` → node chain), process group, start-time and canonical
scratch root without credentials. The auditor
classifies traces by those identities. For the target extension host, the only
permitted INET connection is the selected numeric
`127.0.0.1:<diagnostics-port>`; DNS, proxy, IPv6 and non-loopback attempts fail
the run. AF_UNIX editor IPC is recorded separately. The extensions directory
contains no unrelated extension. Telemetry, updates and extension checks are
disabled in the fresh profile.

Restricted/virtual refusal runs add
`openat,newfstatat,readlink,readlinkat` tracing and bracket direct command
invocations with evidence timestamps. The auditor rejects target workspace-path
access in that interval; editor/profile/extension loading before the bracket is
classified separately and cannot satisfy discovery.

The fixed documentation-link subtest sets a scratch browser recorder as the OS
handler. It must receive exactly one allowlisted HTTPS URL without query or
fragment and performs no network request. CDP attempts hostile webview fetches
and remote resources; CSP must block them and the network trace must remain
empty. Proxy environment variables point to a loopback canary that records and
fails any use. Raw trace evidence is sanitized to numeric addresses and scratch
paths only.

The stress fixture creates the contract maxima of 1,024 nodes and 4,096 edges,
then sends 50,000 `/items` requests at concurrency 32. The driver performs 1,000
literal filter/tab/selection changes capped at the specified 20 messages per
second, 100 burst messages to prove rate refusal and the panel's own recovery
from it, 25 Clear cycles and five hide/reopen cycles before Stop. Unit evidence still proves exact array/index/
frame/queue limits; installed evidence must show distinct loss/drop/eviction/
clipping indicators and no stale restoration.

Sample extension-host `rss` and `heapUsed` every 250 ms through the host runner;
sample renderer animation-frame delay through CDP. The exact unit gates must
first prove the 4,096-event/4-MiB capture, 256-KiB frame, one-outstanding plus
one-replacement frame, and single-helper-request limits. After a 30-second
installed idle settle, acceptance additionally requires UI action latency p95
at or below 750 ms and maximum below 2 seconds, settled extension-host RSS no
more than 192 MiB above baseline, settled heap no more than 96 MiB above
baseline, every capture-quality indicator visible, and no stale record after
Clear/Stop/reload. Re-run once after an environmental outlier; a second breach
blocks release and both measurements remain in evidence.

**Latency bound (maintainer decision, 2026-11-16).** The bound was 500 ms,
which equals the panel's deliberate frame interval (`FRAME_INTERVAL_MS`, one
frame per 500 ms, D03). Under a streaming capture every action waits for the
next frame slot, so measured latency was 490–503 ms and the bound passed or
failed by render jitter. It is now the interval plus 250 ms for render and IPC.
Latency is measured inside the panel, from the input event to the first
re-render that shows the result, so the driver's own round trips are not
counted. The 50,000 requests are paced at 400 per second, so the events reach
the host (and its eviction indicator) instead of overflowing the framework's
own buffer within one second; the plan names a count and concurrency, not a
rate.

For S16, terminate the recorded extension-host process during a live installed
workspace run, reopen with the same profile, and verify no recovered credentials,
capture, PID authority, session or silent reconnect. Record surviving processes
as the expected limitation. External cleanup signals only the recorded test
process group after revalidating PID start-time, group, command and cwd under
`.tmp/release-fixtures`; any mismatch stops cleanup for manual inspection.
TTL is checked separately and is never described as process cleanup.

Evidence is written under `.tmp/release/d04/evidence/`:

```text
hosts/<product>/<context>.json
network/<product>-trusted.json
network/<product>-documentation.json
process/<product>-normal.json
process/<product>-crash.json
stress/<product>.json
refusal/nested-npm-workspace.json
refusal/bun-lock.json
acceptance.json
```

Every JSON record includes candidate SHA-256, framework release-set digest,
source commit, fixture digest, command, exit status, timestamps, product/editor/
Node/Electron/OS/arch versions, context, measured bounds, cleanup outcome and
artifact-relative log paths. Failure retains the isolated profile and sanitized
logs; success removes profiles only after evidence is copied. Nothing under
`.tmp/` is committed.

## Planned files and exact tests

| File                                                                                                                                         | Consumer/change                                                                                            | Test                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/framework-pin.json`, `src/launch/credentials.ts`                                                                                    | Pin to the `v0.12.0` release commit; Node launch adds `NODE_OPTIONS=""` to the existing fixed npm settings | Unit: the exact Node environment, still asserting every existing npm setting; integration: a `.env` `NODE_OPTIONS` preload and `.env` session variables in Node and Deno fixtures take no effect |
| `scripts/framework-release.json`, `package.json`, `package-lock.json`                                                                        | Exact six-package release set, runtime/tool versions and release/test tools                                | `test/release/published-framework.test.mjs`                                                                                                                                                      |
| `scripts/prepare-framework.mjs`, `scripts/framework-integrity.mjs`, `scripts/build.mjs`                                                      | Separate local/published provenance, aliases and notices                                                   | Existing build tests plus `test/release/published-framework.test.mjs` and `test/release/release-build.test.mjs`                                                                                  |
| `scripts/release/cli/package.json`, `scripts/release/cli/package-lock.json`                                                                  | Exact `@setu-ts/cli@0.12.0` install graph for fixture generation                                           | `test/release/published-framework.test.mjs`: the lock names exactly `0.12.0` with integrity                                                                                                      |
| `scripts/release/prepare-published-framework.mjs`                                                                                            | Public registry resolution, Deno and npm locks, CLI fixture generation for both runtimes and overlay audit | `test/release/published-framework.test.mjs`: absent/mixed/range/private-import/hash/export/lock/permission failures and guarded real npm success                                                 |
| `scripts/release/package-vsix.mjs`                                                                                                           | Clean staging, VSCE invocation, canonical ZIP and reproducibility manifest                                 | `test/release/package-vsix.test.mjs`: dirty/untracked tree, tool failure, timestamp/path variance and byte-identical success                                                                     |
| `scripts/release/audit-vsix.mjs`                                                                                                             | Independent exact-entry/XML/manifest/bundle/provenance auditor                                             | `test/release/audit-vsix.test.mjs`: traversal, duplicate, mode, missing/extra/map/source/fixture/path/import/credential and valid archives                                                       |
| `scripts/release/host-vsix.mjs`, `scripts/release/drive-editor.mjs`                                                                          | Install-only host orchestration and real native/webview UI driver                                          | `test/release/host-vsix.test.mjs`: arguments, product identity, digest/path, timeouts, evidence protocol and cleanup                                                                             |
| `scripts/release/audit-network.mjs`, `scripts/release/stress-vsix.mjs`                                                                       | Trace classification and fixed resource workload/thresholds                                                | `test/release/network-stress.test.mjs`: allowed loopback/UNIX plus DNS/proxy/IPv6/remote/limit/latency/memory failures                                                                           |
| `scripts/host-test.mjs`, `test/host/index.ts`                                                                                                | Preserve development mode; add coordinated installed mode without direct controller exercise               | `test/release/host-vsix.test.mjs` and real product matrix                                                                                                                                        |
| `test/fixtures/release/app-overlay.ts`, `test/fixtures/release/hostile-labels.json`                                                          | Deterministic endpoints, maximum topology and inert hostile labels copied over public CLI output           | `test/release/published-framework.test.mjs` and installed behavior/stress runs                                                                                                                   |
| `.vscodeignore`, `README.md`, `ROADMAP.md`, `plans/README.md`, `docs/architecture.md`, `docs/framework-compatibility.md`, `docs/security.md` | Exact package boundary, install/support/limitations and evidence links                                     | `test/release/docs.test.mjs` plus Prettier                                                                                                                                                       |
| `docs/d04-validation.md`, `docs/d04-security-review.md`                                                                                      | Candidate matrix/full acceptance ledger and independent review                                             | Candidate/evidence digest checker in `test/release/docs.test.mjs`                                                                                                                                |
| `.github/workflows/ci.yml`, `.github/workflows/release-qualification.yml`                                                                    | Local regression, mandatory published static release job and explicit self-hosted editor/context jobs      | Workflow syntax/action-pin audit in `test/release/docs.test.mjs`                                                                                                                                 |

`npm run test:release-unit` runs c8 over `scripts/release/**/*.mjs` with 90%
branch/function/line per-file thresholds; scripts use importable functions and a
thin guarded CLI. The ordinary `npm run test:coverage` continues enforcing 90%
per source/webview file. `format`/`format:check` must include this plan and every
new script/test/evidence document explicitly.

## CI and executable qualification commands

The existing `linux` job remains the source-pin regression job. A non-optional
`release-static` job performs `npm ci`, published preparation, release-script
coverage, normal coverage, release build, two-extraction reproducibility and
archive audit. It fails while the pin, `framework-release.json` or a lock is out
of step with `0.12.0`; it is never conditionally skipped. The separately triggered
`release-qualification.yml` uses pinned actions and named self-hosted labels for
Linux Code OSS and Linux Cursor; the optional Remote-SSH, Windows and macOS
jobs exist but do not gate. Until such runners exist, the required rows are run
locally with the same commands and the evidence is recorded identically. Raw
`.tmp` evidence is uploaded only after sanitization.

**Distribution (maintainer decision, 2026-10-29).** The qualified VSIX and its
`.sha256` file are attached to a GitHub Release of this repository, tagged
`v0.0.1`. Creating that release is a separate, explicitly authorized action.
The README's install command is `code --install-extension
setu-ts-devtool-0.0.1.vsix` (and the `code-oss` equivalent). Open VSX and the
Marketplace come later, each separately authorized.

The exact runner selectors are `[self-hosted,d04,linux,x64,cursor]`,
`[self-hosted,d04,linux,x64,code-oss]`,
`[self-hosted,d04,linux,x64,remote-ssh]`,
`[self-hosted,d04,windows,x64,refusal]`, and
`[self-hosted,d04,macos,arm64,refusal]`. A runner with a different label set
cannot produce evidence for that row. Only the first two are required.

```sh
npm ci
npm run prepare:framework -- <clean-source-checkout-at-pin>
npm run check
npm run format:check
npm run test:coverage
npm run build:local
npm run test:host -- --production
npm run test:host -- --restricted

npm run prepare:published-framework
npm run test:release-unit
npm run build:release
npm run package:vsix
npm run audit:vsix -- .tmp/release/d04/setu-ts-devtool-0.0.1.vsix
npm run test:reproducible-vsix
SETU_TEST_EDITOR=/absolute/code-oss npm run test:host:vsix -- \
  --product code-oss --all-local-contexts
SETU_TEST_EDITOR=/absolute/cursor npm run test:host:vsix -- \
  --product cursor --all-local-contexts
SETU_TEST_EDITOR=/absolute/code-oss npm run test:egress -- --product code-oss
SETU_TEST_EDITOR=/absolute/cursor npm run test:egress -- --product cursor
SETU_TEST_EDITOR=/absolute/code-oss npm run test:stress -- --product code-oss
SETU_TEST_EDITOR=/absolute/code-oss npm run test:crash -- --product code-oss
npm run check:d04-evidence
```

## S01–S18 closure ledger

D04 validation contains one row per ID with prior commit/evidence, D04 command,
candidate digest, result and reviewer disposition. A prior approval carries only
when its runtime sources are byte-identical in the candidate; build-boundary
changes require installed re-exercise.

| IDs     | D04 closure requirement                                                                                                                                                                                                                                                                                                                                        |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01     | Installed trusted/restricted/virtual/web direct-command matrix; Remote-SSH/Windows/macOS refusal by unit tests, installed runs optional. D04 supplies the missing editor/context evidence.                                                                                                                                                                     |
| S02–S07 | Re-run D01/D02/D06 parser, preflight, credential, executable, npm-environment, readiness and signed-transport suites on both runtimes, plus the `.env` exercises and the nested-npm-workspace and Bun-lock refusal fixtures; installed standalone/workspace workflow confirms the release bundle. Carry prior independent findings only for unchanged sources. |
| S08     | Installed proxy canary, `strace` target-host classification, browser-Origin framework regression and CSP fetch attempt.                                                                                                                                                                                                                                        |
| S09     | Re-run neutral-error/deadline suite and inspect installed wording; renewal behaves as D03b specifies, with no retry of a refused renewal.                                                                                                                                                                                                                      |
| S10     | Installed normal Stop/reload/deactivation process trees in both Linux products, for Deno and for the Node npm → `tsx` → node chain, plus D02/D06 resistant, early-root and externally killed npm regressions.                                                                                                                                                  |
| S11     | Re-run generation races and installed Clear/Stop/reload/relaunch sequence.                                                                                                                                                                                                                                                                                     |
| S12–S13 | Re-run hostile renderer/CSP/IPC suites and repeat hostile labels, fixed documentation handler and rate refusal in the installed candidate.                                                                                                                                                                                                                     |
| S14     | Existing exact bound tests plus the fixed installed stress thresholds and evidence.                                                                                                                                                                                                                                                                            |
| S15     | Installed host/DOM/frame/storage inspection after Clear, Stop, hide/reopen and reload, plus existing cursor regression.                                                                                                                                                                                                                                        |
| S16     | Forced extension-host termination, honest survivors, no persisted authority/reconnect and externally verified cleanup. D04 is the owning milestone.                                                                                                                                                                                                            |
| S17     | Exact published provenance, deterministic audited VSIX, two installed Linux products, no workspace resolution/Deno global/unexpected egress. D04 is the owning milestone.                                                                                                                                                                                      |
| S18     | Re-run loss/partial projection suites and observe all distinct indicators under the installed stress candidate.                                                                                                                                                                                                                                                |

S16 and S17 are newly closable by D04. S01, S08, S10 and S14 become closable
only by combining prior implementation evidence with the D04 matrix. The other
rows may close only after their exact prior evidence is carried against an
unchanged source digest and their named regression/installed checks above pass.
No blanket “all rows passed” statement is permitted.

## Preview documentation and known limitations

The final README is written for the installed VSIX and contains the exact
installation command for each qualified editor, SHA-256 verification, supported
matrix, Select → Launch → Inspect → Clear/Stop workflow, workspace all-member
launch warning, the session lifetime (renewed by D03b up to the cap the generated
entry sets), fixed documentation destinations and
uninstall instructions. It names the extension version, the framework release
set and the validation document. It does not contain the candidate digest: the
README is packaged in the VSIX, so writing the digest into it would change the
digest. The SHA-256 is published beside the VSIX in
`setu-ts-devtool-0.0.1.sha256` and recorded in `docs/d04-validation.md`, and
the README tells the user how to check a download against that file.

Known limitations remain explicit: local Linux only, with Deno or Node
applications; Bun, and a Setu-TS workspace nested inside another npm workspace,
refused; projects whose entry was written by an earlier CLI must re-run
`setu devtool enable`; one active application per window; no attach, automatic restart, persistence, export, log capture,
source navigation, account, telemetry or billing; Clear is
local and does not rewind the server cursor; streamed response completion is not
timed; identities are instance-local; graph edges do not prove runtime calls;
durations are inclusive elapsed time; workspace Launch starts every member; and
an editor/host crash may leave application processes that require manual cleanup.
Unsupported Windows/macOS, remote, web and virtual contexts are refusals, not
partially working modes.

## Order relative to D03b and D06

D03b (merged, setu-ts-devtool#14) added session renewal; the preview must not
ship with a fixed 15-minute session. D06 (merged, setu-ts-devtool#15) added Node
applications and pinned the contract to `v0.11.0`; the first preview waits for
it (maintainer decision, 2026-10-29), because a default `setu new` project
targets Node. Framework `0.12.0` is expected on 2026-11-06, and D04 qualifies
it rather than `v0.11.0` so the preview ships against the newest release; its
`.env` changes are handled in D04's first commit, above.

The devtool is free and MIT-licensed (2026-10-29). Marketplace publication stays
a separate, explicitly authorized action.

## Dependency order and release decision

1. Commit this corrected plan. Implement importable deterministic package,
   audit, evidence-schema and unit-test infrastructure; keep product behavior
   unchanged. This can start before `0.12.0` is released. Implemented
   2026-11-12: `scripts/release/package-vsix.mjs`, `audit-vsix.mjs` and
   `evidence.mjs`, with `npm run test:release-unit` at 90% per file. The
   auditor parses bundles with esbuild, so recipe text that names `Deno` is not
   mistaken for a reference. `scripts/build.mjs` refuses `--framework=published`
   until step 3, and packaging refuses anything but published provenance. Run on
   today's local build, the audit fails only on what later steps remove: the
   supervisor's source map and the checkout-commit notices (step 3) and the
   development README (step 7).
2. When `v0.12.0` is tagged: re-check this plan's _develop_ facts and the CLI
   flags against it, move the pin, regenerate the catalog, define
   `NODE_OPTIONS=""` for Node launches beside the existing npm settings, add the
   `.env` exercises, rerun the
   D02–D06 suites and obtain an independent review of that commit. Implemented
   2026-11-11 except the review. The supervisor sets `NODE_OPTIONS` (the host
   still may not send one); discovery accepts workspace manifest version 2; the
   preparation step reads each template's Deno `dev` task from the pinned CLI's
   scaffold, as it already read Node sibling scripts (`--style` applies only to
   `rest` and `microservice`, so other combinations are refused and skipped).
   Projects from the published `cli@0.12.0` (Node standalone, Node workspace,
   Deno class-based with `.env`, Deno workspace) launch, pair, renew and stop.
3. Implement explicit local/published build modes and public-CLI fixture
   generation for both runtimes against `0.12.0`. Implemented 2026-11-15:
   `scripts/framework-release.json`, `scripts/release/cli/` (its lock resolves
   `prettier` 3.10.1; the generated files are unchanged by it),
   `prepare-published-framework.mjs`, `published-framework.mjs` and
   `release-build.mjs`; `scripts/build.mjs` takes exactly one
   `--framework=local|published`, and the release build ships no supervisor map
   and names each bundled package by version, registry URL and integrity. The
   catalog sweep found that `setu devtool enable` writes a second Node entry
   rendering (fixed in both preparations; see the compatibility register) and
   that the source-pin seed `devtoolTasks(FUNCTIONAL_MODULE_MANIFEST)` is
   unreachable (dropped). Each refusal copy is first accepted, then refused.
   The local preparation stays in `.tmp/artifacts` (now `kind: "local"`) rather
   than moving to `.tmp/framework-local`. Three items move to step 4, where the
   launch harness exists: the fixture overlay, restoring Node fixtures with
   `npm ci` before each launch, and the stale-lock launch test. The
   `release-static` CI job moves to step 5, because the audit must fail until the
   step-7 README.
4. Implement installed UI driving, refusal contexts, trace classification,
   stress and crash harnesses. First prove their failure branches with synthetic
   evidence, then run real products/environments. Implemented 2026-11-16 for
   Code OSS 1.138.0: `host-vsix.mjs`, `drive-editor.mjs`, `host-lanes.mjs`,
   `audit-network.mjs`, `stress-vsix.mjs` and `web-vsix.mjs`, each unit-tested
   with synthetic evidence (fake `/proc`, traces, workbench and browser) before
   the real runs. Lanes: trusted (all four fixtures), restricted and virtual
   (each with file-access tracing), egress (both standalone fixtures), crash
   (both workspace fixtures), stress (Deno standalone) and web. Evidence lands
   at `hosts/<product>/<lane>.json`, `hosts/web/web.json`,
   `network/<product>-trusted-<fixture>.json`, `process/<product>-normal.json`,
   `process/<product>-crash-<fixture>.json` and `stress/<product>.json`.
   Microsoft VS Code is not installed here, so its row stays open. Measured
   deviations:
   - VS Code refuses modal dialogs in a window that runs extension tests, so no
     test runner is loaded at all: the editor gets neither
     `--extensionDevelopmentPath` nor `--extensionTestsPath`, and the runner's
     observations (identity, state) come from outside, through the UI,
     `product.json`, `/proc` and the editor's own binaries. Only the virtual
     lane loads a development extension: a read-only in-memory filesystem
     provider, because a virtual workspace needs one.
   - A reloaded test-free window keeps nothing the harness can observe from
     inside, so the reload step is a window close (deactivation) followed by a
     second editor session on the same profile and extensions directory.
     That session must restore no session, capture or panel, then relaunches
     explicitly and stops from the panel.
   - The editor applies the machine's trusted-folder list even to a fresh
     profile (this machine trusts `~/Projects/`), so the restricted lane opens
     a temporary copy outside it, and passes only when Restricted Mode is shown.
   - VS Code's CLI starts Electron in a new session with a filtered environment
     and Chromium rewrites process titles, so editor processes are owned by
     their profile path, and the Electron main by being the parent of one.
   - Egress: the proxy canary fails a run only for a connection the trace
     attributes to the extension host or the application. The editor
     platform's own proxy use (Electron fetching a spell-check dictionary from
     `redirector.gvt1.com`) is recorded, not failed. The webview canary fails
     for any process. Name resolution here goes through the local
     systemd-resolved socket, which counts as DNS for the extension host.
   - Refusal file tracing: the product must not activate (the profile's
     `exthost.log` records every activation), and in the bracketed
     invocations no process may touch a Setu-TS file (manifests, entries,
     Deno configs and locks, `.npmrc`, Bun locks). The extension host also
     runs built-in extensions, and the npm extension probes `package.json`, so
     other workspace access is tallied as editor activity rather than failed;
     a first rule that failed any extension-host workspace access was flaky
     for that reason. In a trusted window one Refresh activates the product
     and produces six violations, so the gate is not a no-op.
   - Crash: killing the extension host mid-session ends the application on
     both runtimes (the supervisor exits with its parent), so no application
     process survives; the restarted extension host restores nothing. The
     revalidated external cleanup is proven on synthetic records.
   - Web: `@vscode/test-web` serves the VSIX extraction at the Code OSS commit
     with `--esm` on `localhost` (its web endpoints are `*.localhost`
     subdomains, which an IP host cannot have). The workbench itself logs
     that it "Cannot add 'Setu-TS Devtool' because this extension is not a web
     extension"; Chromium comes from Playwright's own installer into `.tmp`.
   - Labels are not approved by the generated entry, so the panel shows ids,
     not route paths: the hostile paths never reach it, which is the inert
     outcome S12 requires.
5. Run normal and release coverage/build/audit/reproducibility jobs. Inspect the
   per-file tables, package entries, locks, hashes and forbidden-content scan.
   Done 2026-11-16: `npm run test:reproducible-vsix` (`reproduce-vsix.mjs`)
   built `77987e90cf94e06e883ec822b3feb5334b9a0a4b50e4d6ceae77ffcf7cd11ece`
   from two `git archive` extractions of `49e0c47` (131 files, verified
   against the clean tree's manifest), identical in every one of the nine
   entries and equal to the canonical package; the `release-static` CI job runs
   the same sequence. Both locks resolve every package (384 and 35) from
   `registry.npmjs.org` with integrity. Release and normal coverage are at or
   above 90% per file. The audit passes except for the development README
   (`.tmp/` and `setuDevtool.sample`), which step 7 replaces; until then the
   `release-static` job fails at its last step, as intended. Finding: a
   Deno fixture whose frozen `deno.lock` has an altered integrity value still
   starts, because Deno reuses its cached package and checks integrity only on
   download; a frozen lock refuses dependency changes, not altered entries. What
   refuses a changed lock on both runtimes is `restoreFixture`'s comparison
   with the lock hash in published provenance, before any launch.
6. Run every required editor/context row, write `docs/d04-validation.md`, and
   obtain an independent security review of the exact candidate VSIX SHA-256.
   The reviewer re-runs the audit and one installed workflow and validates the
   full S01–S18 ledger. First pass 2026-11-16: the review approved candidate
   `2a4d9b6f` with findings F1–F11 for Code - OSS only. The maintainer chose
   to fix F9 in a new candidate and to gate the stress lane on every quality
   indicator, with collector drops as the one exception. Second pass
   2026-12-03: the findings are fixed (`5857912`, `bc8c2f3`), the new
   candidate `21bbdbbf` audits clean and reproduces, and every Code - OSS lane
   passes against it; the author's resolution is in the review record. Running
   the fixes on the real editor exposed three wrong assumptions, each now
   corrected: no status item before a session's first state change, the
   editor's JSON language server in the workspace, and the untraced CLI
   install's own proxy connection. Remaining: the renewed review and the
   Microsoft VS Code rows. Then, 2026-12-05, the maintainer replaced Microsoft
   VS Code with Cursor as the second product ("only Code OSS and Grok Build";
   Grok Build is Cursor's own AI front end, and the installed `cursor-bin`
   3.32.24 is the editor). The README changes, so the candidate changes.
   Cursor needed its own launch options and harness facts: `--classic` (a
   relaunched profile can open the Agents window), `--skip-onboarding` (the
   Grok Build sign-in screen covers the editor window otherwise; no account is
   used); its renderers keep the zygote's command line, so the runtime is
   identified from the main process's entry script; its panel DOM is replaced
   continuously, so panel clicks dispatch the event; its fuzzy palette lists
   other commands, so the project list is read only under the Select quick
   pick's placeholder; and it starts login shells and language servers in the
   workspace, recorded as editor tooling. The Agents (Grok Build) window is not
   qualified. Its restricted window raises Cursor's own trust prompt (declined
   by exact text), its product trusts `github.com` (no link dialog, derived
   from the running editor), and it stays up after its last window (recorded,
   not failed). Candidate `7490640f` audits clean, reproduces at `fecd07f`,
   and every Code - OSS and Cursor row passes: 24 pass, 0 fail, 0 open.
   Remaining: the renewed independent review. Then, 2026-12-17, Cursor had
   updated itself to 3.33.38, and the maintainer chose to requalify on it.
   Cursor 3.33 ships Workspace Trust off, so every folder counts as trusted
   and the trust refusal never applied; at the maintainer's decision the
   product now refuses unless `security.workspace.trust.enabled` is exactly
   true (a product change, `473527d`). A new required row per product,
   trust-off, proves the refusal installed: the product activates, its view
   shows the refusal, Launch opens nothing, no Setu-TS file is read and no
   port or supervisor appears. The harness had run every trusted lane with
   trust off; they now run with it on, the fixture folder seeded as trusted
   in the fresh profile as a user's Trust click records it. Code - OSS keeps
   trust in shared storage outside the profile (the user's real one by
   default), so each run now has its own `--shared-data-dir`; fixtures
   resolve as of the release set's publication (`npm --before`), after `tsx`
   4.23.16 floated into a fresh preparation. Candidate `682c03fe` audits
   clean, reproduces at `0a69ddb`, and every row passes: 26 pass, 0 fail,
   0 open. Remaining: the renewed independent review. The review of
   2026-12-21 blocked that candidate on R1: turning Workspace Trust on
   without the restart the editor asks for let the product run in a folder
   never trusted. Fixed in the product (`fcc1b00`: the setting must have been
   true at activation and still be; any change waits for a restart), with
   R2–R4 fixed in the harness; candidate `6706a910` passes every row from
   `9426121`. The re-review of 2026-12-21 blocked it on S1: the record was
   per activation, so a first activation after the change, or Developer:
   Restart Extension Host, read the new value. Fixed in the product
   (`5b102b6`: activation at the editor's start, the setting recorded once
   per run of the editor, keyed by its main process); candidate `98fb9913`
   passes every row from `5b102b6` (web from `945055a`). Its re-review
   found S1 and S3 resolved, nothing blocking, and reported T1 (a folder
   trusted after the first 30 seconds asks for a restart) with T2–T3 in the
   docs. Answered with wording and documentation (`2d310ca`); candidate
   `caf42c77` passes every row. The maintainer decided on 2026-12-22 that
   this wording and documentation change needs no further independent
   review. The CodeRabbit review of PR 18 found the 30-second check summed
   wrongly (fixed in `bc85dcb`, with auditor, schema and preparation
   hardening); candidate `a1f8cf82` passes every row from `541bbf6`.
   The renewed independent re-review of 2026-12-22 passed it with no
   blocking defect (U1–U6 low or informational, open). PR 18 then merged with
   the second CodeRabbit review's fixes. Requalified from `main` at
   `577a8eb`: candidate `703eeeb9` passes every row (stress from `38af654`,
   which corrects the harness's filter terms). The renewed independent
   re-review of 2026-12-23 passed it with no blocking defect (V1–V5 low or
   informational). On 2026-12-24 the maintainer rejected the panel's
   presentation: the lanes prove it safe and correct, not usable. The
   inspection panel, project list and launch prompt text are redesigned on
   `feat/d04-inspection-redesign`, which supersedes `703eeeb9`. The same
   day the maintainer moved the pin to `v0.14.1` on that branch. It merged as PR 21.
   Candidate `c5c7e276`, built from `main` at `0c9fcd4`, passes every row
   (stress from `0b6a0ff` and Restricted Mode from `1a460f5`, which correct the harness).
   The
   renewed independent re-review of 2026-12-25 passed it with no blocking
   defect (W1 and W4 low; W2, W3, W5 and W6 informational; all open).
   With the maintainer's approval, `c5c7e276` was published on 2026-12-25 as the
   GitHub pre-release `v0.0.1`, tagged on `main` at `9d16a7e`; a rebuild there is
   byte-identical. Version 0.0.2 followed on 2026-12-26: PR 24 and PR 25 fixed
   the panel, two earlier candidates (`501f5d8f`, `848acb7a`) were replaced
   before publication, and `0cdf619d` was published as `v0.0.2`, tagged on
   `main` at `44caaba`; a rebuild there is byte-identical.
7. Update user documentation only to the support claims the evidence proves.
   Publication remains a separate explicitly authorized action. Done ahead of
   step 6, 2026-11-16 (maintainer's order, so the review covers the archive
   that ships): `README.md` is now the installed-VSIX page described in
   "Preview documentation and known limitations", and the developer notes moved
   to `docs/development.md`. The audit passes for the first time; the
   candidate is `2a4d9b6f1f457a16d944f3636c7e7dc5d54865072d780deeb0caa924c3c38e89`.
   Its supported-editor row names Visual Studio Code 1.138.0 as well as Code -
   OSS 1.138.0: that is the release claim, and the release stays blocked until
   the Microsoft VS Code lanes pass; if they cannot, the README changes, and
   with it the candidate.

D04 is complete only when the exact release set resolves from npm; both clean
builds match; package audit passes; identified Linux Code OSS and Cursor
installed workflows pass; every required refusal context has real evidence and
every optional one is marked unit-tested only; all required
S01–S18 rows have a non-open disposition; normal/release coverage passes; and
the independent review approves the candidate. Unavailable evidence blocks the
release claim without reducing the acceptance criteria.
