# D04 validation record

The candidate, how it was built and audited, every installed run, and the
S01–S18 ledger. The plan is [plans/d04-release.md](../plans/d04-release.md);
the independent review is [d04-security-review.md](d04-security-review.md).

**Version 0.0.2: released on 2026-12-26** as
[`v0.0.2`](https://github.com/setu-ts/setu-ts-devtool/releases/tag/v0.0.2),
candidate `0cdf619d`; see [Publication](#publication). It passes all 26 rows,
and the independent review of 2026-12-26 found it releasable for the stated
scope. It replaces `848acb7a`, which was reviewed as releasable, to fix what
that review and CodeRabbit's review of PR 25 found. The version before it is
[`v0.0.1`](https://github.com/setu-ts/setu-ts-devtool/releases/tag/v0.0.1),
candidate `c5c7e276`.

## Candidate

| Item                   | Value                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Archive                | `setu-ts-devtool-0.0.2.vsix`                                                                                                                              |
| SHA-256                | `0cdf619d947a4c3dfd25619f7aec54be329f6d99f1ae1e47e78c7eb35801171e`                                                                                        |
| Built from             | `1010f50` on `feat/d04-v0-0-2` (package, reproducibility and every installed run)                                                                         |
| Release set            | `@setu-ts/{common,diagnostics-plugin,kernel,runtime,testing,secrets-plugin,cli}@0.14.1`, resolved before 2026-12-24T07:18:23.071Z, digest `7b191376fbd6…` |
| Framework commit       | `42057574883ae335caa0d75ca0a4c43b411a4495` (`v0.14.1`)                                                                                                    |
| Tools                  | Node 24.22.1, npm 11.19.1, `tsx` 4.23.16, Deno 2.9.6                                                                                                      |
| Bundled framework code | `@setu-ts/common@0.14.1` and `@setu-ts/diagnostics-plugin@0.14.1`, from the npm registry                                                                  |

The candidate replaces `c5c7e276`, released as `v0.0.1`. The release set, the
tools and the list of packaged files are the same. The product changed in these
places:

- **Clear** (W1, PR 24). A request that was still running at Clear reads
  "Unknown, cleared while running", not "Did not reach a handler".
- **Refused filter** (W3, PR 24). A message the budget refuses is answered with
  a frame, and the panel asks again for its filter. The stress row now sends its
  burst right after a frame and requires the panel to recover without further
  input. In Code - OSS the panel showed the old filter, then the last one asked
  for.
- **Failed step after Clear** (X1, `9467da7`). A middleware reads "possible
  cause", not "failed", while a failed step inside it may be missing. Every
  request that began by the end of the last cleared record says that cleared
  steps are not shown.
- **Panel shown again** (X2, X3, `9467da7`). It always gets a frame, the sample
  notice starts hidden, and hiding the panel before it acknowledged a frame no
  longer closes it.
- **Lost records** (Y2 and CodeRabbit, `1010f50`). Only a request that can lack
  a lost record is in doubt, and the pane says so; before, one lost record left
  every request in doubt until Clear.
- **Handled errors** (Y4, `1010f50`). A failure outside a step that handled an
  error is marked as its own. A held handler no longer counts as proof that no
  failed step is missing.
- **Result line** (Y5, `1010f50`). How a step ended has its own line, so a long
  name cannot cut it off.
- **README** (CodeRabbit, `1010f50`). It says where to look while the release
  it names is not published.

In a simulation of about 108,000 requests
(`.tmp/run-0cdf619d/logs/simulation.log`) with overlapping steps, losses, evictions, Clear and timed-out steps, no step was wrongly marked as failed. With
the source before X1 the same simulation marks some wrongly, so it can tell.

No installed row presses Clear during a request or hides the panel. Those rest
on unit tests and on a probe in installed windows of both products
(`.tmp/run-0cdf619d`): after Clear during a request whose handler throws, the
pane shows "possible cause" in full, and after Stop a panel shown again reads
"No application is connected". Right after the Cursor window closed, one process
was in the fixture: Cursor's own JSON language server, gone 2.4 s later.
The review also lost records on purpose in both products: a request that ran during the loss carries the note, and one
after it does not. "Possible cause" after a loss rests on unit tests and a run
in Chromium.

**The run, 2026-12-26: 26 pass, 0 fail**, without interruption. The two refusal
records are generated from the release set and do not depend on the candidate.

### Earlier candidates

`848acb7a`, built from `9467da7`, passed all 26 rows and its independent review
found nothing blocking. It was never published: CodeRabbit's review of PR 25
asked for the change to lost records, and the maintainer had decided to fix Y4
and Y5 with any such change. Its records are kept in
`.tmp/release/d04/evidence-848acb7a`.

`501f5d8f`, built from `ca3bdb2`, passed all 26 rows and its independent review
found nothing blocking. It was never published: the maintainer chose to fix X1
and X2 first. Its records are kept in `.tmp/release/d04/evidence-501f5d8f`. Its
first run, 2026-12-25, had 25 passes and 1 failure. _Restricted Mode, Cursor_
failed with a 30-second wait on the command palette. The screenshot shows
Cursor's own "Do you trust the authors of the files in this folder?" prompt,
raised for its agent's terminal. It closed the palette after the driver had
opened it and before it typed. At `2c9b42b` the driver declines the prompt,
reopens the palette and searches again, and only an open palette can say that a
command is missing. That commit changes the driver and its tests, nothing
packaged. Both products' rows were rerun with it and pass. The first run's
records are kept in `.tmp/release/d04/evidence-501f5d8f-run1`.

Records and archives named below were moved with the `v0.0.1` evidence, out of
the worktree that held them.

`c5c7e276` replaced `703eeeb9` and was built from the merge of PR 21, which
redesigned the inspection panel (`832ac38`), moved the pin to `v0.14.1` with
new launch checks and refusal messages (`9781f88`), fixed a message flood that
closed the panel and a collapsed Route column (`2da5559`), and answered seven
CodeRabbit findings (`e6600a9`). `4fcab29` changes only release scripts.

**First run of `c5c7e276`, 2026-12-25: 24 pass, 2 fail.** Both failed rows were rerun at `0b6a0ff`, and Restricted Mode again at `1a460f5`; both commits change release scripts and their tests and nothing packaged.

- _Stress, Code - OSS_ failed both attempts with "no clipped relationship was
  shown under load". The panel now keeps a filter per tab, and the last
  measured action leaves `route` on Composition. That matches every request,
  so a full page of requests did not show that the cleared filter had been
  answered, and the lane read filtered counts. On the same application's
  snapshot the display model reports 3,896 clipped relationships unfiltered
  and none under `route`. The lane now waits for the filter the panel says it
  applied.
- _Restricted Mode, Cursor_ failed in its trusted control, which must trip the
  file gate: the product activated, but no project file access was seen. The
  unchanged lane passed when repeated, with the usual six accesses. The likely
  cause is the control's fixed 3-second wait under `strace`; the trace was not
  kept, so that is not proven. The control now reads the growing trace until an access the gate would refuse appears, for at most 30 seconds, and fails with its own message when none does or when the palette has no Refresh. Both products' rows
  were rerun with it.

The failed records are kept in `.tmp/release/d04/evidence-c5c7e276-run1`.

`703eeeb9` replaced `a1f8cf82` and was built from the merge of PR 18
(`577a8eb`). It passed every row and the re-review of 2026-12-23, for Setu-TS
0.12.0. The maintainer rejected its panel's presentation on 2026-12-24, so it
was not released; its archive and evidence are kept in `.tmp/archive-0.12.0`.

`a1f8cf82` replaced `caf42c77`, after the first CodeRabbit review of PR 18
(`bc85dcb`, `541bbf6`). One finding changed the product: whether the
extension started with the editor is now the host's delay after the editor
plus the host's own uptime, compared once with 30 seconds; each part alone
could stay under the limit while their sum did not. The others tightened the
auditor (loopback URLs by authority, an entry-count and decompressed-size
budget, module loads esbuild cannot resolve, non-object manifests), the
evidence schema (strings only, real instants) and preparation (the starter
must refuse; every other enabled template must render an entry).

`caf42c77` replaced `98fb9913`, which the independent re-review of
2026-12-21 found releasable, with S1 and S3 resolved, and which reported T1–T3.
At the maintainer's decision T1 is answered with wording and documentation
(`2d310ca`): the refusal for an extension that was not active when the editor
started now says so ("Restart the editor: this extension was not active when
it started."), and the README and security model name the case the review
found (a folder trusted after the first 30 seconds) and the 30-second window
(T3); the egress row states the helper-name limit (T2). The trust design is
unchanged.

`98fb9913` replaced `6706a910`, which the independent re-review of
2026-12-21 blocked on S1: the trust check was tied to the extension's
activation, so turning Workspace Trust on before the extension's first
activation, or running Developer: Restart Extension Host after declining the
editor's restart, still let it run in a folder never trusted. Since then:

- **The trust setting is recorded once per run of the editor** (`5b102b6`, a
  product change). The extension activates when the editor starts
  (`activationEvents: ["*"]`) and records in its global state, keyed by a
  hash of the editor's main process (boot, process id, start time), whether
  the setting was exactly `true` and whether it has changed since. That
  record survives extension-host restarts and window reloads; only a restart
  of the editor starts a new one. Every entry point refuses after a change,
  when the setting differs from the starting value, and when the run started
  without the extension active (installed or enabled while the editor ran).
  The audit requires the startup activation; the trust-off row proves it and
  adds the extension-host restart; the evidence checker requires every phase
  of that row (S3).
- **Harness fixes** (`945055a`): the checker reads those phases where the lane
  records them, and the web record no longer carries the runtime of a desktop
  lane run earlier in the same invocation.

Before that, `6706a910` replaced `682c03fe`, blocked on R1 (a declined restart
within one activation), fixed in `fcc1b00`; R2–R4 were fixed in the harness
(`1c10c49`) and two driver timing defects in `b1b3076` and `9426121`.

Earlier changes since `7490640f`: Workspace Trust off is refused (`473527d`);
Cursor 3.33.38 replaced 3.32.24 at the maintainer's decision (it is now held
at that version); fixtures resolve as of the release set's publication, so
the release digest is `95ebde12`.

## Package

- **Build.** `npm run package:vsix` refuses a dirty tree and anything but
  published provenance, builds with `--framework=published` (no supervisor
  source map, notices naming each bundled package by version, registry URL and
  integrity), stages an allowlist and rewrites the VSCE archive canonically.
- **Audit** (`npm run audit:vsix`): **pass**. Nine entries, exactly the expected
  set; `activationEvents` exactly `["*"]`; every entry DEFLATE, mode 0100644, 1980-01-01, no extra fields, CRC-32
  verified; no paths, markers, credential values or remote assets; bundles
  parsed for imports (only `vscode` and Node built-ins) and for Deno or
  module-resolution references (none); manifests checked; notices name both
  bundled packages. The bundle and README link the protocol at `42057574`.
- **Reproducibility** (`npm run test:reproducible-vsix`): two `git archive`
  extractions of `1010f50` (148 files each, checked against the clean tree's
  manifest) each installed, prepared both framework sets, built and packaged
  under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH`; both produced the
  candidate, identical in all nine entries.
- **Locks.** The root lock (353 packages) and the CLI lock (42) resolve every
  package from `registry.npmjs.org` with integrity.
- **Coverage.** `npm run test:coverage` (164 tests, at `1010f50`) and `npm run test:release-unit` (197 tests, at `1010f50` with this record) keep every source and release-script file at
  or above 90% branch, function and line coverage.

## Installed runs

Linux 7.4.0 x64, 2026-12-26 (the records are in UTC, on 2026-12-25 and 26). Each run installs the candidate with the editor's
own CLI into a fresh, isolated profile, checks the installed files against the
archive, checks that the running editor identifies as the product named, and
drives the real window over loopback CDP. Evidence:
`.tmp/release/d04/evidence/`, checked by `npm run check:d04-evidence`.

| Product    | Version                                      | Build           | Runtime                         | Launch options                      |
| ---------- | -------------------------------------------- | --------------- | ------------------------------- | ----------------------------------- |
| Code - OSS | 1.138.0 (Arch `code 1.138.0-2`)              | `7debcd0e2acd…` | Electron 42.11.18, Node 24.19.0 | `--shared-data-dir` (the run's own) |
| Cursor     | 3.33.38, VS Code 1.147.0 (Arch `cursor-bin`) | `a8bfc87b8541…` | Electron 40.10.6, Node 24.15.0  | `--classic`, `--skip-onboarding`    |

**Isolation and trust.** Every profile has Workspace Trust on, except the
trust-off row's. A run on a trusted folder has that folder recorded as
trusted, as a user's Trust click records it, in the store the product reads:
Code - OSS keeps trust in application-shared storage outside the profile (by
default the user's own `~/.vscode-oss-shared`, which earlier runs had read),
so each Code - OSS run gets its own `--shared-data-dir`; Cursor keeps it in
the profile. Cursor's two options are its own: `--classic` opens the editor
window (a relaunched profile can otherwise open the Agents, or Grok Build,
window) and `--skip-onboarding` keeps its Grok Build sign-in screen off the
editor. No account is used, and the Agents window is not qualified. Each run
also has its own `HOME` (review R3): Cursor keeps `~/.cursor` whatever the
profile, and both editors read `~/.<product>/argv.json`; only Deno's cache
stays the user's, so the application runs as it would for the user. A
fingerprint (path, size, modification time) of the user's `~/.cursor`,
`~/.vscode-oss`, `~/.vscode-oss-shared`, `~/.config/Cursor` and
`~/.config/Code - OSS`, 424,210 entries, was identical before the first run, after it and after every rerun.

| Row                                           | Code - OSS | Cursor | What it showed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trusted, Deno and Node, standalone and ws (4) | pass       | pass   | After Select: ports closed, no supervisor, only the editor's JSON language server in the fixture. Modal scope; capture, literal filter, selection, Clear without rewind, hide and reopen; five approved hostile labels shown as text with no effect; every recorded application process (3, 4, 7 and 9 on Code - OSS; 3, 4, 7 and 9 on Cursor) gone after close. Restart: activation proven, nothing restored; a launch on an occupied port failed with the neutral message; relaunch, Stop                                                                                                                                                                                                            |
| Normal cleanup summary                        | pass       | pass   | Every trusted fixture left no port open and no application process, after the close and after Stop. Code - OSS exited fully; Cursor stays up after its last window (19 editor processes per run, recorded), as it does without the extension                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Restricted (file-traced)                      | pass       | pass   | Restricted Mode shown; no product command offered; no activation; no process touched a Setu-TS file during the invocations. Control: the same copy, trusted, activated the product and tripped the file gate (it ends at the first reading that shows one: 6 accesses on each)                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Workspace Trust off (file-traced)             | pass       | pass   | The product activated when the editor started (activation event `*`), before any command, and its view showed "Turn on Workspace Trust (security.workspace.trust.enabled) to use this extension."; Launch opened no modal or input. Review R1's case: trust turned on in the profile, the editor's own "requires a restart" prompt declined; the view showed "Restart the editor to apply the Workspace Trust change." and Launch opened nothing. Review S1's case: Developer: Restart Extension Host started a new extension host, which still showed the restart refusal, and Launch opened nothing. No process touched a Setu-TS file during any phase; afterwards port 49191 closed, no supervisor |
| Virtual (file-traced)                         | pass       | pass   | In-memory folder; no product command offered; no activation; no Setu-TS file access                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Egress, Deno and Node standalone (2)          | pass       | pass   | Under `strace` the extension host, and the product's helper programs it starts (traced `execve`; a helper counts as the product's only when its executable is named `deno` or `node`, which covers the qualified setup, review S2 and T2), reached only `127.0.0.1:49191` (Code - OSS 38 and 38 connections in about 22 s; Cursor 341 and 343 in about 106 s); no DNS, IPv6, proxy or remote attempt. Every proxy connection was the editor's own (Code - OSS one; Cursor 25, to `cursor.sh`, `x.ai` and `gvt1.com` hosts); webview fetch, image and socket blocked; one allowlisted documentation URL                                                                                                 |
| Crash, Deno and Node workspace (2)            | pass       | —      | Extension host killed while Live: the application ended with it (7 and 9 recorded processes, none survived); the reopened profile activated and restored nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Stress, Deno standalone                       | pass       | —      | 1,000 actions: p95 509 ms, max 549 ms (bound 750 ms / 2 s); RSS -30.9 MiB, heap +5.9 MiB (bound 192 / 96 MiB); framework loss 39,310, host evictions 56,666, snapshot truncated, clipped nodes 824, relationships 3,896, requests 1,948; collector drops 0 (exception below); 100-message burst refused, and recovered without further input; 25 Clears, five reopens; no frame gap over 50 ms (longest 42 ms) in 74,687                                                                                                                                                                                                                                                                               |
| Web (product-independent)                     | pass       | shared | VS Code web 1.138.0 itself refused the extension ("not a web extension"); no command; no request to a diagnostics port                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nested npm workspace, Bun lock (prepared)     | pass       | shared | Refused by launch preparation and by discovery on generated projects, each after its unmodified copy was accepted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Crash and stress run on Code - OSS, as the plan requires. The web and refusal
rows run once and do not depend on the desktop product ("shared").

**Documentation link.** The editor confirms an external link unless its product
trusts the host. Code - OSS trusts only `open-vsx.org` and showed the dialog;
Cursor's product trusts `github.com` and opened the link directly. The lane
derives which from the running editor's `product.json`, so a missing dialog on
Code - OSS still fails.

**Restart after a change** (a probe, `.tmp/s1-probe/restart.mjs`, not an evidence row; run on an earlier candidate and not repeated). On a trusted folder with trust on, the setting was turned off
and back on, each restart prompt declined: the product refused with "Restart
the editor to apply the Workspace Trust change." On Code - OSS, accepting the
editor's Restart replaced every editor process; the new run, started with trust
off, showed "Turn on Workspace Trust"; turning it on and accepting Restart
again, the product listed and offered the project. On Cursor, its Restart
button closed Cursor and did not reopen it (its main log ends with the
extension hosts' exit; no new session); started again by hand it is a new
run, as an earlier probe showed: the extension host's parent, the editor's
main process, outlives an extension-host restart and a window reload and is
replaced by a restart of the editor, on both products.

`npm run check:d04-evidence`: **releasable: 26 pass, 0 fail, 0 open.** The
checker covers the evidence only.

**Fixed ports.** The fixtures keep port 49191, the launch check's reference
port, which is inside Linux's outgoing-port range: another program's
connection, even one just closed, can hold it. The other scaffolding ports
moved below that range in `4fcab29`, after a clean build failed on CI. Holding the port gives the same failure locally; the CI log did not name the cause. The runs recorded here waited until every port
could be bound.

**Collector drops.** The stress gate requires every quality indicator except
collector drops: the framework drops an event only on its own internal
failures (a capture exception, an over-long field, an exhausted sequence),
which no request can cause. Unit tests cover their display (maintainer
decision, 2026-11-16).

### Optional and untested

| Context                                            | Status                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| Remote-SSH, WSL, containers, Codespaces            | Unit-tested only (`env.remoteName` refusal), not exercised installed        |
| Windows                                            | Unit-tested only (`process.platform` refusal), not exercised installed      |
| macOS                                              | Unit-tested only (`process.platform` refusal), not exercised installed      |
| An editor started with `--disable-workspace-trust` | Not detectable by an extension; documented in the README and security model |
| Microsoft Visual Studio Code                       | Not tested; not claimed                                                     |
| Cursor's Agents (Grok Build) window                | Not tested; not claimed                                                     |

## S01–S18 ledger

The release build bundles the published packages, a build-boundary change, so
no prior approval carries on its own: each row rests on the D04 command named,
run against the candidate on both products. "Regression" is
`npm run test:coverage` at the candidate's commit; the prior evidence is the
milestone validation record. "F" names the finding of the `2a4d9b6f` review
that the row's evidence now answers; the next review decides each disposition.

| ID  | Prior evidence           | D04 command and result                                                                                                                                                                                                                                                           | Candidate  | Disposition            |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------- |
| S01 | D01, D02, D06 validation | Restricted (with trusted control), Workspace-Trust-off (activation at the editor's start; turned on without a restart, R1; then an extension-host restart, S1), virtual and web lanes pass on both products; regression (both refusals); remote, Windows, macOS unit-tested only | `0cdf619d` | reviewed at `0cdf619d` |
| S02 | D01, D06                 | Regression (discovery and preflight suites); generated Bun-lock and nested-workspace refusals                                                                                                                                                                                    | `0cdf619d` | reviewed at `0cdf619d` |
| S03 | D02, D06                 | Regression; trusted lanes on both products: after Select no port, supervisor or non-editor process (F8); the modal names every member                                                                                                                                            | `0cdf619d` | reviewed at `0cdf619d` |
| S04 | D02, D06, D04 pin move   | Regression (credential, sibling-blank and `.env` exercises on both runtimes); trusted lanes pair with fresh credentials on both products                                                                                                                                         | `0cdf619d` | reviewed at `0cdf619d` |
| S05 | D02, D06                 | Regression (executable, npm environment, recipe matching); trusted lanes on the PATH executables; nested-workspace refusal                                                                                                                                                       | `0cdf619d` | reviewed at `0cdf619d` |
| S06 | D02                      | Regression (occupied port, failed startup, fresh launch); installed occupied-port launch fails on both runtimes and products (F7)                                                                                                                                                | `0cdf619d` | reviewed at `0cdf619d` |
| S07 | D02, D03b                | Regression (transport and DTO suites)                                                                                                                                                                                                                                            | `0cdf619d` | reviewed at `0cdf619d` |
| S08 | D02, D03                 | Egress lanes on both products: every proxy connection attributed, none the product's (F3); the product's helper programs counted as the product (R4); `strace` role classification; webview CSP attempts                                                                         | `0cdf619d` | reviewed at `0cdf619d` |
| S09 | D02, D03b                | Regression (neutral errors, deadline, renewal without retry); installed occupied-port failure shows the neutral Setu-TS message (F7)                                                                                                                                             | `0cdf619d` | reviewed at `0cdf619d` |
| S10 | D02, D06                 | Trusted lanes: recorded application processes gone (F10); normal-cleanup record on both products; regression (resistant child, early root exit)                                                                                                                                  | `0cdf619d` | reviewed at `0cdf619d` |
| S11 | D03                      | Regression (generation races, trust turned off while Live); trusted lanes: Clear, Stop, close; restart proves activation before "nothing restored" (F4)                                                                                                                          | `0cdf619d` | reviewed at `0cdf619d` |
| S12 | D03                      | Webview suite; approved hostile labels shown as text with no effect (F6); CSP blocks fetch, image and socket; one fixed documentation URL                                                                                                                                        | `0cdf619d` | reviewed at `0cdf619d` |
| S13 | D03                      | Panel IPC suite; stress burst refused by the message budget and recovered                                                                                                                                                                                                        | `0cdf619d` | reviewed at `0cdf619d` |
| S14 | D03                      | Exact bound suites; stress lane within every bound                                                                                                                                                                                                                               | `0cdf619d` | reviewed at `0cdf619d` |
| S15 | D03                      | Trusted lanes: Clear empties the panel, Stop ends the capture, restart restores nothing after activation (F4); diagnostics, captures and session authority are never persisted (only the Workspace Trust record is kept in global state)                                         | `0cdf619d` | reviewed at `0cdf619d` |
| S16 | —                        | Crash lanes on both workspace fixtures, reopen after activation (F4); revalidated external cleanup with group guards (F10) on synthetic records                                                                                                                                  | `0cdf619d` | reviewed at `0cdf619d` |
| S17 | —                        | Audit, reproducibility (fixtures resolved as of the release), published provenance, installed runs on Code - OSS and Cursor with identity checks (F1, F2)                                                                                                                        | `0cdf619d` | reviewed at `0cdf619d` |
| S18 | D03                      | Regression (loss and partial projection); every stress indicator shown except collector drops (F5)                                                                                                                                                                               | `0cdf619d` | reviewed at `0cdf619d` |

## Release decision

**Releasable for the stated scope.** The independent review of 2026-12-26 found
nothing that blocks `0cdf619d`: the candidate rebuilds byte for byte, and only
the capture's bookkeeping, the display model, the detail pane and the README
differ from `848acb7a`. Over real records of the 0.14.1 kernel, replayed with
losses, evictions and Clear, it marked a step wrongly as failed only in the
documented case below. The reviewer ran a probe in both products and relied on
this record for the 26 rows. The maintainer approved its
publication. Still open:

- **W4 (low, harness).** The checks that a reopened panel restores nothing can
  read it before it draws. The trusted records show that they did not; for the
  stress row it cannot be told.
- **Z1 (low, product and framework).** Work that outlives a middleware that
  stopped waiting for it can be missing without a note, and such an RPC can read
  "Did not reach a handler". `docs/architecture.md` says so.
- **Y4, second case (informational, framework).** An error the framework does
  not record, such as one thrown by a route group's middleware selector, is
  marked on the middleware around it. `docs/architecture.md` says so.
- **Informational or earlier:** X4, X5, X7, W2, W5, the rest of W6, U1–U6, V1,
  V2, V4 and V5. V3 no longer applies.

## Publication

### `v0.0.2`

With the maintainer's approval, `0cdf619d` was published on 2026-12-26 as the
GitHub pre-release `v0.0.2`, tagged on `main` at `44caaba` after CI passed there.
Nothing packaged changed between `1010f50` and that commit, and two clean
rebuilds from it are byte-identical to the candidate. The published VSIX and
checksum file, downloaded without signing in, pass `sha256sum -c` and match the
candidate. In fresh profiles of Code - OSS and Cursor the download installs, and
it replaces an installed `v0.0.1`; the installed copy was listed, not launched.
Open VSX and the Marketplace remain separate, explicitly authorized actions.

### `v0.0.1`

With the maintainer's approval, `c5c7e276` was published on 2026-12-25 as the
GitHub pre-release `v0.0.1`, tagged on `main` at `9d16a7e` after CI passed there.
Nothing packaged changed between `0c9fcd4` and that commit, and two clean
rebuilds from it are byte-identical to the candidate. The published VSIX and
checksum file, downloaded without signing in, pass `sha256sum -c` and match the
candidate. The download installs in Code - OSS and in Cursor with fresh
profiles; the installed copy was listed, not launched.
