# Security model and acceptance matrix

Design baseline, 2026-09-22, for the D01–D04 free preview. These controls are
requirements to implement and test, not claims that the extension is already
secure. Read alongside the [architecture](architecture.md) and pinned
[framework contract register](framework-compatibility.md). The devtool is free,
with no tiers; every feature carries the same authentication, resource bounds and
data protections.

## Assets, actors and trust boundaries

Protect pairing credentials, approved diagnostic metadata, workspace locations,
editor responsiveness and the user's control over local process execution.
Labels, route patterns, plugin versions and trace identifiers can reveal
sensitive structure even when payloads, secrets and configuration values are
omitted.

Treat project files, manifests, application labels, network responses and
webview messages as untrusted input. Consider a crafted repository, an unrelated
loopback listener, a web page attempting to reach the connector, malformed
authenticated records, stale responses after disconnect and a compromised
renderer. The editor, installed extension bundle, host runtime and selected Deno
executable are trusted components. Confirming the native launch of a trusted project authorizes
application execution; it does not turn arbitrary input into safe HTML or a safe
extension command.

This extension is not a sandbox for a malicious selected application, another
malicious same-user extension, or a compromised OS. Application code can read
its own credentials/environment and use its granted filesystem/network
permissions. Same-user or privileged process inspection, memory dumps and
deliberate detached descendants are outside the isolation guarantee. State these
limits without describing minimized diagnostics as anonymous or guaranteed
secret-free.

| Boundary                          | Allowed crossing                                                  | Prohibited crossing                                                                         |
| --------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Workspace files → host            | Bounded descriptors from approved files, checked local paths      | Code evaluation/import, env-file ingestion, arbitrary directory crawl                       |
| Host → owned process              | Explicit task launch and fresh session credentials in environment | Credential-bearing arguments/files/settings; launch from activation or refresh              |
| Application → client              | Signed bounded protocol-v1 projections                            | Unsigned data in the diagnostic model; interpreting errors as trusted instructions          |
| Host → webview                    | Allowlisted bounded display frames                                | Pairing credentials, environment, absolute paths, raw DTOs or process output                |
| Webview → host                    | Validated selection/filter/stop/clear/topic-ID messages           | Arbitrary URL/file/command/process/network requests                                         |
| Extension → disk/network services | Packaged assets; explicit built-in documentation link in browser  | Captures, credential persistence, diagnostic uploads, background analytics or billing calls |

Application dependency downloads and application network activity belong to the
explicitly launched task; the extension cannot claim that the application is
offline. Its own diagnostic traffic is restricted to the selected IPv4 loopback
endpoint. Opening documentation sends no diagnostic query parameters or
fragments.

## Execution and workspace trust

