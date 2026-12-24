# D04 validation record

The candidate, how it was built and audited, every installed run, and the
S01–S18 ledger. The plan is [plans/d04-release.md](../plans/d04-release.md);
the independent review is [d04-security-review.md](d04-security-review.md).

**Superseded.** This record describes `703eeeb9`, built for Setu-TS 0.12.0
before the inspection panel was redesigned and the pin moved to 0.14.1
(`feat/d04-inspection-redesign`, 2026-12-24). It will not be released; a new
candidate needs every row and the renewed review.

## Candidate

| Item                   | Value                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Archive                | `setu-ts-devtool-0.0.1.vsix`                                                                                                               |
| SHA-256                | `703eeeb96f9f539d257bb15d7c0034bfe7d2394b08f094596d02d8399e94d024`                                                                         |
| Built from             | `main` at `577a8eb` (package, reproducibility and every installed run except stress, which ran at `38af654`)                               |
| Release set            | `@setu-ts/{common,diagnostics-plugin,kernel,runtime,testing,cli}@0.12.0`, resolved before 2026-11-07T16:14:50.087Z, digest `95ebde1286bc…` |
| Framework commit       | `5b5d0d0f9f915e90ba9084a47c8e259bbe46897d` (`v0.12.0`)                                                                                     |
| Tools                  | Node 24.22.1, npm 11.19.1, `tsx` 4.23.15, Deno 2.9.6                                                                                       |
| Bundled framework code | `@setu-ts/common@0.12.0` and `@setu-ts/diagnostics-plugin@0.12.0`, from the npm registry                                                   |

The candidate replaces `a1f8cf82` and is built from the merge of PR 18. The
second CodeRabbit review (`fca151b`) changed the product in one place: an
empty or non-decimal start time in `/proc` is now refused, not read as a
number, so the run counts as not started with the editor. Its other fixes are
in the release scripts: the installed `@setu-ts/common` is compared with a
separately installed copy, every expected generated project must exist and is
covered by the fixture digest, a replica loads its packager only after its own
install, and the crash lane cleans up when reopening fails.

One of those fixes broke the stress lane, not the product. It required visible
rows after filtering on `request/`, but the panel matches `kind stage` with a
space, so that term can match nothing: both attempts at `577a8eb` ran into the
harness's 3,000 ms limit. `38af654` corrects the terms, and only the stress
row was rerun from it. It changes one release script and its test, and
nothing packaged. Stress passes before this one used the same slash terms and
so timed an empty timeline for them.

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
  bundled packages. The bundle and README link the protocol at `5b5d0d0f`.
