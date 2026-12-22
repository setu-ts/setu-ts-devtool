# Independent D04 security review

D04 is reviewed commit by commit as it lands on `feat/d04-preview`; the final
review of the candidate VSIX follows the plan's step 6.

## Pin move to v0.12.0 — 2026-11-11

Reviewer: a separate review agent, not the author of the change. It modified no
tracked file and made no commit, push or external action.

### Decision

**Approve.** No blocking finding. The reviewer assessed `origin/main..ce7e599`:
the contract pin moved to the framework `v0.12.0` release commit `5b5d0d0f`,
the supervisor's `NODE_OPTIONS=""` for Node launches, discovery of workspace
manifest version 2, the per-template Deno task catalog, and the tests and
documents.

### Revision audited

- Branch `feat/d04-preview`, `origin/main..ce7e599`.
- Framework `v0.12.0` (`5b5d0d0f`, tag object `661aa1de`), compared with
  `v0.11.0` (`446d9472`) on every surface the devtool depends on.
- Node 24.22.1, npm 11.19.1, Deno 2.9.6.

### Evidence

- `npm run check`, `npm run format:check` and `npm run test:coverage` (107
  tests) passed; every `src` file is at or above 90%.
- **Framework diff.** The diagnostics plugin changes only its version; the
  collector is unchanged; the Node listener now evicts idle untrusted sockets
  first; `common` adds an optional in-process `IApplication.dispatch` the
  devtool does not use. The development entry wraps startup in `boot()` and
  still reads only `SETU_DEVTOOL_SESSION_ID` and `SETU_DEVTOOL_SESSION_KEY`.
  The runner adds a 1 s readiness-probe timeout; sibling blanking and the
  grouped spawn are unchanged. Version-2 member fields (`rpc`, `inspectPort`,
  `vitePort`) concern processes the devtool never launches.
- **`.env` (S04, S05), confirmed by running.** Node `--env-file-if-exists` and
  Deno `--env-file` keep any variable the environment defines, including an
  empty one. Through the full workspace chain (supervisor → npm → `sh` →
  `scripts/dev.mjs` → nested npm → `sh` → `tsx watch` → node), a `.env` in the
  root and every member setting `NODE_OPTIONS=--require …`, a session pair, a
  member name and `NODE_PATH` left the three session variables and
  `NODE_OPTIONS` as the launch set them, and the preload never ran. With
  `NODE_OPTIONS` unset by hand, the preload ran in the sibling. With the
  supervisor line removed from the built bundle, the hostile-configuration
  exercise failed ("a hostile setting ran code"); restored, it passed.
- **Discovery (S02).** Versions 1 and 2 match the framework's own reader;
  `inspectPort` and `vitePort` are range-checked and, unlike the framework, also
  collision-checked, so a hand-edited collision fails closed. `broker`,
  `brokerUrl`, `rpc` and `devBasePort` are neither read nor projected.
- Copies of the published `cli@0.12.0` scaffolds paired with a hostile `.env`
  (Deno with a wrong session pair, Node with a preload); the preload did not
  run.

### Findings

- **L1 (low, S05/S17, fails closed): fixed.** The Deno catalog loop treated
  every CLI failure as an expected refusal, and passed `--style` to templates
  that do not take it, so the minimal project was never scaffolded. A rest or
  microservice failure would have dropped the `--env-file` task unnoticed, and
  preflight would then refuse those projects. The loop now passes `--style`
  only to `rest` and `microservice`, expects exactly the full-stack starter's
  refusal (exit status 2 and its message), and stops preparation on any other
  failure. With the expected message altered, preparation fails naming the
  template. The workspace scaffold in the same step now passes an explicit base
  port, because the CLI refuses a bound one and the port reaches only the
  manifest.
- **L2 (low, documentation): fixed.** The documents tied the `--env-file` Deno
  task to the class-based template only; `rest` and `microservice` write it in
  either style too. Corrected in the contract register, the security model, the
  plan and the test comments.
- **I1 (informational): documented.** `NODE_OPTIONS=""` closes one variable,
  not every `.env` variable: a sibling's `.env` can still set `NODE_PATH` and
  similar for its own processes. `docs/security.md` now says so; sibling
  sources are project code the launch confirmation authorizes, preflight does
  not verify them, and siblings receive blank credentials.
- **Weak test (low): fixed.** The Deno `.env` exercise would also have passed
  if the file were never loaded. Its `.env` now supplies the application's
  `PORT`, which the launch leaves unset, and the exercise asserts the
  application listens there. A control that removes `--env-file` cannot run,
  because preflight refuses a task outside the catalog; the assertion rests on
  `PORT` having no other source.

These fixes were made in the authoring session after the review and were not
reviewed again.

### Limits

The reviewer read the framework diff only on surfaces the devtool depends on,
did not run the VS Code host tests, and could not re-verify the unmodified
published Deno workspace because port 3000 was held by an unrelated local
application. It did not check Deno's `.env` loading inside the launched
application itself; that behaviour was measured separately.

## Candidate `2a4d9b6f` — 2026-11-16

Reviewer: a separate review agent, not the author of the change. It modified no
tracked file and made no commit, push or external action.

### Decision

**Approve with findings, for Code - OSS 1.138.0 only.** No credential,
transport, trust-gate, persistence or egress defect in the candidate
(`2a4d9b6f1f457a16d944f3636c7e7dc5d54865072d780deeb0caa924c3c38e89`): its
manifest, bundles and the four `src` changes. The findings are in the
qualification harness and the evidence gate. Two of them (F1, F2) block closing
the Microsoft VS Code rows; D04 stays not releasable.

### Revision audited

`feat/d04-preview` at `c1f9305`; candidate rebuilt by the author from `463db11`
(identical archive).

### Evidence the reviewer re-ran

- `sha256sum` of the candidate matched the record and the `.sha256` file; the
  audit passed again; the archive was inspected directly (nine entries,
  manifest-only `package.json`, notices with registry URL and integrity,
  imports only `vscode` and `node:`, no `eval`, no persistence API).
- `node scripts/release/host-lanes.mjs --product code-oss --trusted --restricted`:
  six PASS lines, records at `c1f9305` with the candidate hash.
- `npm run check:d04-evidence`: 15 pass, 0 fail, 9 open (all Microsoft VS
  Code). `npm run test:release-unit` 152/152 and `npm run test:coverage`
  107/107, every file at or above 90%.

### Findings

- **F1 (blocking for the VS Code rows): product identity is not checked.**
  `--product` names only the output; the running editor's `product.nameLong` is
  never compared with it, and `buildKey` is unused. Microsoft VS Code's binary
  is not an `…/electron*/electron` path, so editor-process ownership, the
  survivor gate and runtime identity would silently weaken on it.
- **F2 (blocking for the VS Code rows): the checker ignores a row's product
  and context.** Code - OSS records copied to the VS Code paths made the
  checker report releasable. It also trusts the `.sha256` file instead of
  hashing the archive.
- **F3 (medium, S08): one proxy-canary connection per egress run is not
  attributed** by the trace, and threads that exit before the first `/proc`
  snapshot default to "editor".
- **F4 (medium, S11/S15/S16): the "nothing restored" checks run before the
  product activates** (status `null`), and reject only the exact text
  "Setu: Live".
- **F5 (medium, S18/S14): the stress gate does not require every quality
  indicator**; collector drops and node and edge clipping were zero.
- **F6 (low/medium, S12): the installed hostile-label exercise is a no-op**:
  unapproved labels never reach the renderer.
- **F7 (low, S09): the ledger claims installed failure wording no record
  shows.**
- **F8 (low, S03): no installed lane checks that selection starts nothing.**
- **F9 (low, documentation): the framework-contract link is pinned at
  `d7a04734` (v0.10.0), whose document predates Node support**; fixing it
  changes the bundle.
