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