Declare `untrustedWorkspaces.supported: false` and check `workspace.isTrusted`
inside every entry point that can read project data or start work. UI visibility
is not authorization: commands may be invoked programmatically. No discovery or
launch is triggered by gaining trust until the relevant user command is invoked.
The platform exposes trust declarations and runtime checks; this design does not
invent a separate trust store. The trust check is meaningful only while the editor enforces
Workspace Trust: with `security.workspace.trust.enabled` off (Cursor's default
since 3.33) every folder counts as trusted, so every entry point also refuses
unless that setting is exactly `true`, and turning it off stops the session.
The editor applies a change to that setting only when it restarts, and no
extension API reports the value it is enforcing. The extension therefore
activates when the editor starts (`activationEvents: ["*"]`) and records, once
per run of the editor, whether the setting was on. A run is the editor's main
process: it outlives extension-host restarts and window reloads, and only a
restart of the editor replaces it. The record lives in the extension's global
state and holds a hash of the boot, main-process id and start time, the
starting value, and whether the setting has changed since. Every entry point
refuses when the setting has changed during the run or differs from the
starting value (review R1, S1), and when the run started without the extension
active: installed or enabled while the editor ran, or a folder trusted after
the editor started, since the extension does not activate in Restricted Mode
(review T1). Activation is part of the run's start only within 30 seconds of
the editor's start; the refusal then asks for one restart. A change to the
setting in the editor's first seconds, before the extension activates, is not
detected (review T3). An editor started with `--disable-workspace-trust` disables trust
without the setting; no extension API exposes that, so it is a documented
limit.
[Workspace Trust guidance](https://raw.githubusercontent.com/microsoft/vscode-docs/main/api/extension-guides/workspace-trust.md).

Reject web, remote and virtual execution contexts even when a local extension
host is available. Recheck context and root membership before spawning and
before accepting a new session. Removing the active root or observing a loss of
trust stops the session. Do not rely on an invented trust-revocation event;
guard calls and use actual editor lifecycle/disposal behavior in qualification
tests.

Parse bounded inputs, reject duplicate keys and path escapes, and revalidate
canonical paths/recipe inputs immediately before launch. This reduces accidental
or crafted path redirection; it does not eliminate filesystem races against an
actively malicious same-user process. Never infer that `shell: false` makes a
workspace's `deno task dev` or `npm run dev` safe: the task or script is
executable project content. For Node, a project `.npmrc` is also project
content that could choose the shell, preload code into every `node` or run
`predev`/`postdev`; the launch environment overrides those settings (D06) and a
real exercise with a hostile `.npmrc` proves none takes effect. A `.npmrc` can
also choose which package's script npm runs (`workspace`, `workspaces`,
`include-workspace-root`, or through `userconfig`/`globalconfig`), which would
hand the session to an unchecked script. The launch runs
`npm --no-workspaces run dev`, and preflight refuses those keys and any key
npm could read differently from its text (`${…}`, quotes, backslashes,
sections), because the workspace runner's nested `npm` cannot take the flag
([D06 security review](d06-security-review.md), F1). User and global npm
configuration could do the same for the nested `npm` (`workspace=<name>` in
`~/.npmrc`), so a Node launch points both at unreadable paths below
`/dev/null`, which npm loads as empty. npm's builtin `npmrc` in its own
installation directory is still read and cannot be overridden from the
environment; it belongs to the verified npm, outside every workspace root, and
is trusted like the npm executable.

Generated scripts load the project's dotenv file, `.env` or the path the
project chose: every Node script, the selected `dev` included (since framework
`0.14.1`; siblings since `0.12.0`), through `--env-file-if-exists=.env`, and the Deno `dev` task of
every template that writes a dotenv (`rest`, `microservice`, `class-based`)
through `--env-file=.env`. Preflight accepts only a relative path of plain
segments there, by the CLI's own rule, so a path cannot leave the project or add
a flag or shell syntax. Both runtimes apply a dotenv value only to
a variable the environment leaves undefined, so the session ID and key the
launch sets (and the blank values siblings receive) cannot be replaced; an
exercise on each runtime, at the default and a custom path, proves pairing with
a file that sets both. `NODE_OPTIONS` is
different: the fixed npm environment leaves it undefined, so a `.env` could
preload code into every sibling. The supervisor therefore defines
`NODE_OPTIONS=""` for Node launches, while still refusing any `NODE_OPTIONS`
the extension host sends; the hostile-configuration exercise writes such a
`.env` in the root and every member and proves it does not run. This is
hardening matched to the fixed `npm_config_node_options`, not a closed `.env`
boundary: a sibling's `.env` can still set other variables (`NODE_PATH`, for
example) for that sibling's own processes. That stays within the model:
sibling sources are project code the launch confirmation authorizes, preflight
does not verify them, and siblings receive blank credentials.

Directories above the launch root are outside the project but still reach the
Node chain. `npm run` searches `node_modules/.bin` of every directory up to `/`
before the verified node, so preflight requires an executable
`node_modules/.bin/tsx` in the root and refuses a `node` or `npm` there above it
(F7). The nested `npm` looks for a workspace root by walking up from the member,
and stops at the first `package.json` whose `workspaces` include it. Preflight
makes that the root. Its `workspaces` must list `apps/*` with no `!` negation
that could drop a member, and `apps/` must hold no `package.json` or `.npmrc`
that could end the walk earlier. Because npm's workspace map can still miss a
member in ways a check cannot enumerate (an unreadable `apps/` yields an empty
map without an error), no directory above the root may have a `package.json`
that declares `workspaces`, or one that is not a regular file within the size
bound or cannot be parsed. A Setu-TS
workspace nested inside another npm workspace is therefore refused. npm's default script shell is the bare name `sh`, which
the same lookup would resolve; the fixed `npm_config_script_shell=/bin/sh` is
what prevents that, and must stay. These are checks, not locks: another user
who can write above the root can still plant a file between the last preflight
and the spawn, or during the session.