- **F10 (low, process ownership):** `stopOwned` signals remembered PIDs
  without rechecking start time; `revalidatedCleanup` lacks a `pgid <= 1` and
  own-group guard; normal cleanup counts processes by working directory only;
  the CDP port is not checked free.
- **F11 (informational):** lane wiring is excluded from coverage; `bounds` is
  empty in every record; refusal records come from a source-built checker; the
  validation record says 131 reproducibility files where the record says 132;
  the README's remote list lacks the "unit-tested only" note for WSL,
  containers and Codespaces; evidence holds absolute paths and must be
  sanitized before any upload.

The documented deviations were judged justified (no test runner,
restricted copy outside trusted folders, 750 ms bound) or acceptable once F1,
F3 and F4 are fixed (close and restart, proxy attribution, refusal file rule).

### S01–S18 dispositions (Code - OSS)

Closed: S01–S07, S10, S11, S13–S16. Insufficient: S08 (F3), S09 (F7), S12 (F6),
S18 (F5). Open: S17 (Microsoft VS Code, after F1 and F2). Every row the plan
requires on both products stays open for Microsoft VS Code.

### Limits

Only the trusted and restricted lanes were re-run; virtual, web, egress, crash
and stress were judged from their records and the code; reproducibility and
published preparation were not re-run; F1's effect on Microsoft VS Code is from
reading the code. Evidence records are unsigned JSON whose integrity depends on
whoever runs the harness.

### Author's resolution — 2026-12-03

Not a review: the author's response, for the next independent review to
verify. Fixes in `5857912` and `bc8c2f3`; new candidate
`21bbdbbf63d0b4e6999938abc8ffc39aa987d5dc2526bec04ee64cf7e8dd60cc` (F9 changes
the bundle and the README). Every Code - OSS lane passes against it from
`bc8c2f3`; see [d04-validation.md](d04-validation.md).

- **F1 — fixed, unproven on Microsoft VS Code.** Each lane compares the
  running editor's `appName` with the product named on the command line and
  records `buildKey`; editor ownership also matches the product's own resolved
  ELF executable and its `chrome_crashpad_handler`, not only an Electron path.
  Unit-tested with Microsoft VS Code's process layout; no Microsoft VS Code is
  installed here.
- **F2 — fixed.** Each row's record must name the row's product, context and
  editor identity with complete versions; the checker hashes the archive and
  requires the `.sha256` file to agree; two products reporting one build fail.
  The copied-records attack is a unit test.
- **F3 — fixed.** Each proxy-canary connection is attributed while open to the
  process holding its socket; the product's fails, an unattributed one fails.
  Threads are grouped from the trace's own `clone`/`fork` calls. The real
  editor showed two more facts: the editor CLI's `--install-extension`, which
  runs untraced, opens an empty proxy connection of its own (reproduced alone),
  so the install now gets no proxy variables; and Chromium can abandon a
  connection before `/proc` names it, so such a hit passes only when a traced
  platform `connect()` to the proxy port accounts for it, one for one.
- **F4 — fixed, differently than first written.** The status item appears
  only on a session's first state change, so after activation it may be
  absent. Each restart and reopen runs Refresh, then requires the Select quick
  pick's project list (only the activated product can show it), then no status
  item or exactly "Setu: Idle", and no panel.
- **F5 — fixed, with one maintainer-approved exception.** The gate requires
  framework loss, host evictions, snapshot truncation and clipped nodes,
  relationships and timeline records; a 64-plugin overlay produces the
  clipping, and quality is read only from a full unfiltered page. Collector
  drops stay zero: the framework drops only on its own internal failures,
  which no request can cause; unit tests cover their display.
- **F6 — fixed.** The fixture overlay patches the generated `setu.config.ts`
  to approve its hostile route paths as labels (the entry, which preflight
  compares, is untouched); the trusted lanes see each shown as literal text
  with no script, image or global effect.
- **F7 — fixed.** The restart session launches against an occupied
  diagnostics port and records "Setu: Failed" with the neutral Setu-TS message
  on both runtimes.
- **F8 — fixed.** After Select every port is closed, no supervisor runs, and
  any process working in the fixture must be editor tooling under the
  extension host (the JSON language server, in practice); it is recorded.
- **F9 — fixed.** The link is pinned at `5b5d0d0f` (v0.12.0); the README says
  WSL, containers and Codespaces are unit-tested only.
- **F10 — fixed.** `stopOwned` rechecks start times; `revalidatedCleanup`
  refuses group 1 or below and the harness's own; trusted lanes require every
  application process recorded while Live to be gone; each run takes a free
  CDP port.
- **F11 — partly.** Records carry measured bounds and the editor runtime; the
  record's file count is corrected. Unchanged: lane wiring stays outside
  coverage; refusal records still come from the preparation run; evidence
  holds absolute paths and must be sanitized before any upload.

**2026-12-05 — second product.** The maintainer replaced Microsoft VS Code
with Cursor 3.32.24 (VS Code 1.147.0 base). That exercises F1 and F2 on a
second, distinct build: Cursor identifies as "Cursor", reports its own
`buildKey`, and its processes are owned by the profile argument and parentage.
New candidate `7490640f3dc33b813682fd6d11dbb06c66e3de7a942d66360f39895881d32260`
(the README changed); every Code - OSS and Cursor row passes from `fecd07f`,
24 pass, 0 fail, 0 open. Cursor-specific facts for the reviewer: it runs with
its own `--classic` and `--skip-onboarding`; it stays up after its last
window, recorded and not failed, while the product's own processes and ports
must still be gone; it raises its own trust prompt in Restricted Mode, which
the driver declines by exact text and records; its product trusts
`github.com`, so the documentation link opens without a dialog, which the lane
derives from the running editor rather than from the product's name.

**2026-12-17 — Cursor 3.33.38 and Workspace Trust.** Cursor updated itself
and ships `security.workspace.trust.enabled` off, under which every folder
counts as trusted. At the maintainer's decision the product now refuses
unless that setting is exactly true (`473527d`, the one product change since
the last review; unit and activation tests prove it, and the new trust-off
row proves it installed on both products). Two harness facts the reviewer
should know: Code - OSS 1.138 keeps trust in application-shared storage
outside the profile, so earlier Code - OSS runs had read the user's real
trust list (`~/Projects` trusted) and ran trusted lanes with trust off; each
run now has its own `--shared-data-dir` and trust on, with its folder seeded
as trusted. And fixtures now resolve as of the release set's publication
(`npm --before`), after `tsx` 4.23.16 floated into a fresh preparation. New
candidate `682c03fedeb046bb976f172c5f625c6a6a363382eab617a0f262eced85612d0c`,
26 pass, 0 fail, 0 open from `0a69ddb`. An editor started with
`--disable-workspace-trust` disables trust without the setting and is not
detectable by an extension; it is documented.

Also found on the real editor and fixed in the harness: the palette lists
commands as of the query's last change (now re-entered while polling); Select
can open before discovery finishes (now reopened until the project is listed);
a live render can swallow a row click (now repeated); a stress run that failed
left its frame probe running.

## Candidate `682c03fe` — 2026-12-21

Reviewer: a separate review agent, not the author of the change. It modified
no tracked file and made no commit, push or external action; its scratch files
and its own evidence records are under `.tmp/review-682c03fe/`.

### Decision

**Blocked by one finding, R1 (medium, S01).** R1 is a real-path bypass of the
Workspace Trust refusal that `473527d` introduced, confirmed by running the
installed candidate on both Code - OSS and Cursor. Its fix changes the bundle,
so it means a new candidate. Apart from R1 the reviewer would approve this
candidate for Linux x64 Code - OSS 1.138.0 and Cursor 3.33.38 in its editor
window: R2–R4 are low and do not block, F1–F11 are resolved as below, and
every S01–S18 row other than S01 can be closed.

### Revision audited