- **Reproducibility** (`npm run test:reproducible-vsix`): two `git archive`
  extractions of `577a8eb` (139 files each, checked against the clean tree's
  manifest) each installed, prepared both framework sets, built and packaged
  under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH`; both produced the
  candidate, identical in all nine entries.
- **Locks.** The root lock (384 packages) and the CLI lock (35) resolve every
  package from `registry.npmjs.org` with integrity.
- **Coverage.** `npm run test:coverage` (116 tests) and `npm run
test:release-unit` (191 tests, at `38af654`) keep every source and release-script file at
  or above 90% branch, function and line coverage.

## Installed runs

Linux 7.4.0 x64, 2026-12-23. Each run installs the candidate with the editor's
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
`~/.config/Code - OSS`, 422,031 entries, was identical before and after the
whole run.

| Row                                           | Code - OSS | Cursor | What it showed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trusted, Deno and Node, standalone and ws (4) | pass       | pass   | After Select: ports closed, no supervisor, only the editor's JSON language server in the fixture. Modal scope; capture, literal filter, selection, Clear without rewind, hide and reopen; five approved hostile labels shown as text with no effect; every recorded application process (3, 5, 7 and 11) gone after close. Restart: activation proven, nothing restored; a launch on an occupied port failed with the neutral message; relaunch, Stop                                                                                                                                                                                                                                                  |
| Normal cleanup summary                        | pass       | pass   | Every trusted fixture left no port open and no application process, after the close and after Stop. Code - OSS exited fully; Cursor stays up after its last window (19 editor processes per run, recorded), as it does without the extension                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Restricted (file-traced)                      | pass       | pass   | Restricted Mode shown; no product command offered; no activation; no process touched a Setu-TS file during the invocations. Control: the same copy, trusted, activated the product and tripped the file gate (6 accesses on each)                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Workspace Trust off (file-traced)             | pass       | pass   | The product activated when the editor started (activation event `*`), before any command, and its view showed "Turn on Workspace Trust (security.workspace.trust.enabled) to use this extension."; Launch opened no modal or input. Review R1's case: trust turned on in the profile, the editor's own "requires a restart" prompt declined; the view showed "Restart the editor to apply the Workspace Trust change." and Launch opened nothing. Review S1's case: Developer: Restart Extension Host started a new extension host, which still showed the restart refusal, and Launch opened nothing. No process touched a Setu-TS file during any phase; afterwards port 49191 closed, no supervisor |
| Virtual (file-traced)                         | pass       | pass   | In-memory folder; no product command offered; no activation; no Setu-TS file access                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Egress, Deno and Node standalone (2)          | pass       | pass   | Under `strace` the extension host, and the product's helper programs it starts (traced `execve`; a helper counts as the product's only when its executable is named `deno` or `node`, which covers the qualified setup, review S2 and T2), reached only `127.0.0.1:49191` (Code - OSS 38 connections in 29 s and 116 in 51 s; Cursor 340 and 341 in about 103 s); no DNS, IPv6, proxy or remote attempt. Every proxy connection was the editor's own (Code - OSS one; Cursor 25, to `cursor.sh`, `x.ai` and `gvt1.com` hosts); webview fetch, image and socket blocked; one allowlisted documentation URL                                                                                              |
| Crash, Deno and Node workspace (2)            | pass       | —      | Extension host killed while Live: the application ended with it (7 and 11 recorded processes, none survived); the reopened profile activated and restored nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Stress, Deno standalone                       | pass       | —      | 1,000 actions: p95 502 ms, max 517 ms (bound 750 ms / 2 s); RSS +8.4 MiB, heap +6.6 MiB; framework loss 39,212, host evictions 56,764, snapshot truncated, clipped nodes 924, relationships 3,566, timeline records 3,996; collector drops 0 (exception below); 100-message burst refused and recovered; 25 Clears, five reopens; one frame gap over 50 ms (63 ms) in 75,073                                                                                                                                                                                                                                                                                                                           |
| Web (product-independent)                     | pass       | shared | VS Code web 1.138.0 itself refused the extension ("not a web extension"); no command; no request to a diagnostics port                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nested npm workspace, Bun lock (prepared)     | pass       | shared | Refused by launch preparation and by discovery on generated projects, each after its unmodified copy was accepted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Crash and stress run on Code - OSS, as the plan requires. The web and refusal
rows run once and do not depend on the desktop product ("shared").

**Documentation link.** The editor confirms an external link unless its product
trusts the host. Code - OSS trusts only `open-vsx.org` and showed the dialog;
Cursor's product trusts `github.com` and opened the link directly. The lane
derives which from the running editor's `product.json`, so a missing dialog on
Code - OSS still fails.

**Restart after a change** (a probe, `.tmp/s1-probe/restart.mjs`, not an
evidence row). On a trusted folder with trust on, the setting was turned off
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

**Fixed ports.** The fixtures use fixed ports inside Linux's outgoing-port
range, so another program's connection, even one just closed, can hold one. A
run on 2026-12-22, beside an unrelated soak test, failed its Deno workspace
launches and its reproducibility preparation. Holding one of the ports that
way reproduces both failures; that it was the cause that day was not
recorded. The runs recorded here waited until every port could be bound.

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
| S01 | D01, D02, D06 validation | Restricted (with trusted control), Workspace-Trust-off (activation at the editor's start; turned on without a restart, R1; then an extension-host restart, S1), virtual and web lanes pass on both products; regression (both refusals); remote, Windows, macOS unit-tested only | `703eeeb9` | reviewed at `703eeeb9` |
| S02 | D01, D06                 | Regression (discovery and preflight suites); generated Bun-lock and nested-workspace refusals                                                                                                                                                                                    | `703eeeb9` | reviewed at `703eeeb9` |
| S03 | D02, D06                 | Regression; trusted lanes on both products: after Select no port, supervisor or non-editor process (F8); the modal names every member                                                                                                                                            | `703eeeb9` | reviewed at `703eeeb9` |
| S04 | D02, D06, D04 pin move   | Regression (credential, sibling-blank and `.env` exercises on both runtimes); trusted lanes pair with fresh credentials on both products                                                                                                                                         | `703eeeb9` | reviewed at `703eeeb9` |
| S05 | D02, D06                 | Regression (executable, npm environment, recipe matching); trusted lanes on the PATH executables; nested-workspace refusal                                                                                                                                                       | `703eeeb9` | reviewed at `703eeeb9` |
| S06 | D02                      | Regression (occupied port, failed startup, fresh launch); installed occupied-port launch fails on both runtimes and products (F7)                                                                                                                                                | `703eeeb9` | reviewed at `703eeeb9` |
| S07 | D02, D03b                | Regression (transport and DTO suites)                                                                                                                                                                                                                                            | `703eeeb9` | reviewed at `703eeeb9` |
| S08 | D02, D03                 | Egress lanes on both products: every proxy connection attributed, none the product's (F3); the product's helper programs counted as the product (R4); `strace` role classification; webview CSP attempts                                                                         | `703eeeb9` | reviewed at `703eeeb9` |
| S09 | D02, D03b                | Regression (neutral errors, deadline, renewal without retry); installed occupied-port failure shows the neutral Setu-TS message (F7)                                                                                                                                             | `703eeeb9` | reviewed at `703eeeb9` |
| S10 | D02, D06                 | Trusted lanes: recorded application processes gone (F10); normal-cleanup record on both products; regression (resistant child, early root exit)                                                                                                                                  | `703eeeb9` | reviewed at `703eeeb9` |
| S11 | D03                      | Regression (generation races, trust turned off while Live); trusted lanes: Clear, Stop, close; restart proves activation before "nothing restored" (F4)                                                                                                                          | `703eeeb9` | reviewed at `703eeeb9` |
| S12 | D03                      | Webview suite; approved hostile labels shown as text with no effect (F6); CSP blocks fetch, image and socket; one fixed documentation URL                                                                                                                                        | `703eeeb9` | reviewed at `703eeeb9` |
| S13 | D03                      | Panel IPC suite; stress burst refused by the message budget and recovered                                                                                                                                                                                                        | `703eeeb9` | reviewed at `703eeeb9` |
| S14 | D03                      | Exact bound suites; stress lane within every bound                                                                                                                                                                                                                               | `703eeeb9` | reviewed at `703eeeb9` |
| S15 | D03                      | Trusted lanes: Clear empties the panel, Stop ends the capture, restart restores nothing after activation (F4); diagnostics, captures and session authority are never persisted (only the Workspace Trust record is kept in global state)                                         | `703eeeb9` | reviewed at `703eeeb9` |
| S16 | —                        | Crash lanes on both workspace fixtures, reopen after activation (F4); revalidated external cleanup with group guards (F10) on synthetic records                                                                                                                                  | `703eeeb9` | reviewed at `703eeeb9` |
| S17 | —                        | Audit, reproducibility (fixtures resolved as of the release), published provenance, installed runs on Code - OSS and Cursor with identity checks (F1, F2)                                                                                                                        | `703eeeb9` | reviewed at `703eeeb9` |
| S18 | D03                      | Regression (loss and partial projection); every stress indicator shown except collector drops (F5)                                                                                                                                                                               | `703eeeb9` | reviewed at `703eeeb9` |

## Release decision

**Releasable for the stated scope.** The independent re-review of
`98fb9913` found S1 and S3 resolved and no blocking defect. `caf42c77`
differed from it only in the wording of one refusal and in the README, and
the maintainer decided on 2026-12-22 that it needed no further review.
`a1f8cf82` also changed the trust gate's timing check (`bc85dcb`), which the
re-review of 2026-12-22 found correct. The renewed independent re-review of
2026-12-23 found `703eeeb9` releasable: the trust gate refuses in every case
it tried on both products, the candidate rebuilds byte for byte, and no
finding blocks. U1–U6 and V1–V5 are low or informational; V2 is answered here
and the others remain open. Creating the GitHub release remains a separate,
explicitly authorized action.
