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

## Candidate `a1f8cf82`: re-review, 2026-12-22

The independent re-review follows, recorded verbatim.

### Decision

**Releasable for the stated scope**: the D04 free preview on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- **The CodeRabbit lateness finding is resolved.** `src/editor/run.ts:76` now compares the sum of the host's start delay and its own uptime with 30 s, once. The unit tests pin that boundary: six mutations of the expression each fail the suite. Both installed products demonstrate it. A host restarted about 22.5 s into the run, with the extension installed about 14–16 s later, adds up to about 37–38 s. No part reaches 30 s, but the sum is late, so the extension refuses with the T1 message. The old code would have accepted that activation.
- **T1–T3 remain resolved.**
  - The T1 refusal ("Restart the editor: this extension was not active when it started.") is in the bundle, and it appears in the late case on both products.
  - The T2 and T3 wording is in `docs/d04-validation.md`, `docs/security.md` and the README.
  - S1 scenarios A and B still refuse on both products.
- The candidate is authentic and byte-reproducible from `541bbf6`. Every gate passes.
- I found no blocking defect. U1 and U2 are low-severity gaps in the packaging auditor's static checks. They existed before this change: the CodeRabbit fixes close the literal cases only. U3–U6 are informational.

Reviewer: a separate review agent that did not write this change. It modified no tracked file and made no commit, push, PR comment or other external action; `git status` at `a7cfaa5` is clean.

- Scratch files are under `.tmp/review-a1f8cf82/`.
- My rerun lane records replaced the matching 13 rows in `.tmp/release/d04/evidence/`.
- The author's set in `evidence-541bbf6` is untouched.

### Revision audited

- Branch `feat/d04-preview` at `a7cfaa5`, reviewed over `5b102b6..a7cfaa5`:
  - `945055a`, `5042042`, `33fa835`, `2d310ca`, `b0104bd` and `f5c7e65` were judged in earlier reviews or by the maintainer. I re-read their diff.
  - `bc85dcb` holds the CodeRabbit fixes: `src/editor/run.ts`, the auditor, the evidence schema, the preparation script, the stress option and tests.
  - `541bbf6` changes a test only.
  - `a7cfaa5` changes docs only.
- Product source changes since the last reviewed candidate (`98fb9913`):
  - `src/editor/run.ts`: the lateness sum.
  - `src/editor/context.ts`: the T1 wording.
- Candidate `a1f8cf82a2a768e45d11f47b4607727406a4f52b97c577910cb481bd6a386ee3`, built from `541bbf6`.

### What the reviewer ran

- **Hash.**
  - `candidate-a1f8cf82.vsix`, `setu-ts-devtool-0.0.1.vsix` and the `.sha256` file all give `a1f8cf82…`.
  - The archive has 9 entries and `activationEvents: ["*"]`.
  - `capabilities` is `{untrustedWorkspaces: {supported: false}, virtualWorkspaces: false}`.
  - The bundle holds the T1 refusal once and no "finish enabling" text.
- **Fresh canonical build.** `.tmp/review-a1f8cf82/scripts/rebuild.mjs` is the previous reviewer's script, retargeted to `541bbf6`. It runs `git archive` on that commit and then the repository's own `replicaBuild`. The result is byte-identical (`a1f8cf82…`; see `rebuild.json` and `rebuild.log`).
- **Gates, all exit 0** (logs in `.tmp/review-a1f8cf82/`, summary in `gates.txt`):
  - `npm run check` and `npm run format:check` pass.
  - `npm run test:coverage`: 116/116.
    - Every `src` file is at least 90% on branch, function and line.
    - `run.ts` and `context.ts` are 100/100/100.
    - `extension.ts` is 98.75 lines, 91.34 branches and 100 functions.
    - The lowest values are 90.19 (`presentation.ts` branches) and 90.9 (`launcher.ts` functions).
  - `npm run test:release-unit`: 183/183, every file at least 90%.
  - `npm run build` passes.
- **Mutation check of the boundary tests** (`out/unit/run.test.cjs`; each mutant was run, then deleted). Each of these replacements of the `late` expression makes `run.test` fail, so the tests pin the sum, the `>` comparison, the tick rate and the 30 s constant:
  - the old pair of separate checks;
  - `Math.max` of the two parts;
  - `>=` instead of `>`;
  - ticks divided by 1000;
  - a limit of 40 s;
  - `late: false`.
- **Trust-gate probes.** `.tmp/review-a1f8cf82/scripts/u-probe.mjs` is adapted from the previous reviewer's `t-probe.mjs`. It drives the installed candidate in the harness's isolated profiles. It never confirms a launch and presses Escape on every prompt.
  - **S1 A and B, `trustoff`, both products.** The setting is turned on in the isolated `settings.json` and the editor's restart dialog is cancelled. Then:
    - B: Developer: Restart Extension Host.
    - C: Developer: Reload Window.
    - D: SIGKILL of the owned extension host, which the editor restarts automatically.
    - E: a second window opened through the editor's CLI.

    Results:
    - The view says "Turn on Workspace Trust…" while the setting is off. After the cancelled restart and after B, it says "Restart the editor to apply the Workspace Trust change." There is no Select list, no launch input and no dialog.
    - C, D and E: the product is not active, because the window is in Restricted Mode.
    - Every extension host's parent is the editor's main process: Code - OSS pid 2267480, Cursor pid 2276499.
    - The stored record holds only `{run: <sha256>, enabledAtStart: false, changed: true}`.

  - **Late activation, `late-sum`, both products.** The probe starts the editor with the extension not installed and the folder trusted. About 22 s into the run it runs Restart Extension Host. It then installs the candidate with the editor's own CLI into the running profile.
    - Code - OSS: the new host started 22.54 s after the main process, and the activation came 14.47 s into the host's life.
    - Cursor: the four new per-window hosts started 22.56 s after main, and the activation came about 15.9 s in.
    - In both, no part exceeds 30 s but the sum is about 37–38 s. The view shows "Restart the editor: this extension was not active when it started.", Select offers nothing, Launch does nothing, and no record is written.
  - **Control, `early-install`, both products.** Installing the same way about 2.6 s into the run activates with `*`. The extension writes `{enabledAtStart: true, changed: false}`, discovers the project and offers the launch input. This shows that the refusal above comes from lateness, not from the CLI install route.
  - **A first, mis-timed Cursor `late-sum` run.**
    - The probe waited for a host that already existed, so the install came at about 21.8 s. The host restart then finished at 22.56 s, and the activation came 2.12 s later, about 24.7 s into the run.
    - The extension correctly treated this as the run's start: it made a record and offered a launch. That is the designed 30 s window, not a bypass; the setting was on from the start.
    - That log was overwritten by the corrected run.

- **Lanes.**
  - `SETU_TEST_EDITOR=/usr/bin/code-oss npm run test:host:vsix -- --product code-oss --trust-off --trusted --restricted`: 7 PASS.
  - `SETU_TEST_EDITOR=/usr/bin/cursor npm run test:host:vsix -- --product cursor --trust-off --trusted`, first run: 3 PASS (trusted d04-deno, trusted d04-deno-ws, trust-off) and 3 FAIL (trusted d04-node, trusted d04-node-ws, process normal). The failures are "Timed out waiting for a Live session", with the status bar showing "Setu: Failed" (U3).
  - Immediate rerun with `--trusted`: 5/5 PASS (four trusted and normal cleanup).
  - Both trust-off records show:
    - startup activation `['*']`;
    - Launch offered with no dialog and no input in all three phases;
    - after the turn-on and after the host restart, the view shows "Restart the editor to apply the Workspace Trust change.";
    - 0 file violations.
- **Evidence checker.** `npm run check:d04-evidence` on my 13 rerun rows plus the author's other rows: "releasable: 26 pass, 0 fail, 0 open (a1f8cf82…)".
  - The rerun records name `sourceCommit` `a7cfaa5`, whose `src` and `scripts` equal `541bbf6`.
  - The first run's two failure screenshots are moved to `.tmp/review-a1f8cf82/cursor-run1-failures/`.
- **Auditor probes.**
  - `scripts/dyn-probe.mjs` runs `analyzeBundle` on module-load variants (U2).
  - `scripts/url-probe.mjs` runs `auditVsix` on canonical archives whose `extension.cjs` holds URL variants (U1).
- **Isolation.**
  - I fingerprinted path, size and mtime of `~/.cursor`, `~/.vscode-oss`, `~/.vscode-oss-shared`, `~/.config/Cursor` and `~/.config/Code - OSS` (422,031 entries) before and after all runs: 7 probe runs and 4 lane invocations. They are identical (`home-before.txt` and `home-after.txt`).
  - Every probe editor ran with `HOME=<scratch>/home`, confirmed from its `/proc/<pid>/environ`.
  - No process with the review, profile or fixture paths survived. The harness stopped Cursor's recorded survivors.

### Trust-gate analysis (run.ts)

- **Inputs.**
  - `self - main` is the time from the main process's start to the extension host's start. Both come from `/proc` start ticks, which count boot time, suspend included.
  - `process.uptime()` is CLOCK_MONOTONIC from Node's initialisation in the host, which excludes suspend.
  - Their sum covers the time from the editor's start to the activation. Two parts are left out:
    - the time from the host's exec to Node's initialisation, a fraction of a second;
    - time the machine was suspended while the host ran.

  Neither widens the time a user is actually at the machine to act in beyond the documented 30 s, so neither is a bypass. Suspend before the host starts only makes activations late (fail-closed). No wall clock is used, so changing the system clock has no effect.

- **USER_HZ.** It is fixed at 100 on the qualified Linux ABIs. A higher rate would only make more activations count as late.
- **Restart Extension Host, Reload Window, a crash, a second window.** Each is a new host process under the same main process. Measured from the main process, it is late. The record for that main process is kept, and the extension refuses whenever the setting differs from the starting value. I confirmed this on both products.
- **Cursor with no windows.** Cursor's main process outlives its last window, and a window opened later is late:
  - With a record from earlier in the run, the extension behaves correctly.
  - Without one, it refuses until Cursor is quit. That fails closed, and the README says to quit Cursor.
- **Very slow startups.** An activation more than 30 s after the main process starts refuses on every start. The sum makes this slightly stricter than before. It fails closed. The measured activation delay is 1.5–2.7 s.
- **Residual.** A change to the setting within the run's first 30 s and before the first activation is still not detected. This is T3, documented.

### Findings

- **U1 (low; packaging audit, S08 egress): the static URL audit misses escaped or upper-case URLs, and a port placeholder whose runtime value contains userinfo.**
  - **Where:** `scripts/release/audit-vsix.mjs:347` (the textual URL scan) and `:54-58` (`isLoopback`).
  - **Scenario:** confirmed by `url-probe.mjs`. A canonical archive whose `extension.cjs` adds one of these strings passes the audit with no failures:
    - `"http://127.0.0.1:80\u0040example.invalid/x"`, which is `127.0.0.1:80@example.invalid` at runtime;
    - `"http:\/\/example.invalid/x"`;
    - `"HTTP://example.invalid/x"`;
    - `` `http://127.0.0.1:${p}/x` ``, where `p` at runtime could be `"80@host"`.

    The literal `http://127.0.0.1:80@example.invalid/x` is now refused, so the CodeRabbit case is closed. This gap existed before `bc85dcb` and is not a regression. The candidate's bundle comes from the project's own esbuild build and contains none of these forms.

  - **Suggested fix:** run the URL scan over `esbuild.transform(text, {charset: "utf8"})` output, which turns `\u0040` and `\/` back into plain characters, and match the scheme case-insensitively.