`feat/d04-preview` at `7dca62f` (`origin/main...HEAD`); candidate
`682c03fedeb046bb976f172c5f625c6a6a363382eab617a0f262eced85612d0c`, built from
`0a69ddb`. `0a69ddb..7dca62f` changes only `docs/d04-security-review.md`,
`docs/d04-validation.md` and `plans/d04-release.md`; the packaged readme
differs from `README.md` only in the LICENSE link vsce rewrites. Code - OSS
1.138.0 (`7debcd0e`, Arch `code 1.138.0-2`, Electron 42.11.18); Cursor
3.33.38 (`a8bfc87b`, VS Code 1.147.0, Electron 40.10.6).

### Findings

- **R1 (medium, S01, blocking): turning Workspace Trust on without the
  restart the editor asks for lets the product run in a folder that was never
  trusted.** `src/extension.ts:34-41` reads `security.workspace.trust.enabled`
  live on every check; `src/extension.ts:207-221` acts only when it turns off.
  The setting is application-scoped (`scope:1` in the 1.138 workbench) and
  takes effect only after a restart ("A setting has changed that requires a
  restart"). Until then the trust service still treats every folder as trusted
  (`vscode.workspace.isTrusted` stays `true`) while the product reads the new
  `true`, so every guard passes. This is the path the README tells Cursor users
  to take (step 1: set it to `true`); a user who cancels the restart dialog
  gets full discovery and launch in an untrusted folder. The unit test encodes
  the bypass as expected (`test/unit/editor.test.ts:320` sets trust on while
  the fake keeps `isTrusted` true, then discovers and launches). Input: fresh
  isolated profile with trust off (the harness's `trust-off` context), a copy
  of the `d04-deno` fixture not recorded as trusted; Refresh, then set
  `security.workspace.trust.enabled: true` in the profile's `settings.json`,
  cancel the restart dialog, then Refresh, Select, Launch. Observed on both
  Code - OSS and Cursor: before, the view shows "Turn on Workspace Trust …";
  after, it lists `d04-deno` ("Dev task found"), Select offers it, and Launch
  opens "Diagnostics port (4919 is the scaffold default)" (stopped there,
  never confirmed the launch modal). Probe:
  `.tmp/review-682c03fe/trust-restart-probe.mjs`. Confirmed by running, on
  both products. Suggested fix: record the setting at activation and refuse
  unless both the activation value and the current value are exactly `true`;
  after any change to it, refuse with a "restart the editor" message until the
  next activation. Add a unit test and an installed "turned on, not restarted"
  row. Until fixed, `README.md:25` ("refused before the extension reads your
  project") and `docs/security.md:59` ("every entry point also refuses") are
  wrong.
- **R2 (low, evidence data boundary; S01 rows, plan "sanitized" evidence):
  the trust-off row records the whole machine's process list.**
  `scripts/release/host-lanes.mjs:1484` stores
  `snapshot: await host.procSnapshot()` in `driven`, and `trustOffLane`
  spreads `...run` into the record. Observed: `hosts/{code-oss,cursor}/trust-off.json`
  are about 380 KB each, holding about 860 processes in both the author's
  records and the reviewer's — other users' and applications' full command
  lines (browser, system services), 76 with home paths, and ten matching
  credential-like words (token, key, auth and the like; not printed). Every
  other row keeps only fixture-relevant processes. Fix: reduce the snapshot to
  the editor's and the fixture's processes before writing the record.
  Confirmed by running. Not blocking, because `.tmp` evidence is not committed
  and is uploaded only after sanitization, but it enlarges what that
  sanitization must catch.
- **R3 (low, harness isolation; S17 rows): neither product's run is fully
  isolated, though `docs/d04-validation.md:59` says "fresh, isolated
  profile".** Cursor uses the user's real `~/.cursor` regardless of
  `--user-data-dir`: during the reviewer's Cursor run (14:26–14:27) it wrote
  `~/.cursor/projects/<fixture path>/{mcps,terminals}`,
  `~/.cursor/projects/.agent-data-cleanup-2026-12-21`,
  `~/.cursor/sandbox-policies`, `~/.cursor/shell-integration/zsh/*` and
  `~/.cursor/skills-cursor/*` (the author's earlier runs left entries dated
  2026-12-05 and 2026-12-17). It reads `~/.cursor/argv.json`, here with
  `enable-crash-reporter: true`, and would load a global `~/.cursor/mcp.json`
  (none here). Code - OSS reads `~/.vscode-oss/argv.json`; its shared trust
  store is isolated now (the user's
  `~/.vscode-oss-shared/sharedStorage/state.vscdb` hash `315217b7…` was
  unchanged after every run). No trust or setting state leaked into a result
  and no user settings file changed. Fix: run each product with an isolated
  `HOME`, or state the limit in the validation record. Confirmed by running
  (file mtimes).
- **R4 (low, S08 harness): the egress classifier would not attribute traffic
  from the product's helper processes to the product.**
  `scripts/release/audit-network.mjs:82` and
  `scripts/release/host-lanes.mjs:827` give every task that is neither the
  extension host's own threads nor below a supervisor the role `editor`. The
  product's helper children spawned directly by the extension host
  (`deno --version`, `node --version`, `node npm-cli.js --version`;
  `src/launch/executable.ts:106,129`) fall there, so a regression making one
  connect remotely or through the proxy would be tallied as platform traffic,
  not a violation. Today they run with fixed arguments and a PATH-only
  environment (no proxy variables). Fix: give every descendant of the
  extension host that is not editor tooling the extension-host role. Found by
  reading the code, not run.
- **Informational.**
  - I1: the checker does not tie a record to the candidate's source commit:
    the reviewer's records from `7dca62f` mixed with `0a69ddb` records passed
    26/0/0. Records are unsigned; this is the known limit.
  - I2: no record states the trust setting, but with `473527d` a trusted lane
    passes only if `security.workspace.trust.enabled` is true and the folder
    trusted, so the trusted rows are now self-checking. The earlier
    `~/.vscode-oss-shared` fault is fixed by `--shared-data-dir`, a real 1.138
    option in `main.js`; Cursor keeps trust in application storage (scope -1,
    in the profile) and Code - OSS in shared storage (scope -2), both matching
    `seedTrust`.
  - I3: in Cursor, the very extension host that ran the product (the
    supervisor's parent, `survivorRecords[].extensionHost: true`) stays up
    after the window closes, in the author's records and the reviewer's;
    whether the product deactivated there is not shown. Application processes
    are gone and ports closed, which is all the README claims.
  - I4: the README is slightly broader than what was exercised: "Node 24
    (24.22.1 or later)" was exercised only on 24.22.1; Cursor was qualified
    only with `--classic --skip-onboarding` ("in its editor window" covers
    that; a default launch was not exercised).
  - I5: the bidi-control hostile label is filtered out of the installed
    exercise (the webview suite covers it); `bounds` is still empty for trusted
    and crash records (F11 partly done).

### F1–F11 of the `2a4d9b6f` review, verified

- F1 resolved: `attachAnd` compares the running `product.nameLong` with
  `--product`; runs recorded "Code - OSS" and "Cursor" with distinct
  `buildKey`s; Microsoft VS Code is no longer claimed.
- F2 resolved, confirmed by running: Code - OSS records copied to the Cursor
  paths fail ("product … not cursor", "report one build"); fixing the product
  field still fails on the identified editor; one byte appended to the archive
  fails the hash.
- F3 resolved in code and records: proxy hits are attributed while open via
  `socketOwner`, thread groups taken from traced `clone`/`fork`; the records
  attribute every hit to the editor (1 on Code - OSS; 25 on Cursor, to
  `cursor.sh`, `gvt1` and `x.ai` hosts). Not re-run; R4 is a residual gap.
- F4 resolved, confirmed by running: restart and reopen require the activated
  Select list first (`atStart.activated.projects` 1 or 2 on both products,
  status `null` or Idle, no panel).
- F5 resolved with the maintainer's collector-drops exception: the stress
  record shows every other indicator non-zero. Not re-run.
- F6 resolved, confirmed by running: five approved hostile labels shown as
  text, with no global, image or script effect, on both products.
- F7 resolved, confirmed by running: the occupied-port launch gives
  "Setu: Failed" with the neutral message on Deno and Node, on both products.
- F8 resolved, confirmed by running: after Select every port closed, 0
  supervisors, only the editor's JSON language server in the fixture.
- F9 resolved: the bundle and README link `5b5d0d0f`.
- F10 resolved in code: `stopOwned` rechecks start times;
  `revalidatedCleanup` refuses group ≤ 1 and its own; each run takes a free
  debugging port; recorded application processes were all gone in the
  reviewer's runs (3, 9 and 11). Crash lane not re-run.
- F11 partly, as the author states; R2 is a new evidence-size and
  data-minimization regression.

### Product change `473527d`

The trust-enabled check comes first and sits in every guard (refresh, select,
launch, inspect, the refresh callback). Turning the setting off stops the
session and clears the list (unit-tested; the trust-off row shows it installed
on both products: activation, the refusal in the view, Launch opening nothing,
no Setu-TS file access in the bracket, 49191 closed). The setting is
application-scoped, so a workspace `.vscode/settings.json` cannot set it. The
defect is R1. The `--disable-workspace-trust` limit is correctly documented.

### Harness changes

`seedTrust`, `--shared-data-dir`, `npm --before` (`resolvedBefore` validated
as an exact UTC time; fixtures still checked against the recorded lock), the
trust-off lane and checker row, and the per-product options are correct and
within the security model's boundaries, except as noted in R2–R4.

### S01–S18 dispositions

| ID  | Disposition                                                | Basis                                                                                                                                     |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| S01 | **Insufficient (blocked, R1)**                             | Restricted, trust-off (re-run on both products), virtual and web rows pass; R1 refutes "refuses unless exactly true" on the real path     |
| S02 | Closed                                                     | Regression 109/109; Bun-lock and nested-workspace refusal records                                                                         |
| S03 | Closed                                                     | F8, re-run on both products                                                                                                               |
| S04 | Closed                                                     | Regression; trusted lanes pair freshly on both products (re-run)                                                                          |
| S05 | Closed                                                     | Regression; PATH executables in the trusted lanes                                                                                         |
| S06 | Closed                                                     | F7, re-run                                                                                                                                |
| S07 | Closed                                                     | Regression                                                                                                                                |
| S08 | Closed, R4 noted                                           | Egress records and code; not re-run                                                                                                       |
| S09 | Closed                                                     | F7 neutral message, re-run                                                                                                                |
| S10 | Closed                                                     | Normal-cleanup and recorded-process checks, re-run on both products; I3 noted                                                             |
| S11 | Closed                                                     | F4, re-run                                                                                                                                |
| S12 | Closed                                                     | F6 re-run; CSP and documentation link from the egress records                                                                             |
| S13 | Closed                                                     | Panel IPC suite; stress-burst record                                                                                                      |
| S14 | Closed                                                     | Stress record within bounds; not re-run                                                                                                   |
| S15 | Closed                                                     | Re-run trusted lanes (Clear, Stop, restart after activation)                                                                              |
| S16 | Closed for Code - OSS                                      | Crash records and F10 code; not re-run; not claimed for Cursor                                                                            |
| S17 | Closed for this archive's package and provenance; R3 noted | Audit, hash, reproducibility record, identity checks. A new candidate after R1 needs audit, reproducibility and every installed row again |
| S18 | Closed (collector-drops exception)                         | Stress record; regression                                                                                                                 |

### What the reviewer re-ran

- `sha256sum` of the archive and its copy: `682c03fe…`; the `.sha256` file
  agrees. `npm run audit:vsix -- .tmp/release/d04/setu-ts-devtool-0.0.1.vsix`:
  pass. Direct inspection: nine entries; imports only `vscode` and `node:`; no
  `globalState`, `workspaceState` or `secrets`; URLs are loopback plus the
  three documentation links; the trust gate is in the bundle.
- `SETU_TEST_EDITOR=/usr/bin/code-oss npm run test:host:vsix -- --product code-oss --trusted --trust-off --restricted`:
  7 PASS (four trusted, normal, restricted with its control, trust-off).
- `SETU_TEST_EDITOR=/usr/bin/cursor npm run test:host:vsix -- --product cursor --trusted --trust-off`:
  6 PASS.
- `npm run check:d04-evidence`: on the author's pristine `evidence-0a69ddb`,
  26 pass, 0 fail, 0 open; on the combined tree with the reviewer's records,
  26/0/0 (see I1). The F2 tamper checks failed as they should.
- The R1 probe on both products (above).
- `npm run check` and `npm run format:check` pass; `npm run test:coverage`
  109/109, every file at or above 90% (`extension.ts` 98.66 / 92 / 100,
  `context.ts` 100); `npm run test:release-unit` 177/177, every file at or
  above 90%.

The reviewer restored `.tmp/release/d04/evidence/` to the author's set
(identical to `evidence-0a69ddb`); its own records are in
`.tmp/review-682c03fe/evidence-review-run/`.

### Limits

Not re-run: egress, crash, stress, virtual, web, reproducibility and published
preparation (judged from their records and the code). R4 comes from reading the
code only. R1 was shown by editing the isolated profile's `settings.json`, not
through the Settings UI; the editor raised its own restart dialog, which the
reviewer cancelled. The reviewer's Cursor runs wrote into the user's real
`~/.cursor` by the harness's design (R3); no settings files changed, and the
Code - OSS shared store is unchanged. Records are unsigned JSON, trustworthy
only as far as whoever runs the harness. Microsoft VS Code, Cursor's Agents
window, remote, Windows and macOS were not tested; nothing beyond the claims
was.

### Author's resolution — 2026-12-21

Not a review: the author's response to R1–R4, for the re-review to verify. New
candidate `6706a910bd9c2451aa091169af99c45e479288e24bb3cd9795a45b57e7b600de`;
every row passes from `9426121` (26 pass, 0 fail, 0 open), reproducible there.

- **R1 — fixed** (`fcc1b00`, the one product change). The extension records
  `security.workspace.trust.enabled` at activation and refuses unless it was
  exactly `true` then and still is; after any change to the setting it
  refuses with "Restart the editor to apply the Workspace Trust change." until
  the next activation. The unit test that encoded the bypass now asserts the
  refusal, and fails against the previous code. The trust-off row gains the
  reviewer's case installed on both products: the setting turned on in the
  profile, the editor's own "requires a restart" prompt declined; the view
  then asks for a restart, Launch opens nothing, and no Setu-TS file is read.
- **R2 — fixed** (`1c10c49`). The trust-off record keeps the verdict and the
  editor tooling found, not the machine's process list: 6–11 KB instead of
  about 380 KB.
- **R3 — fixed** (`1c10c49`). Each run has its own `HOME`, so Cursor's
  `~/.cursor` and both editors' `argv.json` are the run's; Deno's cache stays
  the user's, so the application runs as it does for them. A fingerprint of
  the user's `~/.cursor`, `~/.vscode-oss` and `~/.vscode-oss-shared` was
  identical before and after the full run.
- **R4 — fixed** (`1c10c49`). Egress traces `execve`; a process the extension
  host starts, not through a supervisor, that runs `deno` or `node` takes the
  extension host's role, so its traffic counts as the product's. Editor
  tooling (Electron, `git`) keeps the editor's role. Unit-tested.

Two driver defects surfaced while rerunning Cursor's egress lane and are fixed
in the harness: Select retried without refreshing, so one slow discovery left
the pick empty (`b1b3076`); and refreshing on each retry let an earlier
Refresh land after the pick and clear the selection, so Launch failed
(`9426121`). Neither touches the product.

## Candidate `6706a910`: re-review, 2026-12-21

The independent re-review follows, recorded verbatim.

### Decision

**Blocked by one finding, S1 (medium, S01).** R1 is only partly resolved. The fix in `fcc1b00` blocks the exact sequence R1 described. Two other real-path orderings still reach discovery and the launch prompt in a folder that was never trusted, and both were confirmed by running the installed candidate on Code - OSS and on Cursor. R2, R3 and R4 are resolved. The candidate itself is authentic and reproducible, and every gate and every lane I reran passes. Fixing S1 changes the bundle, so it needs a new candidate.

Reviewer: a separate review agent. It did not write this change. It modified no tracked file and made no commit, push or external action. `git status` at `f05926e` is clean. Its scratch files are under `.tmp/review-6706a910/`. Its rerun records replaced the matching rows in `.tmp/release/d04/evidence/`; the author's set is still intact in `evidence-9426121`.

### Revision audited

- Branch `feat/d04-preview` at `f05926e`, reviewed over `5bea182..f05926e`.
- Candidate `6706a910bd9c2451aa091169af99c45e479288e24bb3cd9795a45b57e7b600de`, built from `9426121`.
- `9426121..f05926e` changes only `docs/d04-security-review.md`, `docs/d04-validation.md` and `plans/d04-release.md`.
- The only product change is `fcc1b00` (`src/extension.ts`, `src/editor/context.ts`). Everything else is harness, tests and docs.
- Editors: Code - OSS 1.138.0 (`/usr/bin/code-oss`) and Cursor 3.33.38 (`/usr/bin/cursor`, `--classic --skip-onboarding`).

### What the reviewer ran

- **Hash.** `sha256sum` of `candidate-6706a910.vsix` and `setu-ts-devtool-0.0.1.vsix` both give `6706a910…`, and the `.sha256` file agrees. The unpacked archive has 9 entries, no `activationEvents` field, and the R1 refusal string in `dist/extension.cjs`.
- **Fresh canonical build.** `.tmp/review-6706a910/scripts/rebuild.mjs` extracts `git archive 9426121` into `.tmp/review-6706a910/repro`. It builds a manifest from that commit's tree and runs the repository's own `replicaBuild`: `npm ci`, prepare both framework sets from `.tmp/framework-checkout` at `5b5d0d0f`, release build, `vsce`, under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH=1797853773`. The result is byte-identical: `6706a910…`.
- **Gates, all exit 0:**
  - `npm run check` and `npm run format:check` pass.
  - `npm run test:coverage`: 110/110. Every file is at or above 90% branch, function and line. `extension.ts` is 98.69 / 91.17 / 100; `context.ts` is 100.
  - `npm run test:release-unit`: 182/182, every file at or above 90%.
  - `npm run build` passes.
- **Lanes:**
  - `SETU_TEST_EDITOR=/usr/bin/code-oss npm run test:host:vsix -- --product code-oss --trust-off --trusted --restricted`: 7 PASS (four trusted, normal cleanup, restricted, trust-off).
  - `SETU_TEST_EDITOR=/usr/bin/cursor npm run test:host:vsix -- --product cursor --trust-off --trusted`: 6 PASS.
  - Both new trust-off records show the product activated, then the "Turn on Workspace Trust" refusal, then the "Restart the editor to apply the Workspace Trust change." refusal. Launch opened no modal and asked for no input, and there were 0 file violations. The records are 6.4 KB and 11.4 KB.
- **Evidence checker.** `npm run check:d04-evidence` on the combined tree (the reviewer's 13 rows plus the author's other rows): releasable, 26 pass, 0 fail, 0 open.
- **R1 bypass probes**, `.tmp/review-6706a910/scripts/r1-bypass-probe.mjs`, run on both products. Results are in `.tmp/review-6706a910/probe-*-{lazy,ehrestart2}.log`. See S1.
- **R3 isolation check.** I took a path, size and mtime listing of `~/.cursor`, `~/.vscode-oss`, `~/.vscode-oss-shared`, `~/.config/Cursor` and `~/.config/Code - OSS` (422,031 entries) before and after all of my editor runs (4 probe runs per product plus both lane sets). There was zero difference. The Cursor processes ran with `HOME=<scratch>/home`. No process started by the reviewer survived: none was left with the `.tmp` profile paths, and the recorded survivors were gone.

### Findings

- **S1 (medium, S01, blocking): the trust-setting check is tied to the extension's activation, not to the window's start, so a declined restart can still be bypassed.**
  - **Where:** `src/extension.ts:37-42`, where `trustAtActivation` is read when `activate()` runs, and `src/extension.ts:214-217`, where `trustChanged` is set only by a change seen while the extension is active.
  - **Why it fails:** the extension activates lazily, through the implicit `onView:setuDevtool.projects` and `onCommand:*` events, because the package declares no `activationEvents`. It can also be activated again in the same window when its extension host restarts. In both cases the first value it reads is the new `true`. The window's trust service has not applied that value, so `vscode.workspace.isTrusted` is still `true` for every folder, and every guard passes.
  - **Scenario A, change before first activation:**
    1. Fresh isolated profile with Workspace Trust off (the harness's `trust-off` context), on an untrusted copy of `d04-deno`. The Setu-TS Projects view is collapsed, and the product is not activated (`productActivated` = false).
    2. Set `security.workspace.trust.enabled: true` in the profile, and Cancel the editor's "requires a restart" dialog. The product is still not activated.
    3. Run Setu-TS: Refresh.
    4. Observed on Code - OSS and Cursor: the view lists "d04-deno · Dev task found", Select offers it, and Launch opens "Diagnostics port (4919 is the scaffold default)". The probe stopped there and never confirmed a launch.
  - **Scenario B, extension-host restart:**
    1. Same start. Refresh shows "Turn on Workspace Trust …", and the product is activated (`activatedOff` = true).
    2. Turn the setting on and decline the restart. The view shows "Restart the editor …", so the `fcc1b00` fix works up to this point.
    3. Run the editor's own command **Developer: Restart Extension Host** (no confirmation is shown), then Refresh.
    4. Observed on both products: the same discovery, Select and launch prompt as in Scenario A.
  - **Other routes in the same class (inferred, not run):** an extension-host crash and recovery, and installing or enabling the extension in a window that is already running.
  - **The fix's own test assumes the flaw:** `test/unit/editor.test.ts:335` ("After the restart (a new activation with trust on) it works").
  - **The new trust-off lane cannot see it:** `drive-editor.mjs` `trustOffWorkflow` always activates with trust off before turning it on.
  - **Docs this makes wrong:** `README.md:25` ("refused before the extension reads your project"), `docs/security.md:59` ("every entry point also refuses"), and the R1 "fixed" claims in `docs/d04-validation.md:23-26` and `docs/d04-security-review.md`.
  - **Suggested fix.** No extension API reports whether the window's trust service is enforcing, so the product has to establish the value at the window's start, across extension-host restarts:
    1. Activate eagerly (`"activationEvents": ["*"]`; `onStartupFinished` leaves a window open).
    2. Record the startup value keyed to the window, not to the extension host. For example, store `{ vscode.env.sessionId, enabledAtStart }` in `context.workspaceState`. That is one boolean with no project data; the author must first confirm that `sessionId` survives an extension-host restart and changes on reload or restart.
    3. Refuse when the current session has no record made at startup, or when its record says off, or after any change.
    4. If that is not acceptable, narrow the claim in the README and `docs/security.md`: the setting must already be on when the editor starts, a declined restart is not detectable after an extension-host restart or a late first activation, and this becomes a documented limit like `--disable-workspace-trust`.
    5. Either way, add installed rows for "turned on before first activation" and "turned on, then Developer: Restart Extension Host", and correct the unit test at `test/unit/editor.test.ts:335`.
  - Confirmed by running, on both products.

- **S2 (informational, S08 harness).** `scripts/release/audit-network.mjs:306` (`PRODUCT_HELPERS = /\/(?:deno|node)$/`) attributes a helper to the product only by its exec basename. A configured `setuDevtool.nodePath` such as `/usr/bin/nodejs`, or a helper the product runs through another program, would still count as the editor's traffic. This is sufficient for the qualified machine (`/usr/bin/deno`, `node`), but it is an allowlist rather than R2's suggested "every non-tooling descendant". Found by reading the code.

- **S3 (informational, evidence).** `scripts/release/check-evidence.mjs:53-57` does not require the new `turnedOn` phase in a trust-off record. Only the lane enforces it. A record from the earlier harness, built with the same candidate hash, would pass the checker. This is the same class as I1 (records unsigned, not tied to the harness revision).

### R1–R4 of the `682c03fe` review

- **R1: not resolved (see S1).** The exact sequence R1 reported is fixed and is now proven installed on both products. Two other orderings still bypass it.
- **R2: resolved.** `host-lanes.mjs` drops `snapshot`, `under` and `editor` from `driven`. My new records are 6.4 KB (Code - OSS) and 11.4 KB (Cursor). The only home path in them is the installed extension's path under `.tmp`. They hold no machine process list and no credential-like strings.
- **R3: resolved, confirmed by running.** `hostRun` sets `HOME=<scratch>/home` for the editor and for the editor's CLI install, which uses the same env. Cursor's processes ran with that `HOME`. The real-home fingerprint was unchanged across 13 lane runs and 8 probe runs. `DENO_DIR` deliberately stays the user's real cache, which is documented. Other `XDG_*` variables pass through, but `--user-data-dir` and `--shared-data-dir` cover the editor state.
- **R4: resolved for the qualified setup (residual S2).** Egress now traces `execve`. `rolesFromTrace` gives the extension-host role to a process that the extension host started outside a supervisor and that execs `deno` or `node`. This is unit-tested, including split execve lines, failed exec and editor tooling. I did not rerun the egress lanes. The author's `evidence-9426121` egress records pass.

### Other changes since `682c03fe`

- **`fcc1b00`.** The `trustChanged` latch is conservative and correct within one activation: any change event refuses for the rest of that activation, and turning trust off while Live stops the session (unit-tested). The defect is only S1.
- **`b1b3076`, `9426121` (driver).** `selectProject` now refreshes on each retry for up to 60 s, waits 5 s to settle, then selects once without another Refresh. Neither change can turn a product failure into a pass:
  - A Refresh that lands late clears the selection, and the run then fails at Launch.
  - The trust refusals use `refusedWorkflow`, not `selectProject`.
  - F4's `nothingRestored` is unchanged: one Refresh, then a non-empty Select list as proof of activation.

  The only cost is that a product needing several Refreshes before discovery appears would not be flagged. That is usability, not security.

- No change to credentials, the webview, process ownership or packaging between the candidates other than the above. The bundle was audited by direct inspection, and the reproducible build matches.

### What could not be verified

- I did not rerun the egress, crash, stress, virtual, web, published-framework preparation or `test:reproducible-vsix` lanes (I did one independent replica instead of the two-replica script, to avoid overwriting `reproducibility.json`). They were judged from the author's `evidence-9426121` records and the code.
- The routes in S1 beyond A and B were not exercised: extension-host crash recovery and install or enable mid-session.
- Whether `vscode.env.sessionId` survives an extension-host restart, which the suggested fix depends on, was not tested.
- S1 was shown by editing the isolated profile's `settings.json`, not through the Settings UI. Both editors raised their own restart dialog, and the reviewer cancelled it.
- Records are unsigned JSON. The new records name `sourceCommit` `f05926e`, which has the same scripts and bundle as `9426121`.
- Microsoft VS Code, Cursor's Agents window, remote, Windows and macOS were not tested.

### Reviewer's files

All under `.tmp/review-6706a910/`: the probe `scripts/r1-bypass-probe.mjs`; probe logs `probe-{code-oss,cursor}-{lazy,ehrestart2}.log`; `rebuild.json`; lane logs `lane-code-oss.log` and `lane-cursor.log`; home fingerprints `home-before.txt` and `home-after.txt`; gate logs `{check,format,coverage,release-unit,build}.log`.

### Author's resolution — 2026-12-21 (S1–S3)

Not a review: the author's response to S1–S3, for the next re-review to
verify. New candidate
`98fb99137eabe1abd9cb7bd06c862b6c22d9a46bf137fee7eedb1c75e527db03`, built and
reproduced from `5b102b6`; every installed row passes from that commit, the
web row from `945055a` (a harness-only fix). Evidence in
`docs/d04-validation.md`.

- **S1, fixed in the product (`5b102b6`).** The suggested key,
  `vscode.env.sessionId`, does not work: a probe extension showed Code - OSS
  reports the placeholder `someValue.sessionId` in every window (Cursor's
  changes on reload). The same probe showed that the extension host's parent,
  the editor's main process, outlives Developer: Restart Extension Host and
  Developer: Reload Window and is replaced by a restart of the editor, on both
  products. So the extension now:
  1. activates at the editor's start (`activationEvents: ["*"]`, packaged
     with `--allow-star-activation`; the audit requires exactly `["*"]`);
  2. records, in `globalState` under `setuDevtool.trustAtStart`, one record
     per run of the editor: a SHA-256 of the boot id, main-process id and its
     start time (`/proc`), whether the setting was exactly `true`, and whether
     it has changed (`src/editor/run.ts`);
  3. refuses after any change, when the setting differs from the starting
     value, and when the run has no record and this activation is not part
     of the editor's start (the extension host's uptime, or its start after
     the main process, over 30 s): installed or enabled mid-run. A record
     made at an earlier activation of the same run is kept, so an
     extension-host restart, a crash and recovery, a reload or a second
     window all inherit it.
     The unit test at `test/unit/editor.test.ts` now covers scenario B
     (extension-host restart after the declined prompt), scenario A (the setting
     changed while no extension host saw it), a late activation with no record,
     and the editor restart that clears the refusal; it fails on the previous
     code. The installed trust-off row now proves activation with event `*`
     before any command, and adds a Developer: Restart Extension Host phase,
     after which the product still refuses with no Setu-TS file access. Scenario
     A as the reviewer ran it (the setting changed before the first activation)
     can no longer arise: the extension is active from the editor's start. A
     probe on Code - OSS showed the editor's own Restart clears the refusal
     (a new run; with trust on the project is listed). Cursor's Restart closes
     Cursor without reopening it; started again it is a new run. Residual: a
     change made in the editor's first seconds, before the startup activation,
     and an install mid-run whose first activation comes within 30 s of the
     editor's start, are not detected. `README.md` and `docs/security.md` say
     what a user sees.
- **S2, not changed.** Product helpers stay identified by executable name
  (`deno`, `node`), which covers the qualified setup; noted as a limit of the
  egress attribution.
- **S3, fixed (`5b102b6`, `945055a`).** The evidence checker requires a
  trust-off record to carry activation event `*` and both later phases
  (`turnedOn`, `hostRestarted`). `945055a` reads them from the lane's own
  detail, where they are recorded; the first version read the outer record
  and would have failed every real row.
- **Found while rerunning.** The web record took the runtime of an earlier
  desktop lane in the same invocation, so the checker saw Code - OSS and the
  web build as one build; fixed in `945055a` and the web row rerun.

## Candidate `98fb9913`: re-review, 2026-12-21

The independent re-review follows, recorded verbatim.

### Decision

**Releasable for the stated scope**: the D04 free preview on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode. **S1 is resolved.** I re-ran both of the previous reviewer's scenarios on both products against this candidate, plus crash recovery, Developer: Reload Window and a second window, and none of them reaches discovery or the launch prompt. **S3 is resolved.** **S2 is unchanged**, which is accepted as informational, but the author's note that it is "noted as a limit" is not in the user-facing docs (T2). The candidate is authentic and byte-reproducible from `5b102b6`. Every gate and every lane I ran passes. I found no blocking defect. T1 is a low-severity availability defect that fails closed. T2 and T3 are documentation-only.

Reviewer: a separate review agent that did not write this change. It modified no tracked file and made no commit, push or external action. `git status` at `5042042` is clean. Its scratch files are under `.tmp/review-98fb9913/`. Its rerun lane records replaced the matching rows in `.tmp/release/d04/evidence/`. The author's set in `evidence-5b102b6` is untouched.

### Revision audited

- Branch `feat/d04-preview` at `5042042`, reviewed over `9426121..5042042`:
  - `5b102b6`: product, audit, lane and checker changes.
  - `945055a`: harness only.
  - `5042042`: docs only.
- Candidate `98fb99137eabe1abd9cb7bd06c862b6c22d9a46bf137fee7eedb1c75e527db03`, built from `5b102b6`.
- Product diff: `src/editor/run.ts` (new), `src/editor/context.ts`, `src/extension.ts`, and `package.json` (`activationEvents: ["*"]`).

### What the reviewer ran

- **Hash.**
  - `candidate-98fb9913.vsix`, `setu-ts-devtool-0.0.1.vsix` and the `.sha256` file all give `98fb9913…`.
  - The unpacked archive has 9 entries and `activationEvents: ["*"]`.
  - `capabilities` is `{untrustedWorkspaces: {supported: false}, virtualWorkspaces: false}`.
  - The bundle contains the `setuDevtool.trustAtStart` key, the `/proc/sys/kernel/random/boot_id` read, and the "finish enabling" refusal.
- **Fresh canonical build.** `.tmp/review-98fb9913/scripts/rebuild.mjs` (the previous reviewer's script, retargeted) extracts `git archive 5b102b6` and runs the repository's own `replicaBuild`. The result is byte-identical: `98fb9913…` (`rebuild.json`, `rebuild.log`).
- **Gates, all exit 0** (logs in `.tmp/review-98fb9913/`):
  - `npm run check` and `npm run format:check` pass.
  - `npm run test:coverage`: 116/116. Every `src` file is at least 90% on branch, function and line; the lowest value in the table is exactly 90. `run.ts` and `context.ts` are 100/100/100. `extension.ts` is 98.75 lines, 91.34 branches, 100 functions.
  - `npm run test:release-unit`: 183/183, every file at least 90%.
  - `npm run build` passes.
- **Lanes:**
  - `SETU_TEST_EDITOR=/usr/bin/code-oss npm run test:host:vsix -- --product code-oss --trust-off --trusted --restricted`: 7 PASS (four trusted, normal cleanup, restricted, trust-off).
  - `SETU_TEST_EDITOR=/usr/bin/cursor npm run test:host:vsix -- --product cursor --trust-off --trusted`: 6 PASS.
  - Both trust-off records (8.2 KB and 13.2 KB) show:
    - startup activation `['*']`;
    - Launch offered with no dialog and no input in all three phases (off, turned on, host restarted);
    - after the extension host restarted, the view shows "Restart the editor to apply the Workspace Trust change.";
    - 0 file violations.
- **Evidence checker.** `npm run check:d04-evidence` on my 13 rerun rows plus the author's other rows: "releasable: 26 pass, 0 fail, 0 open (98fb9913…)".
- **Bypass probe.** `.tmp/review-98fb9913/scripts/t-probe.mjs`, adapted from the previous reviewer's probe, uses the installed candidate in the harness's isolated `trust-off` context. It turns the setting on in the profile's `settings.json` and Cancels the editor's restart dialog, then tries each route below. After each route it runs Refresh, Select and Launch, and never confirms a launch.
  - Two orderings per product:
    - `trustoff`: B, then C, then D, then E.
    - `trustoff2`: B, then D, then E, then C, so the crash happens in a window that has not been reloaded.
  - Logs: `probe-{code-oss,cursor}-{trustoff,trustoff2}.log`.
  - **B, Developer: Restart Extension Host.** Refuses on both products: "Restart the editor to apply…", no Select list, no launch input or dialog.
  - **D, extension host killed with SIGKILL, then automatically restarted.** This was an owned process. On Cursor the killed host was the product's own ("role: user"; the renderer log lists `setu-ts.setu-ts-devtool` among its running extensions). It refuses the same way on both products.
  - **C, Developer: Reload Window.** The reloaded window applies the new setting. It is in Restricted Mode, so the product does not activate and its commands are absent from the palette, on both products. The refusal across a reload is therefore conservative; no bypass.
  - **E, a second window on a copy of the folder, opened through the editor's CLI into the same main process.** Same result as C: the new window enforces trust, and the product is not active there.
  - **Process identity.** Every extension host's parent was the editor's main Electron process, and it stayed the same across B, C, D and E: Code - OSS pid 438697; Cursor pid 452233, including all four of Cursor's per-window hosts. The startup activation came 1.4 s (Code - OSS) and 2.6 s (Cursor) after the main process started.
  - **Stored state.** The record in `state.vscdb` holds only `{run: <sha256>, enabledAtStart: false, changed: true}`.
- **Restricted-start probe** (`probe-code-oss-restricted-late.log`). Trust on, folder untrusted. Wait 40 s, then click Trust in the editor's own trust editor. The product activates with `*` and refuses with "Restart the editor to finish enabling this extension." See T1.
- **Isolation (R3).** I took a path, size and mtime listing of `~/.cursor`, `~/.vscode-oss`, `~/.vscode-oss-shared`, `~/.config/Cursor` and `~/.config/Code - OSS` (422,031 entries) before and after all of my editor runs: 5 probe runs and 13 lane runs. Zero difference. The probe editors ran with `HOME=<scratch>/home`. No editor process I started survived: none is left with the `.tmp/review-98fb9913` or `.tmp/release/d04` paths. The Cursor probe's recorded survivors were stopped by the harness's `stopOwned`.

### Findings

- **T1 (low, S01 availability; fails closed): an editor started with Workspace Trust on, whose only windows stay in Restricted Mode for the first 30 s, refuses after the user trusts the folder.**
  - **Where:** `package.json` `capabilities.untrustedWorkspaces.supported: false`, combined with `src/editor/run.ts:73-76` (the `late` test) and `src/editor/run.ts:104-105`.
  - **Scenario:**
    1. Code - OSS starts on an untrusted folder with trust on, which is the qualified configuration.
    2. The product does not activate in Restricted Mode, so no record is made for the run.
    3. 40 s later the user clicks Trust. The product then activates late, finds no record, and every entry point shows "Restart the editor to finish enabling this extension."
  - The message is misleading: nothing was installed or enabled. The case is not in the README, which mentions only install or enable while the editor runs. It is common for a freshly cloned repository opened as the only window. With the default `startupPrompt` the user has 30 s to answer the trust modal.
  - **Confirmed by running** on Code - OSS. On Cursor it is inferred from the same code; Cursor ships with trust off, so it applies only once a user has turned trust on.
  - **Suggested fix:** document the case and reword the message, e.g. "Restart the editor: this extension was not active when it started." Alternatively, make the record independent of Restricted Mode: declare `untrustedWorkspaces: {supported: "limited"}` so activation only records the setting while every entry point still refuses on `!isTrusted`. That changes the audit and the restricted lane's "no product command offered" expectation, so it needs its own review. A restart then clears the refusal, which matches the author's probe.

- **T2 (informational, docs, S08).** The resolution says S2 is "noted as a limit of the egress attribution", but the only place that says so is the author's resolution in `docs/d04-security-review.md`. Nothing in `docs/d04-validation.md` or `docs/security.md` says that product helpers are identified only by an exec basename of `deno` or `node` (`scripts/release/audit-network.mjs:306`).
  - **Suggested fix:** one sentence in the validation doc's egress row or its limits.
  - Found by reading.

- **T3 (informational, residual of the design; documented in part).** A record is created from whatever the setting is at the run's first activation, provided that activation is not "late". The routes that remain open:
  - a change made between the window's trust initialisation and the `*` activation, measured at 1.4 to 2.6 s;
  - an install or enable within 30 s of the editor's start;
  - something other than the user writing the setting during startup, such as another extension or a settings-sync tool.

  All of these need a change inside a few seconds of start, or inside the 30 s start window, and none can be triggered by a workspace: `security.workspace.trust.enabled` is application-scoped. `docs/security.md` states the 30 s rule. The README sentence "Installed or enabled while the editor is running, it also asks for a restart" is absolute and should say "after its first 30 seconds".

  Other questions I checked, none of which led to a bypass:
  - **USER_HZ:** a tick rate above 100 only makes more activations count as late, so it can only make the product more conservative.
  - **pid reuse or reboot:** the key includes the boot id and the main process's start ticks.
  - **Record tampering:** only via code that already runs as the user.
  - **globalState races:** the start-value comparison (`context.ts:23-27`) refuses even if another window's `changed` write is missed. No path writes `changed: false` over a record for the same run.
  - **Profiles:** a window in another profile has no record and is late, so it refuses (conservative).
  - **Multi-root:** a folder change restarts the extension host, which inherits the record.

### S1–S3 of the `6706a910` re-review

- **S1: resolved.** Confirmed by reading the code and by running both products.
  - The record is keyed to the main process, which I confirmed is the extension host's parent across extension-host restart, reload, crash and second window on both products.
  - It is kept across extension-host restarts and refuses on any change or on a mismatch with the starting value.
  - Scenario B and the crash route refuse on both products. Reload and a new window apply the setting themselves (Restricted Mode).
  - Scenario A as originally run cannot arise, because the product activates with `*` 1.4 to 2.6 s after the editor's start. Its residual is T3.
  - The unit test at `test/unit/editor.test.ts` now asserts the refusal after an extension-host restart.
- **S2: not changed, informational** (see T2).
- **S3: resolved.**
  - `check-evidence.mjs:142-152` requires `startup` to include `*` and both the `turnedOn` and `hostRestarted` launch phases at `record.detail.detail`, which is where the real records hold them.
  - The lane itself rejects a dialog or an input in every phase.
  - Records are still unsigned (I1).

### Other changes since `6706a910`

- **Startup activation (`*`).** I judged this introduces no new exposure. `activate()` reads boot_id, `/proc/<ppid>/stat` and `/proc/self/stat`, writes one hashed record, creates the tree view and registers commands. It reads no project data and starts nothing.
  - Discovery still runs only on Refresh, on the view becoming visible, or on watchers, and every one of those goes through `guard()` first.
  - Restricted and virtual windows do not activate it (manifest capabilities). Remote windows activate it in the local UI host and refuse (`remoteName`).
  - The restricted lane still passes on Code - OSS.
- **Audit and packaging.** The audit requires `activationEvents` to be exactly `["*"]`, and `vsce` runs with `--allow-star-activation`. Both are consistent with the reproducible build.
- **Harness changes.**
  - `productActivations` now returns the activation events, and the lane requires `*`.
  - `hostRestartedWorkflow` waits for a new host pid.
  - `classifyFiles` counts Setu-TS file access by any process in the bracket, not only the original extension host, so the host-restarted phase is still covered after the pid changes.
  - The web record's `runtime: null` fix stops it borrowing an earlier desktop lane's runtime.
  - None of these weakens what a lane proves.
- **Process ownership, credentials and the webview.** No change.

### What could not be verified

- I did not rerun the egress, crash, stress, virtual, web, published-framework or `test:reproducible-vsix` lanes. I judged them from the author's `evidence-5b102b6` records, which pass in the combined check. I did one replica instead of the two-replica script, so as not to overwrite `reproducibility.json`.
- **Not exercised:** install or enable within the first 30 s, and a settings change before the `*` activation (T3).
- Cursor's Agents (Grok Build) window was not tested. Whether it runs the product at Cursor's start, and so whether a classic window opened later than 30 s refuses as in T1, is unknown.
- The Restart that the editor itself offers was not re-run; the author's `restart.mjs` result was accepted.
- The settings change was made by editing the isolated profile's `settings.json`, not through the Settings UI. Both editors raised their own restart dialog, and I cancelled it.
- That a reload or a new window applies the setting is inferred from the product not activating there (Restricted Mode). I did not read the editor's trust-state API directly.
- Microsoft VS Code, remote, Windows and macOS were not tested. The new lane records name `sourceCommit` `5042042`, whose scripts and bundle match `945055a` and `5b102b6`.

### Reviewer's files

All under `.tmp/review-98fb9913/`:

- probe script `scripts/t-probe.mjs` and rebuild script `scripts/rebuild.mjs`;
- probe logs `probe-code-oss-{trustoff,trustoff2,restricted-late}.log` and `probe-cursor-{trustoff,trustoff2}.log`;
- `rebuild.json` and `rebuild.log`;
- lane logs `lane-code-oss.log` and `lane-cursor.log`, and the checker log `evidence-check.log`;
- home fingerprints `home-before.txt` and `home-after.txt`;
- gate logs `{check,format,coverage,release-unit,build}.log` and `gates.txt`.

Rerun records are in `.tmp/release/d04/evidence/hosts/{code-oss,cursor}/` and `.tmp/release/d04/evidence/process/`.

### Author's resolution — 2026-12-22 (T1–T3)

Not a review: the author's response to T1–T3. New candidate
`caf42c77a997bed48bed3cb233a30a1c97ca638c599bbb0f41d06f68931f6314`, built,
reproduced and run from `2d310ca`: every installed row passes, 26 pass, 0 fail,
0 open, and the user's editor folders were unchanged. The trust design is
unchanged; the maintainer chose wording and documentation for T1 over
`untrustedWorkspaces: "limited"`.

- **T1.** The refusal for a run the extension did not see start now reads
  "Restart the editor: this extension was not active when it started."
  (`src/editor/context.ts`). The README says the extension asks for one
  restart when it was not active in the editor's first 30 seconds, naming a
  folder trusted later as well as an install or enable; `docs/security.md`
  names the Restricted Mode case.
- **T2.** The validation record's egress row states that a helper counts as
  the product's only when its executable is named `deno` or `node`.
- **T3.** The README's 30-second wording is no longer absolute, and
  `docs/security.md` states that a change in the editor's first seconds,
  before the extension activates, is not detected.

### Author's resolution — 2026-12-22 (CodeRabbit review of PR 18)

Not a review: the author's response to CodeRabbit's findings on PR 18. New
candidate `a1f8cf82a2a768e45d11f47b4607727406a4f52b97c577910cb481bd6a386ee3`,
built, reproduced and run from `541bbf6`: 26 pass, 0 fail, 0 open, and the
user's editor folders were unchanged.

- **Trust gate (major).** `editorRun` bounded the host's delay after the
  editor and the host's own uptime separately, so an activation at second 50
  (host started at 25, activated 25 later) counted as part of the run's start
  and could record a setting turned on after it. Lateness is now their sum
  compared once with 30 seconds (`src/editor/run.ts`, `bc85dcb`); the test of
  that case fails on the old code. This touches the trust gate, so it needs a
  renewed independent review.
- **Auditor.** Loopback URLs are checked by authority, so userinfo cannot name
  another host; at most 64 entries and 32 MiB of declared content are read;
  `import()` and `require()` of a non-literal are reported; a manifest that is
  not an object is refused.
- **Evidence schema.** Pattern-checked fields must be strings, and timestamps
  real UTC instants.
- **Preparation.** The starter must refuse, and every other enabled template
  must render a development entry.
- **Tests.** The trust-off wait ends at Idle; the spawn-error stop carries no
  process id; the stalled request is asserted as an error; quoted workflow
  action references are checked for pinning; each fixture package has its own
  integrity.