The native Launch action identifies the working directory, selected member and
all members that the root runner will start. No auto-launch, task installation,
scaffold editing, arbitrary launch arguments, attach command or
workspace-supplied executable override exists in the preview. User-level
executable configuration names a local executable and is validated before use.

## Credential lifecycle and transport

Generate a new ID/key for every launch attempt; never reuse them after failure,
expiry, Stop, reload or project switch. Session ID is treated as sensitive along
with the key. Inject through the child environment only. Remove inherited
handoff variables before constructing it; set the workspace selector only from a
validated member. Test the M98c sibling-emptying behavior with a real
multi-member launch.

The host retains key material only as required for spawn and the helper's lazy
import. Clear owned byte buffers after the initial call settles or at teardown,
drop references, and never claim secure erasure of immutable strings or child
environments. Do not use `SecretStorage`, mementos, settings, temporary env
files, webview state, terminal command history or crash reports for session
credentials.

Only the framework helper signs and verifies diagnostic requests. The host
supplies its own crypto, timers and fetch implementation; never import a
workspace-provided client, fetch shim or signing implementation. Require the
measured fetch route to connect directly to `127.0.0.1`, with
proxy/environment-proxy behavior disabled or proven bypassed in the supported
host. Do not follow redirects, consult arbitrary URL settings, forward remote
ports, fall back to `localhost`/IPv6, or connect from the webview. HMAC
authenticates, but does not encrypt, loopback HTTP.

TCP readiness probes carry no credentials and prove only that the selected port
accepts a connection. The signed initial exchange establishes the diagnostic
peer; pairing failure terminates that launch. Close all probes on every stop
path. Client validation must reject bad signatures, replay and oversized
responses before data reaches display. The public helper validates complete DTO shape and consistency; the extension
adds owned projections, session checks and retention limits. A valid MAC does not make a label safe to
render.

The pinned helper now enforces post-pairing identity, exact core DTO validation
and deep freezing. The [contract audit](d02-contract-audit.md) records the old
failures and their requalification. The extension owns minimized copies and
additional resource/session checks; it never imports private helper state or
implements a second signing protocol. Generic failures and terminal initial
pairing remain contract constraints.

Bound startup with a local 15-minute limit starting before supervisor launch.
After pairing, the local deadline is the authenticated lifetime measured from
the request's send time, so it is never later than the server's. Renew only
through the public helper's `renew()`, only while the paired status advertised
renewal and renewing can still extend the window, at most once per half
window, and never beyond the application's maximum lifetime. Decide
renewability from the authenticated `renewal` value, never from an error. On
any helper, renewal or validation failure, stop reads, clear the view/model and
stop owned processes; never retry a renewal. Do not infer a detailed failure
class from an internal error string. Client `close()` alone does not revoke the
server.

## Data minimization, display and persistence

Accept only the common diagnostics projections and construct a new display model
with named fields. Drop unknown fields before IPC; never spread raw objects into
messages. Show absent labels as opaque IDs and unresolved relationships as
unknown, and tell the user that approving names is the application's choice. Do not try to reconstruct names by reading source files, route schemas,
config values, request payloads or environment. Approving labels remains an
explicit application-side decision; the extension does not widen approval lists.

Host capture and webview rendering follow the numeric budgets in
[architecture](architecture.md). Refuse malformed input; evict valid old events
when the host budget is reached and report those evictions separately from
framework loss. Apply literal text filtering, not user regex evaluation. Bound
indexes, graph traversal, nesting depth, timers, pending calls and IPC queues as
well as primary arrays. Byte limits describe logical data volume; measure actual
heap growth and responsiveness during D03/D04 stress exercises.