- **U2 (low; packaging audit): the new dynamic-load refusal covers only direct calls, so `analyzeBundle` still misses aliased and indirect loads.**
  - **Where:** `scripts/release/audit-vsix.mjs:191-223`.
  - **Scenario:** confirmed by `dyn-probe.mjs`.
    - These report nothing: `const r = require; r(process.env.X)`, `require.call(null, x)`, `process.mainModule.require(x)`, `eval("require")(x)`, `new Function(...)` and `globalThis["req"+"uire"](x)`.
    - A `require(cond ? "node:fs" : "evil")` is reported as importing `evil`, which is correct.
    - ``import(`./x/${v}.js`)`` makes the build throw, and the audit records "does not parse", so it fails closed.

    The author's summary ("`import()` and `require()` of a non-literal are reported") is accurate only for direct calls. None of these forms occurs in the candidate's three bundles (checked with grep).

  - **Suggested fix:** add `eval`, `Function`, `process.mainModule` and `module.require` to `FORBIDDEN_REFERENCES`. Treat `require` used other than as a callee with a string-literal argument as a forbidden reference. One way: define `require` to a marker, then reject any marker occurrence not of the form `marker("…")`.

- **U3 (informational; qualification, fails closed): an intermittent Node launch failure on Cursor.**
  - **What happened:** in my first Cursor lane run, the trusted d04-node and d04-node-ws rows and normal cleanup failed with "Timed out waiting for a Live session" (180 s), and the status bar showed "Setu: Failed". The same lanes passed 5/5 on an immediate rerun with unchanged inputs. The Code - OSS Node rows passed. During a later node launch on Cursor, the application and diagnostics listeners were up and answered (diagnostics 400 without credentials, app 200).
  - **Cause:** not determined.
  - **Effect:** the launch, connection and session code paths are unchanged by this diff. A failed launch ends in "Failed" with cleanup, which the passing normal-cleanup lane confirms.
  - **Suggested follow-up:** record the connection's failure stage in the lane detail, so that a repeat can be attributed.

- **U4 (informational; hardening, S01): `late` fails open on a non-finite value.**
  - **Where:** `src/editor/run.ts:76`.
  - **Scenario:** `NaN > 30` is false, so a non-finite sum would count as not late. This is not reachable today: `startTicks` returns only safe integers and `process.uptime()` is finite. It is a cheap invariant to keep.
  - **Suggested fix:** `late: !(sum <= START_SECONDS)`, with a unit case for a non-finite `uptime`.

- **U5 (informational; existed before this change, outside the diff; process boundary).**
  - **Observed:** on Cursor, the launched application process (`node … tsx/dist/preflight.cjs … main.dev.ts`, pid 2454320) held open descriptors inherited from the extension host. They include `exthost/exthost.log`, other extension output logs and `/usr/lib/electron40/v8_context_snapshot.bin`.
  - **Impact:** the application runs as the same user, so it gains no privilege, but it can write to the editor's log files through `/proc/self/fd`.
  - **Not checked:** I did not check Code - OSS.
  - **Suggested fix:** have the supervisor close inherited descriptors above stdio before it executes the runtime, or document the behaviour.

- **U6 (informational; test only).** `unpinned()` in `test/release/docs.test.mjs:33-36` does not see a flow-mapping step such as `- { uses: actions/checkout@v4 }`. The current workflows do not use that form.
  - **Suggested fix:** parse the workflow YAML, or also match `uses:` after `{` or `,`.

### Other changes since `98fb9913`

- **Auditor.**
  - The entry-count limit (64) and the declared-size limit (32 MiB) are checked before inflation. `validateEntrySizes` holds each entry to its declared size. A breach rejects with "archive is unreadable", which is a failure.
  - The manifest object check is sound.
  - In `analyzeBundle`, an error that is not a dynamic-load error is still thrown and recorded as "does not parse". A dynamic-load error leaves the imports incomplete, but it already adds a failure. Both cases fail closed.
- **Evidence schema.** The string guards and the round-trip check of `instant()` are correct: a fraction of other than 3 digits is refused, which is conservative. All 26 real records validate.
- **Preparation.**
  - The starter must now refuse: a success throws.
  - `collectGenerated` requires an entry for every template project and template workspace member that was not refused. It excuses only the basenames that `scaffoldTemplates` recorded. A refused basename is excused in both runtimes, but each runtime's starter is itself required to refuse, so this hides nothing.
  - The local `require` helper shadows nothing in this ES module.
- **Stress.** `requestTimeoutMs` keeps its 10 s default. With the timeout handler removed, the test would hang instead of passing.
- **The trust-off status test** now waits for Idle exactly.
- **The spawn-error test** no longer signals process group 4242.
- **`release-set.mjs`** gives each package its own integrity.
- **Harness.** The `record.detail.detail` path and the web record's `runtime: null` were judged in the `98fb9913` review.
- Nothing here weakens what a check proves.
- **Process ownership, credentials and the webview.** No change.

### What could not be verified

- **Lanes not rerun:** egress, crash, stress, virtual, web, published-framework and `test:reproducible-vsix`. I judged them from the author's `evidence-541bbf6` records, which pass in the combined check. I made one replica rather than running the two-replica script, so as not to overwrite `reproducibility.json`.
- **U3:** the cause of the first-run Cursor Node failure is unknown.
- **Not exercised:**
  - a real suspend and resume;
  - a slow startup longer than 30 s;
  - a Cursor window opened after the last window closed;
  - enabling an extension that was previously disabled (only install was tested);
  - a change of the setting before the first activation (T3);
  - Cursor's Agents (Grok Build) window.
- **`process.uptime()` in the host** was not read directly. Its base is inferred from the outcomes: an activation about 14–16 s into the host's life, with the host started 22.5 s after main, was late.
- **Setting changes** were made by editing the isolated `settings.json`, not through the Settings UI. The restart the editor itself offers was not rerun.
- **Untested platforms:** Microsoft VS Code, remote windows, Windows and macOS.

### Reviewer's files

All under `.tmp/review-a1f8cf82/`:

- scripts `scripts/{rebuild.mjs,u-probe.mjs,dyn-probe.mjs,url-probe.mjs,summ.cjs}`;
- probe logs `probe-{code-oss,cursor}-{trustoff,late-sum,early-install}.log`;
- `rebuild.json` and `rebuild.log`;
- gate logs `{check,format-check,test-coverage,test-release-unit,build}.log` and `gates.txt`;
- lane logs `lane-code-oss.log`, `lane-cursor.log` (first run, with the U3 failures) and `lane-cursor-2.log`, and the checker log `evidence-check.log`;
- the first run's failure screenshots in `cursor-run1-failures/`;
- home fingerprints `home-before.txt` and `home-after.txt`;
- the PR 18 thread export `pr18-comments.txt`.

Rerun records are in `.tmp/release/d04/evidence/hosts/{code-oss,cursor}/` and `.tmp/release/d04/evidence/process/{code-oss,cursor}-normal.json`.

## Candidate `703eeeb9`: re-review, 2026-12-23

### Decision

**Releasable for the stated scope**: the D04 free preview on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- The `run.ts` change is correct, only makes parsing stricter, and opens no gap I could find. S1 scenarios A and B and the late-install case refuse on both installed products.
- The candidate is authentic and rebuilds byte for byte from `577a8eb`.
- Every gate passes except `test:release-unit`. Its one failure is the expected one: `docs/d04-validation.md` still names `a1f8cf82`. The gate must be rerun once that record is updated.
- No finding blocks. V1 is a low-severity provenance gap; I showed it does not affect this candidate. V2–V5 are informational.
- The stress failure at `577a8eb` was a harness defect, not a product defect. `38af654` strengthens the row. Mixing the two source commits is acceptable for this candidate if the validation record says so.

Reviewer: a separate review agent that did not write this change. It edited no tracked file and made no commit, push, PR comment or other external action. `git status` at `38af654` is clean.

### Revision audited

- Branch `fix/d04-stress-filter-terms` at `38af654`, reviewed over `541bbf6..38af654`.
- Candidate `703eeeb96f9f539d257bb15d7c0034bfe7d2394b08f094596d02d8399e94d024`, built from `577a8eb`.
- The only product source change since `a1f8cf82` is `startTicks` in `src/editor/run.ts`. Unpacking both candidates shows one differing file, `dist/extension.cjs`. Split into statements, that function is its only difference.
- `577a8eb..38af654` changes only `scripts/release/drive-editor.mjs` (two constants and a comment) and its test.

### What the reviewer ran

**Candidate**

- The archive, the canonical `.vsix` and the `.sha256` file agree on the hash. It has nine entries, `activationEvents: ["*"]`, and `untrustedWorkspaces` and `virtualWorkspaces` unsupported.
- A fresh `git archive` of `577a8eb`, built with the repository's `replicaBuild`, gives the same hash.
- The author's `reproducibility.json` names head `577a8eb`, and both of its replicas match.

**Gates**

| Gate                             | Result                                                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, `format:check`, `build` | pass                                                                                                                                                                                                      |
| `test:coverage`                  | 116/116; every `src` file at least 90% on branch, function and line (lowest: `presentation.ts` branches 90.19, `launcher.ts` functions 90.9; `run.ts` 100 / 96.55 / 100 for lines / branches / functions) |
| `test:release-unit`              | 190 of 191; the one failure is the documented-hash comparison in `docs.test.mjs`                                                                                                                          |

**Trust probes, both products**

- **S1 A and B.** The setting was turned on and the editor's restart declined, then Developer: Restart Extension Host was run. The view says "Restart the editor to apply the Workspace Trust change." both times. Select lists nothing, and Launch opens no input or dialog.
- **Afterwards.** After Reload Window, after an extension-host SIGKILL, and in a second window, no product command is offered. The stored record is `enabledAtStart: false, changed: true`.
- **Late install.** The host was restarted about 22.6 s into the run and the extension installed about 14 s later. The view says "Restart the editor: this extension was not active when it started." and no launch input opens.
- **Control.** Installing in the run's first seconds is accepted, and the launch input opens.

**Installed lanes** (first attempt, all pass)

| Lane                           | Code - OSS         | Cursor             |
| ------------------------------ | ------------------ | ------------------ |
| Trusted (4) and normal cleanup | pass               | pass               |
| Trust off                      | pass               | pass               |
| Restricted                     | pass               | not rerun          |
| Egress, Deno and Node          | pass, 0 violations | pass, 0 violations |
| Crash, Deno and Node workspace | pass               | not a required row |

- Web passes (run once; the row is shared).
- In the egress lanes the extension host reached only `127.0.0.1:49191`.
- `npm run check:d04-evidence`: "releasable: 26 pass, 0 fail, 0 open (703eeeb9…)". This covers 20 rows I reran and 6 of the author's: stress, virtual on both products, Cursor restricted and the two preparation refusals.
- Stress: one run from an instrumented scratch copy of `38af654`. It passed with p95 502 ms, max 507 ms, RSS +38.4 MiB and heap +19.8 MiB. It is not in the evidence tree, so the stress row there is still the author's.

**Mutation checks**

- I made 21 single-defect mutants of the release scripts in a scratch copy; 16 fail the tests. The five survivors are in V4.

**Isolation**

- A path, size and mtime fingerprint of the five real editor folders (422,031 entries) is identical before and after.
- The Cursor install probes recorded an isolated `HOME` from the process environment. The Code - OSS probes did not capture it, so for that product I rely on the unchanged fingerprint.
- No process matching the review, profile or fixture paths remained.

### Trust gate (`src/editor/run.ts:52-61`)

- The old code read an empty field 22 as 0, because `Number("")` is 0. The new code accepts only decimal digits that form a safe integer; anything else is `undefined`.
- `editorRun` then returns no key and `late: true`, so it fails closed. The new unit cases cover an empty and a fractional field.
- The lateness sum, the run key and the record logic are unchanged.

### The stress failure and mixed source commits

- **Cause.** `fca151b` began requiring visible rows for the term `request/`. The product matches against `kind stage`, joined by a space (`src/model/presentation.ts`), so that term can never match. The action therefore always reached the harness's 3,000 ms timeout.
- **It accounts for the numbers.** `request/` is 167 of the 1,000 actions, about 17%, which forces p95 to exactly 3,000 ms. The failing run took about 410 s longer than the passing one by sample count; 167 timeouts explain about 417 s. Memory, frame gaps, capture quality and the burst were normal in both failing runs.
- **`38af654` does not weaken the row.** No bound, action count or load changed. `request` now has to show matching rows. Earlier passes, including `a1f8cf82`, accepted an empty timeline for the slash terms, so this measurement is stronger than theirs.
- **Mixing commits is acceptable.** The candidate hash is the same in all rows. The only harness difference is in `measuredAction`, which only the stress lane calls. My reruns at `38af654` also pass.

### Findings

**V1 (low; build provenance, S17): the installed `@setu-ts/diagnostics-plugin` is not verified, only `@setu-ts/common`.**

- **Where:** `scripts/release/prepare-published-framework.mjs:126` and `:141`; `scripts/release/release-build.mjs:83-89`.
- **Scenario:** `node_modules/@setu-ts/diagnostics-plugin` differs from its locked tarball. `buildClient` checks only lock metadata, bundles the altered code and records that bundle's own hash. The release build then accepts it. This package supplies the shipped diagnostics client. The CLI install used as the reference for `common` does not contain it.
- **Confirmed:** yes, in a scratch tree. With the plugin altered, preparation's checks and `publishedFramework` accepted a client holding my marker. Altering `common` was refused.
- **Effect on this candidate:** none. My replica did a fresh `npm ci`, which checks lock integrity, and matched byte for byte.
- **Suggested fix:** compare both packages with a clean `npm ci` of the root lock, and record and recheck both digests. `jsonc-parser` is also bundled from `node_modules`, and I saw no content check for it on this path; include it.

**V2 (informational; evidence): acceptance neither checks nor reports mixed source commits, and a record does not show that the harness was clean.**

- **Where:** `scripts/release/check-evidence.mjs:161`; `scripts/release/host-lanes.mjs:1033`.
- **Scenario:** a lane run with uncommitted harness edits records plain `HEAD`. The checker copies `sourceCommit` into `acceptance.json` but never compares it.
- **Confirmed:** the mixed commits were accepted silently in my run. The uncommitted-edits case is from reading the code.
- **Suggested fix:** record whether the tree was clean, and print the distinct source commits. For this release, name both commits in `docs/d04-validation.md`, which now claims one commit for every run.

**V3 (informational; stress, S14): the `middleware` term matches nothing in the real fixture.**

- **Where:** `scripts/release/drive-editor.mjs:882`; `test/release/drive-editor.test.mjs:539`.
- **Observed:** in my instrumented run all 167 `middleware` actions ended on an empty timeline. `request`, `handler` and the cleared filter always showed rows. The new test passes because it supplies a synthetic middleware event.
- **Impact:** small. In the action order the preceding timeline normally has rows, so an empty one is still the host's answer. It does not show matching rows being rendered.
- **Confirmed:** yes.
- **Suggested fix:** use a term the fixture emits, such as `lifecycle`, or give the fixture a middleware. Then require rows for every term.

**V4 (informational; test gaps): five of the 21 mutants survive.**

- `main` not calling `verifiedCommon` (`prepare-published-framework.mjs:895`).
- The fixture digest omitting the generated files (`:945`).
- A failed cleanup summary not setting the exit status (`host-lanes.mjs:1636`).
- The packager being loaded before the replica's `npm ci` (`reproduce-vsix.mjs:117`).
- The in-panel row requirement being removed (`drive-editor.mjs:934`). The failed run at `577a8eb` shows that this guard works in the real panel.
- The code is correct today in all five places; a regression would go unnoticed by the unit tests.
- **Suggested fix:** move the first three into tested functions, assert the import order, and run the panel function against a DOM.

**V5 (informational; egress audit, S08): thread-group resolution has two theoretical errors.**

- **Where:** `scripts/release/audit-network.mjs:301-312`.
- **Scenario 1:** a thread-creation chain longer than 64 resolves to an intermediate thread. It gets no product role, so its remote connection would be tallied as the editor's, not reported as a violation.
- **Scenario 2:** if a process id is later reused for a thread, the earlier process's `execve` is attributed to that thread's group.
- **Confirmed:** both on synthetic traces. Neither is likely in a real run: `pid_max` is 4,194,304 and the lanes are short.
- **Suggested fix:** follow the chain until it ends, with a visited set, and throw on a cycle.

### Status of earlier findings

- **S1, S3 and T1:** still resolved, shown on both products. **T2 and T3:** the diff does not change them.
- **U1, U2, U6:** open; `audit-vsix.mjs` and `docs.test.mjs` are not in the diff.
- **U3:** did not recur. All Cursor Node rows passed first time. The cause is still unknown.
- **U4:** open at `src/editor/run.ts:78`. Stricter parsing keeps the non-finite case unreachable.
- **U5:** open and not re-examined.
- **Second CodeRabbit review of PR 18:** I checked the code findings against the diff. They are fixed, with two qualifications: the `@setu-ts/common` fix leaves V1, and the empty-timeline fix introduced the stress failure that `38af654` corrects.

### Other changes since `a1f8cf82`

- **Evidence checker.** Requiring a build identity and a Boolean `identical` only tightens acceptance.
- **Crash lane.** Survivors are revalidated by start time and cleaned up even when reopening fails. The reopening error is still the one reported.
- **Listeners, web server, recorder path.** The cleanup scopes are correct and the shell quoting is sound.
- **Preparation.** Missing template projects are refused. The fixture digest now covers the generated files as launched, so it differs from the `a1f8cf82` records by design.
- **Reproducibility.** The replica's packager loads after its own `npm ci`, and its archive libraries must resolve inside the replica.
- **Credentials, webview data and the product's process ownership:** no change.

### What could not be verified

- **Not rerun:** virtual on both products, Cursor restricted, the preparation refusals, the unmodified stress lane and the two-replica script. I judged these from the author's records.
- **Cursor extension-host kill:** the probe found another host that was already running, so it does not show an automatic restart there. Code - OSS did restart its host automatically.
- **Setting changes** were made by editing the isolated `settings.json`, not through the Settings UI.
- **Not exercised:** suspend and resume, a startup slower than 30 s, a setting change before the first activation (T3), and enabling a disabled extension.
- **Not tested:** Microsoft VS Code, remote windows, Windows and macOS.

### Before release

- Update `docs/d04-validation.md` to `703eeeb9`, naming `577a8eb` as the build commit and both harness commits. Then rerun `npm run test:release-unit`.
- The evidence tree now mixes the author's rows with my 20 reruns. The author's original set is untouched in `evidence-703eeeb9`. Say which set the record describes.

### Reviewer's files

All under `.tmp/review-703eeeb9/`:

- scripts: `scripts/{rebuild,v-probe,mutants,plugin-tamper,groups}.mjs`, `gates.sh`, `probes.sh`, `lanes.sh`
- gates and rebuild: `gates.txt`, one log per gate, `rebuild.json`, `rebuild.log`
- probes and lanes: `probe-*.log`, `lanes.txt`, `lane-*.log`, `evidence-check.log`
- stress and mutants: `stress-actions.json`, `mutants.log`
- isolation and threads: `home-before.txt`, `home-after.txt`, `pr18-comments.json`

The rerun records are in `.tmp/release/d04/evidence/`.

### Author's resolution — 2026-12-23 (V1–V5)

- **V1, open.** The candidate is unaffected: two clean builds and the
  reviewer's own, each after a fresh `npm ci`, are byte-identical. Follow-up:
  verify and record every bundled package, not only `@setu-ts/common`.
- **V2, answered in the record.** `docs/d04-validation.md` names both source
  commits and the row each produced. The tree was clean at both. Recording
  that in the evidence, and reporting mixed commits, is a follow-up.
- **V3–V5, open.** Follow-ups in the harness and its tests; none changes the
  packaged product.
- **Evidence of record.** The validation record describes the author's runs
  (`evidence-703eeeb9`). The reviewer's reruns are kept apart in
  `evidence-703eeeb9-reviewer`.

## Candidate `c5c7e276`: re-review, 2026-12-25

### Decision

**Releasable for the stated scope**: the D04 free preview for Setu-TS 0.14.1 on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- No finding blocks. I found no way past Workspace Trust, the launch checks, credential handling, the webview's CSP or its data bounds.
- The archive rebuilds byte for byte from `0c9fcd4`, passes the auditor, and holds nothing outside the documented set.
- **W1** is a low-severity product defect: after Clear the panel can state something false about a request. It exposes nothing and starts nothing.
- W2 and W3 are informational product findings. W4–W6 are gaps in the harness; none hides a failure in this candidate as far as I can show.
- The two harness changes in `0b6a0ff` do not weaken a gate. One makes the stress row stricter; the other only affects the trusted positive control.

Reviewer: a separate review agent that did not write this change. It edited no tracked file and made no commit, push, PR comment or other external action.

### Revision audited

- Branch `fix/d04-stress-quality-read` at `042c486`, reviewed over `577a8eb..042c486`.
- Candidate `c5c7e2768a81b06cd445d3fe6017e04992ee8979afd98352d4b5d81a6acfa9e8`, built from `0c9fcd4`.
- `0b6a0ff` changes two release scripts, one test and one test fixture. `042c486` changes documentation. Neither changes a packaged file.
- Not in the diff: `src/editor/run.ts`, `src/launch/{launcher,supervisor,credentials}.ts`, `src/session/`, `src/diagnostics/`, `check-evidence.mjs`, `audit-network.mjs`.

### What the reviewer ran

Everything in this section is my own run unless it says otherwise.

**Candidate**

- `candidate-c5c7e276.vsix` and the canonical `.vsix` both have the candidate's hash.
- A fresh `git archive` of `0c9fcd4`, installed with `npm ci` and built with the repository's `replicaBuild`, gives the same hash.
- The auditor reports no failure over nine entries. I called it directly, so it rewrote no record.
- The archive has `activationEvents: ["*"]`, and untrusted and virtual workspaces unsupported. Its bundles contain no `eval(`, `new Function`, `innerHTML` or webview storage. Its only URLs are loopback, two `localhost` strings in the catalog, and the fixed documentation links.
- Both locks (353 and 42 packages) resolve only from the npm registry, with integrity.

**Gates at `042c486`**