Render labels using text nodes, including SVG text, with explicit clipping;
never interpolate them into HTML, CSS, scripts, URIs or Markdown command links.
Use a fixed shell and this intended CSP, substituting only extension-owned asset
source and a fresh script nonce:

```text
default-src 'none';
script-src 'nonce-<generated>';
style-src <webview.cspSource>;
img-src <webview.cspSource>;
connect-src 'none';
font-src 'none';
object-src 'none';
frame-src 'none';
base-uri 'none';
form-action 'none';
```

Ship external script/style files, disable command URIs, limit
`localResourceRoots` to packaged assets, and keep `acquireVsCodeApi()` private.
No remote assets, inline event handlers, `eval`, injected SVG markup or
workspace resource loading. CSP and text rendering are complementary controls;
resource roots alone are not a sandbox.
[Webview security guidance](https://code.visualstudio.com/api/extension-guides/webview).

Validate all incoming IPC by kind, version, generation, size, depth, rate and
allowed fields. Compare IDs against the host model before use. A valid message
may select data or stop the current session; it cannot launch, choose a URL or
read a file. Duplicate/stale acknowledgements cannot free arbitrary queued
frames. Invalidate the session/capture revision before awaiting teardown so
races cannot restore erased data. Discard a stalled panel when its reset cannot
be confirmed.

No diagnostic records, labels, selections, filters containing user text, or
session credentials are persisted in the preview. Do not use `setState`, panel
serializers, `retainContextWhenHidden`, workspace/global mementos or
local/browser storage for them. Closing the panel destroys its display; bounded
host capture survives only while the session remains active. Clear removes local
event history while retaining the cursor and topology, so it neither rereads old
retained events nor claims to erase the collector. Stop clears the full
diagnostic model and closes the panel.

Ignore application stdio rather than capture it in terminals, output channels or
files. Extension errors use fixed codes and safe exit numbers, without raw
exception text, fetch responses, environment, arguments or filesystem paths.
Synthetic test secrets can be asserted in memory, but test failure output must
not dump runtime credentials. This policy cannot prevent application code
writing its own logs/files.

## Process lifecycle and residual limits

Own only the process group created by this window's launch. Shutdown must cover
task wrappers, the workspace runner and ordinary descendants, including a root
that exited before its children. Verify ownership and group disappearance; never
treat sending a signal or observing only the root exit as successful cleanup.
Guard against PID reuse when the root exits before its group. The live
supervisor signals its own group, and the parent performs read-only membership
checks. It never escalates against a remembered PID or replacement process. After bounded graceful/forced attempts, report
incomplete cleanup and prevent a replacement launch while ownership is
unresolved. Do not persist identifiers for future automatic killing or search
for processes by port/name.

Normal Stop, deadline, project removal, app exit and deactivation share the same
cleanup path. Test group cleanup with a child ignoring SIGTERM and with a runner
that exits first. Qualification is initially Linux only; do not claim Windows or
macOS behavior from mocks. Ordinary descendants are supported; a hostile app can
escape a process group, and an OS/host crash can bypass extension cleanup. The
connector TTL limits remaining diagnostic access but does not stop the app.

On editor restart the extension has no recoverable credentials, diagnostics or
authority to kill a previous PID. An occupied port is refused with manual
recovery guidance. Crash-proof process supervision would require a separate
implementation and review; it is not an implicit property of the framework
runner.

## Acceptance matrix

All rows are **required evidence, not blanket signoffs**. The D01/D02 sections
below identify the exercised portions; remaining cases retain their milestone gates. Canonical milestone plans
must map each ID to named tests or a repeatable manual exercise. A mocked unit
pass cannot substitute for rows that require an actual editor or process tree.

| ID  | Threat or failure                                   | Required evidence                                                                                                                                                                                                                                                                                                                                                                                                     | Owner                       |
| --- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| S01 | Untrusted or unsupported context launches code      | Workspace Trust off, Restricted Mode, direct command invocation, web/remote/virtual contexts and unsupported OS refuse without process/network activity                                                                                                                                                                                                                                                               | D01; D04 editor matrix      |
| S02 | Crafted workspace escapes discovery bounds          | Malformed/duplicate-key/deep/oversized JSON and JSONC, path traversal, symlink escape, duplicate roots, invalid members and file changes during preflight fail without evaluation                                                                                                                                                                                                                                     | D01/D02                     |
| S03 | Selection/refresh starts unexpected services        | No auto-launch; native launch identifies all workspace members and the one instrumented target; selection/refresh/invalid root spawn nothing                                                                                                                                                                                                                                                                          | D02                         |
| S04 | Credentials leak or get reused                      | Real standalone and multi-member launches verify fresh values, exact encoding, sibling blanks and absence from arguments, IPC and extension persistence/output; on Node too, siblings in a Node workspace receive blank values (D06)                                                                                                                                                                                  | D02; D06                    |
| S05 | Wrong executable/task or shell interpolation        | Workspace executable overrides and path tricks refused; explicit user executable validated; fixed argument vector used; unsupported recipes fail; Node: npm must be npm's own CLI beside the verified node, a hostile `.npmrc` cannot change the shell, preload code or run pre/post scripts, and no directory above the launch root can supply `node`, `npm` or `tsx` through npm's `node_modules/.bin` lookup (D06) | D02; D06                    |
| S06 | Wrong listener wins readiness race                  | Occupied port, delayed listener, listener replacement and wrong signing key never yield live data; failed pairing requires fresh launch; probes/timers close                                                                                                                                                                                                                                                          | D02                         |
| S07 | Signed/unsigned malicious transport data reaches UI | Bad MAC/replay/redirect, body overrun/stall, unsupported version, malformed fields/enums/numbers, instance/header/DTO mismatch and cursor inconsistency rejected before display                                                                                                                                                                                                                                       | Framework + D02             |
| S08 | Proxy or browser exposes diagnostic traffic         | Instrumented supported-host fetch uses only selected IPv4 loopback even with proxy variables configured; browser-Origin requests rejected; webview has no fetch route                                                                                                                                                                                                                                                 | D02/D04                     |
| S09 | Error handling misstates identity or expiry         | Non-200/timeout/invalid DTO use fixed neutral failure; local deadline is never later than the server's; renewal only while advertised and extendable, never retried; no private error-string matching                                                                                                                                                                                                                 | D02; renewal in D03b        |
| S10 | Close leaves owned children alive                   | Real standalone/workspace tree, early root exit, SIGTERM-resistant child, startup cancellation and forced cleanup exercise group disappearance and incomplete-cleanup state; the Node npm → tsx → node chain and an externally killed npm leave no group member (D06)                                                                                                                                                 | D02; D04 editor matrix; D06 |
| S11 | Late callbacks resurrect records                    | Races between Stop/Clear, polling, pairing, project change, panel reload and new session cannot restore old generations or undo clear                                                                                                                                                                                                                                                                                 | D02/D03                     |
| S12 | Labels/links execute or exfiltrate                  | HTML/SVG/script, command/file/data/http URLs and control characters stay inert; actual packaged webview CSP blocks connections/resources; only fixed documentation topic destinations open                                                                                                                                                                                                                            | D03                         |
| S13 | Compromised renderer gains host authority           | Unknown/oversized/deep/flooded/stale IPC and arbitrary path/URL/command requests rejected; protocol provides no launch/file/network primitive                                                                                                                                                                                                                                                                         | D03                         |
| S14 | Bounded arrays hide unbounded work/memory           | Flood events, snapshots, watchers, filters and unacknowledged frames; prove scheduler/queue/index limits, explicit loss counters and responsive editor                                                                                                                                                                                                                                                                | D01–D03; D04 stress         |
| S15 | Clear/Stop/reload retains sensitive data            | Inspect host store, rendered DOM, pending frames and extension storage; Stop removes all capture, Clear does not rewind cursor, no panel/session restoration after reload                                                                                                                                                                                                                                             | D02/D03                     |
| S16 | Crash creates misleading cleanup claims             | Force host termination; document surviving process behavior and TTL, verify no silent reconnect or persisted-PID kill, then clean test processes externally                                                                                                                                                                                                                                                           | D04                         |
| S17 | Packaging changes trust assumptions                 | Install the VSIX in Code OSS and Cursor; verify bundled helper provenance, no workspace module resolution, no Deno globals in host, no unexpected egress, and package contents/dependency pins                                                                                                                                                                                                                        | D04                         |
| S18 | Loss/partial data presented as complete             | Late/missing parents, null timings, truncation, ring gaps, collector drops, host evictions and page clipping have distinct visible treatment                                                                                                                                                                                                                                                                          | D03                         |

## Completion and changes to this model

D02 has local instance-binding, real launch and cleanup evidence plus a separate
AI review of the exact implementation commit; see [the report](d02-security-review.md).
D03 has local Code OSS, production-artifact and renderer/bridge evidence plus
its own [review](d03-security-review.md). D04 must attach installed-VSIX and
additional editor/OS compatibility evidence to the acceptance matrix. No row is
marked passed by this documentation update.

Recording, export/import, remote access, arbitrary attachment, custom TTLs,
application log viewing and health/config/job introspection each require an
explicit extension of this model before implementation. The devtool has no
licensing or entitlement service; adding one would itself need an extension of
this model.

The [addon assessment](framework-addons.md) gives each of the five inspection
areas its own source findings and proposed acceptance evidence. That evidence is
additional to S01–S18 and remains unexecuted. Health deadlines do not cancel
callback work; job observation is not durable enumeration; configuration origins
must be captured without values; explanations must observe rather than rerun
authorization; and trace propagation does not authorize cross-service access.
Define and review each new producer/projection/transport boundary before adding
its devtool feature. No raw service result becomes acceptable merely by passing
through the authenticated M98 connection.

## D01 implementation evidence

[D01 validation](d01-validation.md) records the bounded parser/filesystem and
refresh tests, context-policy tests, and actual trusted/restricted Code OSS runs.
This covers D01 portions of S01/S02/S14 only. The development host can activate
an extension in Restricted Mode despite its manifest declaration; the runtime
command gate still refuses discovery. Packaged-install activation behavior,
launch preflight races, transport, process cleanup, webview and stress gates
remain unverified until their owning milestones. No full S01–S18 row is closed.

## D02 implementation and review evidence

[D02 validation](d02-validation.md) records the qualified framework pin, local
unit/integration coverage and real Code OSS runs. It covers D02 portions of
S01–S11/S14–S15: explicit full-scope launch, prepared recipes, fresh handoff and
sibling isolation, hostile signed identity/state/MAC responses, body/proxy/abort
controls, memory limits, cursor-preserving Clear and process cleanup. These are
implementation test results, not closure of the whole matrix.

The packaged Linux supervisor receives credentials only in its startup
environment. Its bounded private start IPC carries ordinary app environment and
launch metadata, but no pairing ID/key. Node bootstrap/injection variables are
removed. The optional `NODE_V8_COVERAGE` host variable is forwarded for test
instrumentation; coverage records code execution, not environment values or
captured diagnostics. Production does not enable instrumentation itself.

Signals originate from the still-live group leader. The parent never signals a
remembered PID; uncertain identity/membership or surviving processes yield
Cleanup required and block launches until read-only disappearance is confirmed.
Tests include IPC loss, early root exit, a SIGTERM-resistant descendant and
simulated ownership failures. They do not guarantee recovery from a SIGKILL of
the supervisor or deliberately detached descendants.

Before merge, an independent security review must name the implementation commit
and inspect these boundaries and their evidence. Renderer/DOM/bridge cases wait
for D03; published dependencies, installed VSIX and the full editor/platform
matrix wait for D04. No full S01–S18 row is closed by this implementation report.

The separate-reviewer gate for the current D02 implementation is now satisfied
within the local Linux scope, as recorded in [D02 security review](d02-security-review.md).
This does not close the entire acceptance matrix or qualify D03/D04 features.
Runtime/security-boundary changes require renewed review.