| Gate                             | Result                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, `format:check`, `build` | pass                                                                                                                                     |
| `test:coverage`                  | 152/152; every `src` file at least 90% on branch, function and line (lowest: `extension.ts` branches 90.0, `launcher.ts` functions 90.9) |
| `test:release-unit`              | 194/194                                                                                                                                  |
| `check:d04-evidence`             | "releasable: 26 pass, 0 fail, 0 open", on the author's evidence                                                                          |

**Installed lanes** (harness at `042c486`; first attempt, all pass)

| Lane                           | Code - OSS                 | Cursor                     |
| ------------------------------ | -------------------------- | -------------------------- |
| Trusted (4) and normal cleanup | pass                       | pass                       |
| Restricted, with its control   | pass, 6 control violations | pass, 6 control violations |
| Trust off                      | pass                       | pass                       |
| Egress, Deno and Node          | pass, 0 violations         | pass, 0 violations         |
| Stress                         | pass                       | not a required row         |

- These are 19 of the 26 rows. With them in place the checker still says "releasable: 26 pass, 0 fail, 0 open"; the other 7 rows were the author's.
- Stress: p95 510 ms, max 518 ms, RSS +38.4 MiB, heap +16.6 MiB, 3,896 clipped relationships, no frame gap over 50 ms. The burst was refused and recovered.
- In the egress lanes the extension host connected only to `127.0.0.1:49191` (36 and 38 connections on Code - OSS, 339 and 342 on Cursor). Webview fetch, image and socket were blocked.

**Launch checks.** I generated projects with the published 0.14.1 CLI and ran discovery and `prepareLaunch` on 15 variants of each of five layouts: Node standalone with `.env` and with two custom dotenv files, Deno standalone with a custom dotenv file, and a Node and a Deno workspace.

- All five untouched layouts are accepted.
- Refused in every layout: an extra statement in the entry, a second port line, a changed hostname, a port expression, an entry linked to a file outside the project, an extra `dev` flag, `&& command` after the script, and a dotenv path with `..`.
- Refused in both workspaces: a changed sibling script and a changed runner.
- A different port is refused with a message naming both ports.
- Accepted by design: CRLF line endings, a repeated Node dotenv flag, and, for Node, an added npm `predev`, which `npm_config_ignore_scripts` stops from running.
- The extension's dotenv path rule is the same as the CLI's. It also refuses absolute paths, `//`, `$()`, `;`, backslashes, backticks and flags hidden behind a non-breaking space or newline.

**Webview.** I loaded the archive's own `main.js` and `style.css` in headless Chromium under the product's CSP, with markup, script, `javascript:`, command-link and bidirectional-control text in every label, id, status and relation.

- No element was created from the text, no dialog opened, and the only requests were for the page, script and stylesheet.
- `fetch` and an injected inline script were blocked. `script-src` has no `unsafe-eval`. My `eval` probe returned a value, but it ran through the automation channel, so it says nothing about page code. The bundle contains no `eval`.

**Panel host.** The largest frames I could build are 157–237 KB, under the 256 KiB bound. A flood of 200 messages neither closed the panel nor made it send extra frames, and the real acknowledgement still got through.

**Evidence checker.** I ran it on 13 altered copies of the evidence. It refuses the first run (24 pass, 2 fail), a missing, truncated or failed row, another candidate, a Code - OSS record in a Cursor row, a changed archive, a failed audit, a failed reproduction, and a missing trust-off phase. It accepts three alterations; see W5 and V2.

**Mutation checks.** 16 single-defect mutants of the release scripts in a scratch copy: 10 fail the tests, 6 survive (W6 and V4).

**Isolation.** A path, size and mtime fingerprint of the five real editor folders (424,210 entries) is identical before and after my runs. No process of mine remained, and the lanes' ports were free. The author's evidence folder and the lanes' `profiles` folder were restored.

### The two harness changes in `0b6a0ff`

- **Stress quality read.** It now needs both an empty applied filter and a full page of requests; before, it needed only the page. Removing either condition fails the tests. The first run's record is consistent with the author's explanation: 0 clipped relationships in both attempts, with every other indicator present.
- **Restricted control.** It now throws when the palette has no Refresh, and waits 10 s instead of 3 s. The control must still activate the product and record a violation. The refusal phase and its file rule are unchanged, and its traced window is about 21 s, longer than the control's.
- The cause given for the first Cursor failure is unproven. The document says so.

### Findings: shipped product

**W1 (low; S18): after Clear, a request that did reach its handler can be shown as "Did not reach a handler".**

- **Where:** `src/model/presentation.ts:206` and `:311`; `src/model/capture.ts:22` and `:35-43`.
- **Scenario:** a request's handler has finished, but the request has not, for example because a middleware is still working after `next()`. The user presses Clear, which drops the handler's record. The request's own record arrives afterwards. No handler step is held and every loss counter is 0, so the panel says "Did not reach a handler". `docs/architecture.md:308-310` promises that text only when nothing was lost. The same happens to a request split across a read that was in flight when Clear was pressed, because that batch is dropped whole.
- **Confirmed:** yes, on a real Node application through the real supervisor, client and session. A `/slow` route answered 200 through its handler; with Clear pressed while its middleware waited, the display model read "200 Did not reach a handler", lost 0, evicted 0. Without Clear it read "Route r2". The in-flight read case is confirmed on the model with synthetic records only.
- **Likelihood:** small for fast requests. In 60 rounds of 40 fast requests with a Clear at a random moment it did not occur.
- **Effect:** a developer may look for a routing or authentication fault that does not exist.
- **Suggested fix:** record the last sequence dropped by Clear, or a "cleared" flag with its time. Show "unknown" for a request without a handler step that started before that point.

**W2 (informational; S14): working out the steps of one request can take quadratic time.**

- **Where:** `src/model/presentation.ts:257-258`.
- **Scenario:** each failed step walks all of its ancestors. With 4,095 nested failing steps in one request, one call took 110 ms in the extension host. It runs on every frame and every selection while that request is selected. A normal application has a few steps per request, and only the trusted application can produce this.
- **Confirmed:** yes, on the model with synthetic records. The output stays bounded: 100 steps shown, 3,995 counted as clipped.
- **Suggested fix:** stop the walk at an ancestor already in `passed`.

**W3 (informational; S13, S18): the message budget can drop the last filter change, so an empty box sits above a filtered list.**

- **Where:** `src/presentation/panel.ts:157-160`; `webview/main.ts:60`.
- **Scenario:** the user holds Backspace to delete a long filter. Each repeat sends a message, faster than the budget refills. If the last one is dropped, the box is empty but the list still shows "Nothing matches …" or a partial list. Typing again repairs it.
- **Confirmed:** the host kept an old filter in 4 of 12 simulated runs of 85 to 96 characters at 33 ms per repeat. The shipped webview shows the mismatch without any sign that a message was dropped. I did not reproduce it by hand in an editor. The stress lane's burst relies on the same behaviour, and the earlier candidate also sent one message per keystroke.
- **Suggested fix:** when a frame's filter differs from the one last asked for, send the filter again; or wait briefly after typing before sending.

### Findings: harness and documentation

**W4 (low; S11, S15): the checks that a reopened panel restores nothing can run before the panel has drawn anything.**

- **Where:** `scripts/release/drive-editor.mjs:699` and `:1087`.
- **Scenario:** the redesigned webview builds its heading and empty layout at load. The old one did so only on the first frame. `inspectionFrame` waits for that heading, and `panelState` then returns an empty `state`, not `null`, so `s.state !== null` is already true with no rows. A product that restored cleared records in its first frame would pass if that frame came later than the check.
- **Confirmed:** yes. With the shipped webview and a first frame holding an old record sent after 1.5 s, the harness accepted the panel after 22 ms and reported nothing restored; the record appeared later. The `703eeeb9` webview made the harness wait for the frame. The unit tests do not see this, because their fake panel draws at once.
- **Effect on this candidate:** none for the trusted rows. All eight of the author's records and all eight of mine show one row after reopening, so a drawn panel was read. For stress it cannot be told: an empty result looks the same either way, and the record does not store it. Also, from reading the code, 24 of the 25 stress Clears act on an already empty list, because the load has ended.
- **Suggested fix:** wait for `#app[data-frame]` before reading, and give the fake panel a delayed first frame.

**W5 (informational; S17): the evidence checker does not compare a row's fixture or measured numbers.**

- **Where:** `scripts/release/check-evidence.mjs`, `rowStatus` and `requiredRows`.
- **Scenario:** the Deno trusted record copied over the Node row is accepted as 26 of 26. So is a stress record with a p95 of 99,999 ms and no clipped relationships whose `result` still says `pass`. The lanes write these correctly today; only a wrong file or a harness bug would get through.
- **Confirmed:** yes, on scratch copies. The author's records name the right fixture in every trusted, egress, crash and stress row.
- **Suggested fix:** compare `detail.fixture` with the row, and run `evaluateStress` again on the stored numbers.

**W6 (informational; test gaps): two new harness conditions are not covered by a unit test.**

- **Where:** `scripts/release/host-lanes.mjs:1246` (the control's missing Refresh); `scripts/release/drive-editor.mjs`, `measuredAction` (completion by applied filter).
- **Scenario:** removing either leaves every unit test passing. Without the second, a frame already on its way would count as the answer to a filter, and latency would look better than it is.
- **Confirmed:** yes, by mutation. The code is correct today.
- **Suggested fix:** test the control driver with a palette that has no Refresh, and run `measuredAction` against a DOM with an unrelated frame first.

### Accuracy of `docs/d04-validation.md`

- I compared its tables with the records. Results, times, source commits, versions, process counts, stress numbers, survivor counts and package counts agree. Egress connection counts agree with the author's records.
- The statement that all runs except stress and Restricted Mode used `0c9fcd4` matches each record. The two preparation refusals carry the framework commit instead, because they come from preparation.
- The two first-run failures are reported fairly, and their records are kept.
- "25 Clears, five reopens" is true of what the lane did, but W4 limits what it shows.
- The record still says the review is pending. That is correct until this report is filed.

### Status of earlier findings

- **S1, S3, T1:** still resolved. My trust-off rows on both products refuse with the setting off, after turning it on with the restart declined, and after an extension-host restart; Launch opened nothing each time. **T2 and T3:** unchanged.
- **U1:** open. The auditor still passes a URL written with `\u0040`, with escaped slashes or with an upper-case scheme. The candidate contains none.
- **U2:** open. `const r = require; r(x)`, `process.getBuiltinModule(x)` and `eval("require")` are still not reported. The candidate contains none.
- **U3:** did not recur in the author's runs or mine. The cause is still unknown.
- **U4, U5:** open; their files are not in the diff. I did not test them again.
- **U6:** open; `docs.test.mjs` is not in the diff.
- **V1:** open, reproduced. Preparation and the release build accept an altered `@setu-ts/diagnostics-plugin` and refuse an altered `@setu-ts/common`. This candidate is unaffected: my build followed a fresh `npm ci` and matches byte for byte.
- **V2:** open in the checker, which accepted a mixed source commit without a word. The document names both commits.
- **V3:** no longer applies. The `middleware` term is gone, and an action now ends when the panel reports the filter it applied.
- **V4:** open for four of the five mutants, reproduced. The fifth no longer exists: `measuredAction` was rewritten; see W6.
- **V5:** open, both cases reproduced on synthetic traces.

### Other changes since `703eeeb9`

- **Refusal messages** hold only fixed text, project-relative file names, member names limited to lowercase words and hyphens, and ports. Code - OSS renders them as plain text.
- **Auditor allowance.** It removes two exact catalog statements and allows one documentation link. That cannot hide another URL.
- **CSP, message validation and the frame bound** are unchanged. The one new message value is the `names` documentation topic, which maps to a fixed URL.
- **Uncharged acknowledgement.** It allows one attempt per frame sent, so it cannot be used to flood the host. A forged acknowledgement can use up that attempt, but only code already running in the panel could send it, and the result is that the panel closes.
- **Framework preparation** installs with `--ignore-scripts` and pinned versions, for development only.

### What could not be verified

- **Relied on the author's records:** virtual on both products, both crash rows, web, the two preparation refusals, and the two-replica reproducibility script. My own single rebuild matches both of its replicas.
- **Known only from the record:** the cause of the first Cursor Restricted Mode failure, because its trace was not kept, and the statement that the unchanged lane passed when repeated.
- **Not tested:** Microsoft VS Code, remote windows, Windows, macOS, Cursor's Agents window, suspend and resume, and a startup slower than 30 s.
- W2 and part of W1 rest on synthetic records; W3 on simulated key timing.

### Before release

- File this review and update the "Awaiting review" and "Release decision" text in `docs/d04-validation.md`.
- W1 and W4 are worth fixing first. Neither has to hold this preview.

### Reviewer's files

All under `.tmp/review-c5c7e276/`:

- build and archive: `scripts/rebuild.mjs`, `rebuild.{json,log}`, `audit.mjs`, `x/cand/`
- gates: `gates.txt` and one log per gate
- probes: `scripts/{model-probe,gen-probe,live-clear}.ts`, `web-probe.mjs`, `reopen-probe.mjs`, `checker-probe.mjs`, `mutants.mjs`, `url.mjs`, `plugin-tamper.mjs`, `groups.mjs`, with their logs
- lanes: `scripts/lanes.sh`, `lanes.txt`, `lane-*.log`
- isolation: `home-before.txt`, `home-after.txt`

The rerun records are in `.tmp/release/d04/evidence-c5c7e276-reviewer/`.

### Author's response, 2026-12-25

Not part of the review. The reviewer's text above is unchanged.

- **W1, confirmed, open.** Reproduced on the display model: the same request
  reads as reaching its handler without Clear, and as "Did not reach a
  handler" with it, both with zero losses. The architecture document now
  states the exception. The fix changes the packaged product, so it needs a
  new candidate; whether to hold the release for it is the maintainer's
  decision.
- **W4, confirmed, open.** The checks read a panel whose heading exists before
  its first frame. The trusted records hold one row after reopening, so they
  read a drawn panel; the stress row's five reopens prove nothing either way.
- **W2, W3, W5, W6, open.** Follow-ups. W2 and W3 are in the product; W5 and W6
  are in the harness and its tests.
- **The repeated Cursor lane.** The unchanged Restricted Mode lane was run
  again at `0c9fcd4`, before `0b6a0ff` was written, and passed. A later rerun
  replaced that record, so only the final one is kept.
- **After the review.** `1a460f5` replaces the trusted control's fixed wait
  with a bounded read of the trace (CodeRabbit review of PR 22) and tests the
  missing-Refresh half of W6. The reviewer did not see it. Restricted Mode was
  rerun with it on both products and passed.
- **Evidence of record.** The validation record describes the author's runs:
  the set reviewed is `evidence-c5c7e276`, and the one with the later
  Restricted Mode reruns is `evidence-c5c7e276-pr22`. The reviewer's reruns are
  kept apart in `evidence-c5c7e276-reviewer`.

## Candidate `501f5d8f`: re-review, 2026-12-26

### Decision

**Releasable for the stated scope**: the D04 free preview, version 0.0.2, for Setu-TS 0.14.1 on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- No finding blocks. The code for trust, launch, credentials, transport, process ownership and message validation is unchanged since `v0.0.1`. The CSP is the same too.
- The archive rebuilds byte for byte from `ca3bdb2` and from the branch head.
- W1 and W3 are fixed, and I confirmed both in installed windows of both products. The W1 check pressed Clear during a running request, which no evidence row does.
- **X1** and **X2** are low-severity display defects. Both exist in the released `v0.0.1`; neither exposes data nor starts anything. X3–X7 are informational.

Reviewer: a separate review agent that did not write this change. It edited no tracked file and made no commit, push, comment or other external action.

### Revision audited

- Branch `feat/d04-v0-0-2` at `2d4aaa7`, reviewed over `v0.0.1` (`9d16a7e`)`..2d4aaa7`: PR 24 (merged as `825baf5`), `ca3bdb2`, `2c9b42b` and `2d4aaa7`.
- Candidate `501f5d8fa2f1498549ee5374426323d18695ddbbf2c1b87e7cd2f69e826f85cd`, built from `ca3bdb2`. The two later commits change no packaged file.
- Not in the diff: `src/launch/`, `src/session/`, `src/diagnostics/`, `src/editor/`, `src/discovery/`, `src/extension.ts`, `src/presentation/protocol.ts`, `webview/style.css`, `scripts/build.mjs`, the framework pin files, `audit-network.mjs`, `evidence.mjs`, `docs/security.md`.

### What the reviewer ran

Everything in this section is my own run unless it says otherwise.

**Candidate**

- Fresh `git archive` extractions of `ca3bdb2` and `2d4aaa7` were each checked against git's own blobs, installed with `npm ci` and built with the repository's `replicaBuild`. Both archives are byte-identical to the candidate.
- The auditor reports no failure on the candidate or on my rebuild.
- I compared the packaged contents with the released `c5c7e276`. The nine entries have the same names, and the supervisor, stylesheet, notices and content types are identical.
- `package.json`, the VSIX manifest and the readme differ only in the version.
- `extension.cjs` differs only in the Clear time, the new label, the frame sent on a refused message, and the version. `webview/main.js` differs only by the change to its source.
- The bundles contain no `eval(`, `new Function`, `innerHTML` or webview storage, and no new URL.
- Both locks (353 and 42 packages) resolve only from the npm registry, with integrity.

**Gates**, in my extraction of `2d4aaa7`

| Gate                    | Result                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, `format:check` | pass                                                                                                                                     |
| `test:coverage`         | 156/156; every `src` file at least 90% on branch, function and line (lowest: `extension.ts` branches 90.0, `launcher.ts` functions 90.9) |
| `test:release-unit`     | 197/197                                                                                                                                  |
| `check:d04-evidence`    | "releasable: 26 pass, 0 fail, 0 open" on my records; the same verdict on the author's, through the checker's own function                |

**Installed lanes** (harness at `2d4aaa7`; first attempt, all pass)

| Lane                           | Code - OSS                   | Cursor                        |
| ------------------------------ | ---------------------------- | ----------------------------- |
| Trusted (4) and normal cleanup | pass                         | pass                          |
| Restricted, with its control   | pass, 2 control violations   | pass, 1 control violation     |
| Virtual                        | pass                         | pass                          |
| Trust off                      | pass                         | pass                          |
| Egress, Deno and Node          | pass, 40 and 38 connections  | pass, 343 and 346 connections |
| Crash, Deno and Node workspace | pass, 7 and 9 processes gone | not a required row            |
| Stress                         | pass                         | not a required row            |
| Web                            | pass                         | shared                        |

- These are 24 of the 26 rows. The two preparation refusals are the author's.
- Cursor raised its own trust prompt again in Restricted Mode. The new driver declined it and finished.
- Egress: 0 violations; webview fetch, image and socket blocked.
- Stress: p95 508 ms, max 522 ms, heap +11.0 MiB, RSS 30.5 MiB below baseline, 3,896 clipped relationships, one frame gap over 50 ms (63 ms; not a gate). The first frame after the burst showed the old filter and the next showed the empty one, with no further input.

**Installed probe of the changed behaviour.** I installed the candidate in both products and launched a copy of the `d04-node` fixture. It had one extra middleware that holds a request open for 3 s after its handler.

| Case                                                                 | Both products                                                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 200 through a handler, Clear while it ran                            | "Unknown, cleared while running"; the pane says steps that ended before Clear are not shown |
| 404 without a route, Clear while it ran, nothing cleared             | "Did not reach a handler", which is true                                                    |
| Handler throws, Clear while it ran                                   | the right label, but the wrong step is marked failed (X1)                                   |
| 40 rounds of 25 fast requests, Clear at a random moment              | 800 and 925 rows; no false "Did not reach a handler" on a 200                               |
| Second session in the same window, no new Clear                      | an early 404 reads "Did not reach a handler": the earlier Clear time is gone                |
| Backspace held over 86 to 101 characters, 6 runs                     | list and box always agree, at most 0.97 s after the last key                                |
| Emoji, lone surrogates, NUL, U+2028, bidi, 256 three-byte characters | the host's filter equals the box                                                            |
| 300 characters inserted at once                                      | cut to 256; list and box agree                                                              |

**Model.** In 20,000 random timelines with a Clear and a read in flight, 34,933 requests were shown and none falsely read "Did not reach a handler". The `v0.0.1` source shows 8,708 of 35,202 on the same generator.

**Panel and webview together.** I connected the real `panel.ts` to the archive's own `main.js` in headless Chromium, with messages passed as JSON.

- **No loop.** With 15 kinds of filter text, at the length limit and past it, an idle panel exchanged 0 further frames and 0 filter messages.
- **Over the limit.** Input-method composition can hold more than 256 characters. The host refuses it, nothing repeats, and the text is cut to 256 on commit.
- **Held Backspace.** 12 of 12 runs ended in agreement.
- **Amplification.** A flood of 19,600 invalid messages in 5 s drew 10 frames, the ordinary rate. On the test double, 469,000 messages in 5 s drew 11 frames, the same as `v0.0.1`, and the panel stayed open.
- **Other panel states.** Refused messages send nothing from a panel that is not ready, hidden or disposed.

**Mutation checks.** 29 single-defect mutants in my extraction. All 12 release-script mutants fail the tests. Of 17 product mutants, 12 fail and 5 survive (X6).

**Isolation**

- A path, size and mtime fingerprint of the five real editor folders (424,210 entries) is identical before and after.
- No process of mine remained, and the fixed ports were free.
- The author's evidence was restored and confirmed with `diff -r`; the lanes' `profiles` folder was restored too.
- The `v0.0.1` archive is untouched.

### Review of the changes

- **Clear time.** It is per capture, taken from the application's monotonic clock, only moves forward, and is reset with the session. A request starts no later than its steps end, so a cleared step always covers its request. Losses counted before a Clear are covered as well, because the records after a gap ended later.
- **Hostile times.** An event with a huge time makes every later request without a handler read "unknown" until Stop. That is the safe direction, and only the trusted application can cause it.
- **Refused messages.** The refusal only marks the panel as changed. Frames still wait for the 500 ms interval and an acknowledgement, and the panel asks at most once per frame against a budget of 20 messages a second. The budget still protects the host.
- **Restricted driver.** A palette that is closed no longer counts as "command missing", and one that keeps closing fails the row. This is stricter than before.
- **Burst.** It now needs the panel to recover by itself, and a closed panel no longer counts as recovered. This is also stricter.

### Findings: shipped product

**X1 (low; S18; not blocking): after Clear, the detail pane can mark the wrong step as failed.**

- **Where:** `src/model/presentation.ts:265-275`; shown by `webview/text.ts:44` and `webview/detail.ts:56`.
- **Scenario:** a handler throws, and a middleware that only passes the error on is still working. The user presses Clear, which drops the handler's record. The middleware is then the innermost failed step held, so it is marked as the source.
- **Reproduction:** installed, both products. Without Clear: "Middleware m1", "Handler, failed". With Clear: "Middleware m1, failed", and no handler.
- **Effect:** a developer may look for the fault in the wrong place. The note "Steps that ended before Clear are no longer shown." softens it.
- **Before this change:** the same marking occurs in `v0.0.1`.
- **Related:** when only a request hook was cleared and the handler is held, the pane does not say that a step is missing (model only).
- **Proposed fix:** for a request that began by the Clear time, or when records were lost, mark an innermost failed step as "error passed through or raised here". Show the Clear note for every such request, not only those without a handler.

**X2 (low; S18; not blocking): a panel shown again while nothing changes stays empty and says "Sample data, not a live application".**

- **Where:** `src/presentation/panel.ts:168-173` (`ready` does not mark the panel as changed) and `webview/main.ts:142` (the sample notice is visible until the first frame).
- **Scenario:** after Stop, the user covers the panel with another editor tab and returns. The page starts afresh, but the host believes it is up to date and sends no frame.
- **Reproduction:** installed, both products. Seven seconds after returning, no frame had been drawn and the state and list were empty. The Code - OSS screenshot shows the sample notice above an empty panel. While Live it redraws, because the session changes every 250 ms.
- **Effect:** a false notice and a blank panel until the next change. From reading the code, the notice also shows briefly each time a panel opens.
- **Before this change:** `v0.0.1` behaves the same on the test double.
- **Proposed fix:** set `dirty` when `ready` arrives, and create the sample notice hidden.

**X3 (informational; S13): hiding the panel while a frame is unacknowledged closes it after 5 s.**

- **Where:** `src/presentation/panel.ts:149`; nothing cancels the deadline when the panel is hidden.
- **Reproduction:** on the test double only, with this candidate and with `v0.0.1`. In an editor the window is the few milliseconds between a frame and its acknowledgement; my single hide while Live did not hit it.
- **Proposed fix:** drop the awaited frame when the panel becomes hidden.

**X4 (informational; S18): "cleared while running" also covers requests that were not running, and records without a time are not noted.**

- **Where:** `src/model/presentation.ts:204`; `src/model/capture.ts:58-65`.
- **Scenario:** a 404 that overlapped the last cleared record but finished just before Clear reads "Unknown, cleared while running", although nothing of it was cleared. In the other direction, a cleared handler record without a time still allows "Did not reach a handler". The framework writes such records only before its clock exists, when no request can run.
- **Reproduction:** on the model with synthetic records.
- **Proposed fix:** word it "Unknown, steps may have been cleared", and treat a cleared record without a time as covering every request without a handler.

**X5 (informational; S13): Stop, Clear, a selection or a page change can be dropped without a sign.**

- **Where:** `src/presentation/panel.ts:157-163`; `webview/main.ts:504` compares only the text.
- **Reproduction:** in Chromium, Stop and Clear sent in the same instant as 40 filter changes were ignored. On the test double, Stop was honoured 60 ms later. A person is unlikely to be that quick, the state stays "Live", and the status bar and commands still stop the application.
- **Documentation:** `docs/architecture.md` states this for Clear, Stop and selections, but not for page changes.
- **Proposed fix:** charge Stop to a budget of its own, as the acknowledgement is, and name page changes in the document.

### Findings: tests and harness

**X6 (informational; test gaps): five product mutants survive.**

- `<=` changed to `<` in the Clear comparison (`src/model/presentation.ts:204`).
- A request without a time never counted as cleared (same line).
- "Cleared" shown in place of "records were lost" when both apply (`:211-217`).
- The filter asked for again always at page 0 (`webview/main.ts:58-61`).
- Stop not resetting the filter last asked for (`webview/main.ts:155-160`); without that reset the panel would ask for the old filter again after Stop.

The code is correct today. **Proposed fix:** one assertion for each.

**X7 (informational; S01): the driver reads a palette that needs more than 400 ms to list a command as "command missing".**

- **Where:** `scripts/release/drive-editor.mjs:276-293`. The search is entered again before every reading, so the 5 s wait never gives one search longer than 400 ms.
- **Reproduction:** on a stub palette, a command listed after 350 ms is found; one listed after 600 ms is reported missing after 5.2 s. `v0.0.1` has the same loop.
- **Effect:** "not offered" is weaker evidence than it looks. The refusal rows do not rest on it alone: they also require no activation and no project file access, and the control finds Refresh through the same function.
- **Proposed fix:** re-enter the search less often than it is read, for example every 2 s.

### The evidence and `docs/d04-validation.md`

- All 24 desktop and web records name this candidate and release set. The two preparation refusals carry the framework commit instead, because they come from preparation.
- Restricted Mode names `2c9b42b` and the other 22 name `ca3bdb2`, as the document says.
- The figures agree with the records: process counts, 19 Cursor processes per run, connections and proxy hosts, six control accesses, crash counts, all stress numbers, 148 files, 353 and 42 packages, 156 and 197 tests.
- The first run is reported fairly. Its record shows the palette input present but not visible for 30 s.
- Counts that vary between runs are not defects: mine were 4 and 9 application processes for the two Node fixtures on Code - OSS (author: 5 and 11), and 1 or 2 control accesses (author: 6).
- "No installed row presses Clear during a request" is still true of the rows. The probe above now covers it outside them.
- `evidence/hosts/cursor/` still holds the first run's failure screenshot. It is harmless, but it does not belong to the passing set.

### Status of earlier findings

- **W1:** resolved; confirmed on the model and in both products. **W3:** resolved; confirmed in Chromium and in both products.
- **W2:** open; that code is unchanged and I did not time it again.
- **W4:** open, and correctly described in the record. `drive-editor.mjs:743` and `:1158` can still read a panel before its first frame. All eight of the author's trusted records and all eight of mine show one row after reopening.
- **W5:** open; `check-evidence.mjs` changed only its file names. **W6:** the missing-Refresh half is fixed; the `measuredAction` half is open.
- **U1, U2:** open; the auditor changed only its version. **U3:** did not recur in the author's runs or mine. **U4, U5:** open; not in the diff, not tested again. **U6:** open; only a file name changed there.
- **V1:** open; this candidate is unaffected, because my builds followed a fresh `npm ci`. **V2:** open in the checker; the document names the commits. **V3:** no longer applies. **V4, V5:** open; not tested again.
- **S1, S3, T1:** still resolved; my trust-off rows pass on both products.

### What could not be verified

- **Relied on the author's records:** the two preparation refusals, and the author's two-replica reproducibility run, which my two builds match.
- **Known only from the record:** that Cursor's prompt closed the palette in the first run. My rerun met the same prompt and passed.
- **Not tested:** Microsoft VS Code, remote windows, Windows, macOS, Cursor's Agents window, and suspend and resume.
- **Not repeated:** the previous review's launch-check variants and hostile-text webview probe. The code they cover is unchanged, apart from fixed text added to the pane.
- X3 rests on the test double, X4 on synthetic records and X7 on a stub palette.

### Before release

- File this review and update the "review pending" text in `docs/d04-validation.md`, `ROADMAP.md` and `plans/d04-release.md`.
- X1 and X2 are worth fixing next. Fixing them now would need a new candidate; neither has to hold this one.

### Reviewer's files

All under `.tmp/review-501f5d8f/`:

- builds and archives: `repro-ca3/`, `repro-head/`, `repro-ca3.json`, `repro-head.json`, `x/old/`, `x/new/`, `v001/`
- scripts: `scripts/{rebuild,audit,evidence,mutants,loop-probe,editor-probe,palette-probe}.mjs`, `model-probe.ts`, `panel-host.ts`, `panel-probe.cjs`, `panel-probe-v001.cjs`, `lanes.sh`
- logs: `logs/`, with `gates.txt`, `lanes.txt`, `lane-*.log` and `editor-probe-{code-oss,cursor}.txt`
- screenshots: `shots/`
- isolation: `home-before.txt`, `home-after.txt`

The rerun records are in `.tmp/release/d04/evidence-501f5d8f-reviewer/`. Its two `refusal/` records and the failure screenshot are the author's, carried over.

### Author's response, 2026-12-26

Not part of the review. The reviewer's text above is unchanged.

- **X1, X2, fixed in `9467da7`.** Both are in the released `v0.0.1` as well.
  The maintainer held `0.0.2` for them, so candidate `848acb7a` replaces
  `501f5d8f` and needs a renewed review.
- **X3, fixed in the same commit**, as it is the same frame handling. **X6:**
  the five surviving variants now each fail a test.
- **X4, X7, open.** Follow-ups: X4 is in the product, X7 in the harness.
- **X5.** `docs/architecture.md` now names page changes too. The behaviour is
  unchanged.
- **Evidence of record.** The validation record describes the author's runs,
  kept in `evidence-501f5d8f`. The reviewer's reruns are kept apart in
  `evidence-501f5d8f-reviewer`.

## Candidate `848acb7a`: re-review, 2026-12-26

### Decision

**Releasable for the stated scope**: the D04 free preview, version 0.0.2, for Setu-TS 0.14.1 on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- No finding blocks the archive. X1, X2 and X3 are fixed, and the five test gaps of X6 are closed.
- **Y1 should be corrected before the release is approved.** The installed-runs table in `docs/d04-validation.md` still gives the previous candidate's measurements. This needs a documentation change only, not a new candidate.
- Y2 to Y5 are informational.

Reviewer: a separate review agent that did not write this change. It edited no tracked file and made no commit, push, comment or other external action.

### Revision audited

- Branch `feat/d04-v0-0-2` at `f314f7a`, reviewed over `2d4aaa7..f314f7a`.
- Candidate `848acb7adb722b0549b01a66d624a615b097216a8c4f8419fb7223d00233ded8`, built from `9467da7`. The one later commit changes four documents.
- Product source changed: `src/model/presentation.ts`, `src/presentation/panel.ts`, `webview/detail.ts`, `webview/main.ts`, `webview/text.ts`. Launch, session, diagnostics, discovery, editor and message-validation code did not.
- Of the nine archive entries, only `extension.cjs` and `webview/main.js` differ from `501f5d8f`. The supervisor, stylesheet, manifests, readme, notices and content types are identical. For these unchanged parts I rely on the earlier review.

### What the reviewer ran

Everything here is my own run unless it says otherwise.

**Rebuild and audit.** Fresh `git archive` extractions of `9467da7` and `f314f7a`, each checked against git's own blobs, installed with `npm ci` and built with `replicaBuild`, both give the candidate byte for byte. The auditor reports no failure on the candidate or on my rebuild.

**Gates**, in my extraction of `f314f7a`

| Gate                    | Result                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, `format:check` | pass                                                                                                                                     |
| `test:coverage`         | 161/161; every `src` file at least 90% on branch, function and line (lowest: `extension.ts` branches 90.0, `launcher.ts` functions 90.9) |
| `test:release-unit`     | 197/197                                                                                                                                  |
| `check:d04-evidence`    | "releasable: 26 pass, 0 fail, 0 open", on the author's records and with mine in place                                                    |

**Installed windows**

| Run                                                        | Code - OSS | Cursor  |
| ---------------------------------------------------------- | ---------- | ------- |
| Rows: trusted (4) and normal cleanup, harness at `f314f7a` | pass       | not run |
| Probe: handler throws, Clear while the request runs        | as claimed | same    |
| Probe: 12 quick hides while Live, then 6.5 s               | stays open | same    |
| Probe: hidden for 6.5 s while Live, then shown             | redraws    | same    |
| Probe: after Stop, hidden and shown again                  | redraws    | same    |
| Probe: after Stop, moved to another editor group           | redraws    | same    |

- "As claimed" means "Middleware m1, possible cause", an amber bar, and the note that steps ended before Clear.
- "Redraws" after Stop means "No application is connected", without the sample notice.
- The probe cannot tell whether one of the quick hides met an unacknowledged frame. X3 therefore rests on the test double.

**Failed-step labels.** I generated 40,000 random timelines of nested middleware and handlers, with a Clear and a read in flight, and compared the label with the step that really raised the error.

| Source     | Requests | Named "failed" correctly | Named "failed" wrongly | Steps missing without the note |
| ---------- | -------- | ------------------------ | ---------------------- | ------------------------------ |
| `501f5d8f` | 69,303   | 17,875                   | 10,230                 | 39,788                         |
| `848acb7a` | 68,733   | 13,841                   | 0                      | 0                              |

"Possible cause" appeared 14,041 times. In 990 of those nothing was in fact missing, which is the safe direction.

**Panel frames** (`panel.ts` on the test double)

- **Rate.** 78,600 `ready` messages in 8 s, with no acknowledgement, drew 16 frames, never less than 499 ms apart.
- **Stalled page.** A page that sends `ready` once and then nothing is closed after the deadline. So is a page shown again that never loads, one hidden and shown 20 times, and one that acknowledges only a superseded frame.
- **Hostile page.** Repeating `ready` does keep the panel open without an acknowledgement. That gives a compromised page nothing new, because it could always acknowledge without drawing.
- **Stop and Clear.** `ready` right after either yields an empty frame, then no further frames while idle.
- **Hidden or disposed.** Neither is sent a frame.

**Panel and webview together** (the archive's own page in headless Chromium): the earlier review's probe finds no loop over 15 kinds of filter text, 12 of 12 held-Backspace runs agree, and a page reloaded while nothing changes now draws. Before its first frame, the old page shows the sample notice and the new one does not.

**Mutation checks.** 36 single-defect product mutants in my extraction: 35 fail the tests, one survives (Y3).

**Isolation.** The fingerprint of the five real editor folders (424,210 entries) is identical before and after. No process of mine remains and the fixed ports are free. The author's evidence was restored and confirmed with `diff -rq`.

### Status of X1, X2, X3 and X6

- **X1: resolved** for every case where Clear or a counted loss removed the step. The rule is sound against the framework's source: a chain runs one handler, inner steps are recorded first, and only middleware contains other steps. Two older cases outside Clear remain (Y4).
- **X2: resolved.** Confirmed in both products and in Chromium.
- **X3: resolved** on the test double. The panel stayed open through the quick hides in both products.
- **X6: closed.** Each of the five earlier surviving mutants now fails a test.

### Findings

**Y1 (low; S17; documentation; correct before approval): the installed-runs table describes the previous candidate.**

- **Where:** `docs/d04-validation.md:220`, `:225` and `:227`. The section says that it describes this candidate's runs.
- **Evidence:** the table's figures match `evidence-501f5d8f`, not `evidence-848acb7a`.

| Figure                                    | Document            | Record of `848acb7a` |
| ----------------------------------------- | ------------------- | -------------------- |
| Stress, maximum latency                   | 516 ms              | 564 ms               |
| Stress, RSS and heap change               | +36.0 and +14.6 MiB | -34.5 and +10.5 MiB  |
| Stress, framework loss and host evictions | 39,298 and 56,678   | 39,226 and 56,750    |
| Stress, frame gaps over 50 ms             | none, longest 24 ms | one, of 70 ms        |
| Stress, frames measured                   | 74,498              | 74,678               |
| Egress connections, Code - OSS            | 35 and 36           | 37 and 39            |
| Egress connections, Cursor                | 343 and 343         | 341 and 342          |
| Application processes, Code - OSS         | 3, 5, 7 and 11      | 3, 4, 7 and 9        |

- **Effect:** every row still passes within its bounds, and the frame gap is not a gate. But the record states measurements that this candidate did not produce, and "no frame gap over 50 ms" is false for it.
- **Also:** lines 39-40 say every request that began before Clear carries the note. The rule is that it began by the end of the last cleared record. The author's own "no route" probe shows a request running at Clear without the note, which is correct behaviour.
- **Proposed fix:** take the figures from the current records, and reword that sentence.

**Y2 (informational; S18): after any lost record, a middleware that failed by itself is never named as failed until Clear.**

- **Where:** `src/model/presentation.ts:289-291`. The loss test ignores a held handler and applies to every request.
- **Scenario:** the panel holds 4,096 records. After 1,100 ordinary requests it has dropped 304. A new request whose handler succeeds and whose middleware then throws reads "possible cause", although all of its records are held. After Clear the same request reads "failed". `501f5d8f` said "failed" in both cases.
- **Evidence:** reproduced on the model. `docs/architecture.md` documents the rule, and it errs in the safe direction.
- **Effect:** in a long session the pane stops giving an answer that it has. The pane does not say why; only the footer mentions lost records.
- **Proposed fix:** treat host evictions like Clear, since they also remove the oldest records first: remember when the last evicted record ended.

**Y3 (informational; S13; test gap): no test fails if `ready` bypasses the frame interval.**

- **Where:** `src/presentation/panel.ts:237`. Setting `lastFrameAt` to 0 in `restart()` survives the whole unit and webview suite.
- **Effect:** none today; I measured the interval above. A later change could let a page draw frames as fast as its message budget allows.
- **Proposed fix:** send `ready` several times within 500 ms and assert one frame.

**Y4 (informational; S18; not new): two cases outside Clear still mark the wrong step.**

- **An error that was handled.** `src/model/presentation.ts:282-285` marks every enclosing step as passing the error on, even beyond a middleware that ended normally. If a handler throws, an inner middleware recovers, and the outer middleware then throws its own error, only the handler reads "failed".
- **An error without a record.** In framework 0.14.1, a route's middleware-group selector that throws leaves no record of its own. The enclosing middleware reads "failed".
- **Evidence:** both reproduced on the model with synthetic records, with the same result on `501f5d8f`. The second rests on reading the framework's `#dispatchRouteGroups`; I did not run it in an application.
- **Proposed fix:** stop at the first enclosing step that did not fail. For the second, note the limit in `docs/architecture.md`.

**Y5 (informational; S18): the default pane cuts off "possible cause".**

- **Where:** `webview/style.css:357` gives the name 46% of the row.
- **Evidence:** my Code - OSS screenshot shows "Middleware m1, po…". The amber bar and the tooltip remain, but amber also means "ended the request". The author's record already reports the cut-off text.
- **Proposed fix:** put the result on its own line, or shorten the name instead of the result.

### The unidentified process

**It was very probably Cursor's own JSON language server, and not something the extension started.** Process 88341 itself can no longer be examined. I repeated the situation and recorded every process whose working directory was in the fixture.

- **Same observation, now named.** Right after the Cursor run ended, one process was left: `jsonServerMain`, from Cursor's `json-language-features`. Cursor's extension host had started it before the launch. It lost its parent when the extension host ended, and was gone 0.4 s after the run returned.
- **The application had already ended.** Its four processes in the fixture (npm, tsx, node and esbuild) ended together, 0.4 s before the status bar read "Idle" and over a minute before the editor exited.
- **No supervisor remained.** It works outside the fixture folder, so that list could not show it. A search by its path after the runs found none.
- **Also seen, and Cursor's own:** interactive `zsh` processes in the folder, started by another Cursor service process. The one still running ended with the editor.
- **Code - OSS:** its JSON server ended before the run returned, so its list was empty.

I found no sign that the extension's cleanup leaves a process behind. The author's trusted rows wait up to 10 s for such helpers and passed; their Cursor records show waits of 1.3 to 1.9 s. **Proposed fix:** have the probe name what it finds and wait, as the rows do.

### The evidence and `docs/d04-validation.md`

- All 24 desktop and web records name this candidate, this release set and `9467da7`. The two preparation refusals name the framework commit and are the same files as for `501f5d8f`, as the document explains.
- The account of the interrupted run is accurate: 14 Code - OSS and web rows plus 3 Cursor rows make 17, and every Cursor record comes from the resumed run. The four fingerprints around both parts are identical.
- These figures agree with the records: 148 files, 353 packages in the root lock, 161 and 197 tests, crash counts, control accesses, proxy connections, 19 Cursor processes per run, clipped counts and the filter sequence after the burst. Y1 lists those that do not.
- The earlier findings X4, X5 and X7 are correctly listed as open. I did not test the older open findings again.

### What could not be verified

- **Relied on the author's records:** 21 of the 26 rows. These are all Cursor rows, and on Code - OSS the restricted, virtual, trust-off, egress, crash and stress rows; also the web row and the two refusals. The code behind most of them is unchanged. Stress does exercise the changed frame handling, and I covered that only with the test double and Chromium.
- **Not tested:** Microsoft VS Code, remote windows, Windows, macOS, Cursor's Agents window, and suspend and resume.
- **Synthetic only:** the label results come from generated records shaped like the framework's, apart from the one installed case.

### Reviewer's files

All under `.tmp/review-848acb7a/`:

- builds: `repro-946/`, `repro-head/` and their `.json` files; archive contents in `x/`
- scripts: `scripts/`
- logs: `logs/`, with `gates.txt`, `figures.log`, `mutants.log`, `model-probe*.log`, `panel-probe*.log`, `loop-probe.log`, `procs-{cursor,code-oss}.jsonl`, `probe-*.log` and `lane-code-oss.log`
- screenshots: `shots/`
- isolation: `home-before.txt`, `home-after.txt`

My five rerun records are in `.tmp/release/d04/evidence-848acb7a-reviewer/`; the other 21 there are the author's, carried over.

### Author's response, 2026-12-26

Not part of the review. The reviewer's text above is unchanged.

- **Y1, corrected.** The installed-runs table now gives the figures of
  `evidence-848acb7a`, and the sentence about the Clear note states the rule.
- **Y3, closed.** A test now sends `ready` repeatedly within the interval and
  requires a single frame. It changes nothing packaged.
- **Y2, Y4, Y5, fixed in `1010f50`**, except Y4's second case, an error the
  framework does not record, which `docs/architecture.md` now states. CodeRabbit
  had raised Y2 on PR 25, so candidate `0cdf619d` replaces `848acb7a` and needs a
  renewed review.
- **The process.** The validation record now carries the reviewer's finding.

## Candidate `0cdf619d`: re-review, 2026-12-26

### Decision

**Releasable for the stated scope**: the D04 free preview, version 0.0.2, for Setu-TS 0.14.1 on Linux, on Code - OSS 1.138.0 and Cursor 3.33.38 in `--classic` mode.

- No finding blocks the archive, and none needs a new candidate.
- Y1, Y2, Y3 and Y5 are resolved. So is the first case of Y4; the documented limit for its second case is accurate.
- Z1 is low: a step that outlives its request can still be misreported. Z2 (two stale durations in the record) and Z3 (test gaps) are informational.

Reviewer: a separate review agent that did not write this change. It edited no tracked file and made no commit, push, comment or other external action.

### Revision audited

- Branch `feat/d04-v0-0-2` at `d628c5e`, reviewed over `f314f7a..d628c5e`.
- Candidate `0cdf619d947a4c3dfd25619f7aec54be329f6d99f1ae1e47e78c7eb35801171e`, built from `1010f50`. The one later commit changes four documents.
- Packaged source changed: `src/model/capture.ts`, `src/model/presentation.ts`, `webview/detail.ts`, `webview/style.css` and `README.md`. Launch, session, diagnostics, discovery, editor, panel and message-validation code did not.
- Of the nine archive entries, only `extension.cjs`, `webview/main.js`, `webview/style.css` and `readme.md` differ from `848acb7a`. For the unchanged parts I rely on the earlier reviews.

### What the reviewer ran

Everything here is my own run unless it says otherwise.

**Rebuild and audit.** Fresh `git archive` extractions of `1010f50` and `d628c5e`, checked against git's own blobs and built with `replicaBuild`, both give the candidate byte for byte. The auditor reports no failure on the candidate or on my rebuild, so it accepts the new README text.

**Gates**

| Gate                    | Result                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, `format:check` | pass                                                                                                                                     |
| `test:coverage`         | 164/164; every `src` file at least 90% on branch, function and line (lowest: `extension.ts` branches 90.0, `launcher.ts` functions 90.9) |
| `test:release-unit`     | 197/197                                                                                                                                  |
| `check:d04-evidence`    | "releasable: 26 pass, 0 fail, 0 open", on the author's records                                                                           |

The first three rows ran in my extraction of `d628c5e`, the last in the worktree.

**The framework's behaviour.** I ran 12,000 random requests on the published kernel 0.14.1 and read out all 46,972 records. The requests mixed middleware that times out, catches, rethrows or throws its own error, slow handlers, route groups and failing selectors.

| Assumption                                              | Result                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Sequence numbers have no gaps                           | holds                                                                             |
| End times never go backwards                            | holds                                                                             |
| Untimed records come only before the clock is available | holds here; by reading, a clock that fails later would also leave records untimed |
| A route handler's record comes before its request's     | holds: the kernel makes the request's record wait for the handler                 |
| A middleware's record comes before its request's        | **does not hold**: 2,643 came later, after an outer step stopped waiting (Z1)     |

By reading the source: `lost` is counted only at the start of a batch, the cursor never goes back, a closed ring returns no records and no loss, and a failed start that is retried keeps numbering upwards.

**Random model.** I replayed those real records through a simulated ring with random polling, in-flight reads, Clear, eviction by count and by bytes, and new sessions. Each projection was compared with what the application really did. The eviction limit was lowered to 50 and 300 in two of the variants. The totals count a request once per projection.

| Result over 846,372 projected requests                           | Count   |
| ---------------------------------------------------------------- | ------- |
| "Failed" on the step that threw the error                        | 279,489 |
| "Failed" on another step, although the framework recorded enough | 0       |
| "Failed" on the middleware around a throwing selector (Y4)       | 12,138  |
| "Did not reach a handler" although a route handler ran           | 0       |
| A step missing from before the request's record, with no note    | 0       |
| The loss note although nothing was lost since Clear              | 0       |
| A late step missing, with no note (Z1)                           | 746     |

- **Doubt goes away.** A request that begins after the first record following a loss is not in doubt. The one exception is records that the application itself dropped, as documented.
- **The loss note is slightly broad.** In 0.8% of its appearances, no record was lost while that request ran. This is the safe direction.
- **Control.** The source of `848acb7a` gives 25 wrong "failed" labels in the variant with a 50-record limit.

**Directed cases** on the same kernel, eight with route handlers and one with a stand-in gRPC service: the results are under Y4 and Z1.

**Cost.** With 4,096 records held, a projection takes about 0.27 ms, up from 0.18 ms. The panel draws at most two frames a second, so this has no practical effect. The new map lives only during a projection, and no stated bound changes.

**The detail pane** (the archive's own page in headless Chromium)

- Seven combinations of width (320 to 1,600 px) and font size (13 to 30 px), 13 nested steps and hostile labels.
- All text stayed text: no element was created, no script ran and nothing was requested.
- No result line was cut off, no rows overlapped, and the pane did not scroll sideways.

**Installed windows** (my own probe; no evidence rows)

| Probe                                                | Code - OSS                          | Cursor |
| ---------------------------------------------------- | ----------------------------------- | ------ |
| Handler throws, Clear while the request runs         | "possible cause" in full, with note | same   |
| Slow failing request while thousands of others run   | handler "failed", with loss note    | same   |
| The same request again after the loss, without Clear | handler "failed", no note           | same   |
| Stop                                                 | "No application is connected"       | same   |

- The footer counted 133,434 lost records in Code - OSS and 83,306 in Cursor. This is the first installed run that shows the loss note.
- In both products the failing handler's own record survived the loss. "Possible cause" after a loss therefore rests on the model, the unit tests and Chromium.

**Mutation checks.** 45 single-defect mutants of the changed code: 40 fail the tests, 5 survive (Z3).

**Isolation.** The fingerprint of the five real editor folders (424,210 entries) is identical before and after. No process of mine remains and the fixed ports are free. I ran no evidence rows, and `evidence` is identical to `evidence-0cdf619d` (`diff -rq`).

### Status of Y1 to Y5

- **Y1: resolved.** The figures it listed are now this candidate's. Two durations next to them are not (Z2).
- **Y2: resolved** in the model and in both products.
- **Y3: closed.** The mutant that survived before now fails a test.
- **Y4, first case: resolved.** On the real kernel, an outer middleware that throws after an inner one recovered now reads "failed". Before, it had no mark.
- **Y4, second case: the documented limit is accurate.** With a throwing selector, and with an undeclared group key, the innermost middleware around it reads "failed".
- **Y5: resolved** at every width tested and in both products.

**Is the rule for passed-on errors right in all nestings?** Yes, as far as the records allow. Two limits remain:

- A middleware that catches an error and throws a different one reads as having passed it on. The framework records only that both failed. `docs/architecture.md` states this passing on as a fact; one sentence there would help.
- The nesting could be misread if a step and the one inside it began at exactly the same clock reading and the inner one outlived the outer. I could provoke this only by rounding the times. Two million consecutive readings in Node and in Deno gave no equal pair.

### Findings

**Z1 (low; S18): a step that ends after its request can be missing without a note, and an RPC can read "Did not reach a handler".**

- **Where:** `src/model/presentation.ts:219-220` and `:256-262`; `docs/architecture.md:313`. The rule is that only what is numbered before a request's record can be missing. That is true of route handlers, but not of middleware or of gRPC and WebSocket dispatch.
- **RPC scenario:** a global middleware stops waiting after 20 ms and the RPC takes 60 ms. The request reads "Did not reach a handler" until the RPC ends, then corrects itself. If the RPC's record is lost, the false statement stays, without a note in the pane. `848acb7a` said "unknown" in that last case.
- **Middleware scenario:** a handler fails, an inner middleware catches the error and runs a slow fallback, and an outer one times out. If the inner record is lost, the outer middleware has no mark although its timeout ended the request, and the pane has no note.
- **Evidence:** both reproduced on the real kernel, with the record removed afterwards. The RPC case used a stand-in gRPC service. WebSocket dispatch goes through the same code, but I did not run it.
- **Effect:** small. It needs a middleware that gives up waiting, and for the lasting form also a lost record. The footer still counts the loss.
- **Proposed fix:** state the limit in `docs/architecture.md` now. A lasting fix belongs in the framework, which could make the request's record wait for this work as it does for route handlers. Doubting every request before a gap would bring Y2 back.

**Z2 (informational; S17; documentation): two durations in the egress row are from an earlier candidate.**

- **Where:** `docs/d04-validation.md:235`: "in about 20 s" and "in about 102 s".
- **Evidence:** this candidate's records span 22.6 and 22.4 s on Code - OSS, and 106.3 and 105.6 s on Cursor. The stated values match `501f5d8f` (20.2 and 20.7 s; 102.3 and 102.3 s).
- **Proposed fix:** write 22 s and 106 s.

**Z3 (informational; test gaps): five mutants survive.**

- A held handler settles the doubt about lost records (`presentation.ts`, `unsure`). Only the Clear half of that rule is tested.
- The loss note appears only when no handler is held.
- The loss note also appears for Clear alone.
- The result line loses its colour.
- The result line loses its indent.

**Proposed fix:** extend the "held handler" test with a lost record and check `lost` there; assert that the loss note is absent after Clear alone, and the result line's class.

### The evidence and `docs/d04-validation.md`

- All 24 desktop and web records name this candidate and `1010f50`. The two preparation refusals name the framework commit, as the document explains.
- Apart from Z2, every measured figure I compared agrees with the records:
  - stress: latency, memory, losses, evictions, clipped counts, frames and the longest gap
  - egress: connections (38 and 38; 341 and 343) and proxy connections (1 and 25) with their hosts
  - processes: 3, 4, 7 and 9 on both products, 7 and 9 in the crash rows, and 19 Cursor editor processes per run
  - the restricted row's 6 accesses on each product
  - 148 files, 164 and 197 tests, 424,210 fingerprint entries, and 2.4 s for Cursor's JSON server
- **The simulation claim.** Three runs of the author's simulation (72,051 requests) gave no wrong "failed". The source before X1 gave 771 in one run. I found no log for the figure of 108,000.
- **README.** The releases page lists `v0.0.1` with its own instructions, as the new text says.

### What could not be verified

- **Relied on the author's records:** all 26 rows. I repeated none, because the code they exercise is unchanged apart from the model and the detail pane.
- **Not tested:** Microsoft VS Code, remote windows, Windows, macOS, Cursor's Agents window, and a real gRPC or WebSocket service.
- **Not repeated:** the older open findings.

### Reviewer's files

All under `.tmp/review-0cdf619d/`:

- builds: `repro-1010/`, `repro-head/` and their `.json` files; archive contents, source copies and real records in `x/`
- scripts: `scripts/`, with `gen.mjs` (real records), `replay.ts` (random model), `directed.mjs`, `render.mjs`, `mutants.mjs`, `bench.ts` and `editor-probe.mjs`
- logs: `logs/`, with `gates.txt`, `replay-*.log`, `directed-*.log`, `mutants.log`, `figures*.log`, `audit.log`, `render.log`, `bench.log` and `probe-*.log`
- screenshots: `shots/`
- isolation: `home-before.txt`, `home-after.txt`

### Author's response, 2026-12-26

Not part of the review. The reviewer's text above is unchanged.

- **Z1, documented** in `docs/architecture.md`, with the limit for an error that
  a middleware replaces. The lasting fix belongs in the framework.
- **Z2, corrected.**
- **Z3, closed.** Each of the five variants now fails a test. That changes
  nothing packaged.
- **The figure of 108,000** is the sum of three runs of 6,000 rounds, seeds 1, 7
  and 42. Repeated with the same result, they are now logged in
  `.tmp/run-0cdf619d/logs/simulation.log`.
