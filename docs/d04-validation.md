# D04 validation record

The candidate, how it was built and audited, every installed run, and the
S01–S18 ledger. The plan is [plans/d04-release.md](../plans/d04-release.md);
the independent review is [d04-security-review.md](d04-security-review.md).

## Candidate

| Item                   | Value                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| Archive                | `setu-ts-devtool-0.0.1.vsix`                                                                     |
| SHA-256                | `21bbdbbf63d0b4e6999938abc8ffc39aa987d5dc2526bec04ee64cf7e8dd60cc`                               |
| Built from             | `feat/d04-preview` at `bc8c2f3` (package, reproducibility and every installed run)               |
| Release set            | `@setu-ts/{common,diagnostics-plugin,kernel,runtime,testing,cli}@0.12.0`, digest `f8995a99185a…` |
| Framework commit       | `5b5d0d0f9f915e90ba9084a47c8e259bbe46897d` (`v0.12.0`)                                           |
| Tools                  | Node 24.22.1, npm 11.19.1, `tsx` 4.23.15, Deno 2.9.6                                             |
| Bundled framework code | `@setu-ts/common@0.12.0` and `@setu-ts/diagnostics-plugin@0.12.0`, from the npm registry         |

The candidate replaces `2a4d9b6f`, which the review approved with findings:
fixing F9 changed the bundle (the framework-contract link) and the README (the
remote-window note). `5857912`, which first built it, and `bc8c2f3` differ only
in the release harness; the archive is identical.

## Package

- **Build.** `npm run package:vsix` refuses a dirty tree and anything but
  published provenance, builds with `--framework=published` (no supervisor
  source map, notices naming each bundled package by version, registry URL and
  integrity), stages an allowlist and rewrites the VSCE archive canonically.
- **Audit** (`npm run audit:vsix`): **pass**. Nine entries, exactly the expected
  set; every entry DEFLATE, mode 0100644, 1980-01-01, no extra fields, CRC-32
  verified; no paths, markers, credential values or remote assets; bundles
  parsed for imports (only `vscode` and Node built-ins) and for Deno or
  module-resolution references (none); manifests checked; notices name both
  bundled packages. The bundle and README link the protocol at `5b5d0d0f`.
- **Reproducibility** (`npm run test:reproducible-vsix`): two `git archive`
  extractions of `bc8c2f3` (136 files each, checked against the clean tree's
  manifest) each installed, prepared both framework sets, built and packaged
  under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH`; both produced the
  candidate, identical in all nine entries.
- **Locks.** The root lock (384 packages) and the CLI lock (35) resolve every
  package from `registry.npmjs.org` with integrity.
- **Coverage.** `npm run test:coverage` (107 tests) and `npm run
test:release-unit` (167 tests) keep every source and release-script file at
  or above 90% branch, function and line coverage.

## Installed runs

Code - OSS 1.138.0 (`7debcd0e2acd…`, Arch package `code 1.138.0-2`, Electron
42.11.18, Node 24.19.0) on Linux 7.3.6 x64, 2026-12-03. Each run installs the
candidate with the editor's own CLI into a fresh extensions directory, checks
the installed files against the archive, checks that the running editor
identifies as Code - OSS, and drives the real window over loopback CDP.
Evidence: `.tmp/release/d04/evidence/`, checked by
`npm run check:d04-evidence`.

| Row                                                  | Result   | What it showed                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trusted, Deno and Node, standalone and workspace (4) | pass     | After Select: ports closed, no supervisor, only the editor's JSON language server in the fixture. Modal scope; capture, literal filter, selection, Clear without rewind, hide and reopen; five approved hostile labels shown as text with no effect; every recorded application process (3, 4, 7, 9) gone after close. Restart: activation proven, nothing restored; a launch on an occupied port failed with the neutral message; relaunch, Stop |
| Normal cleanup summary                               | pass     | Every trusted fixture left no port open and no process, after the close and after Stop                                                                                                                                                                                                                                                                                                                                                            |
| Restricted (file-traced)                             | pass     | Restricted Mode shown; no product command offered; no activation; no process touched a Setu-TS file during the invocations. Control: the same copy, trusted, activated the product and tripped the file gate (6 accesses)                                                                                                                                                                                                                         |
| Virtual (file-traced)                                | pass     | In-memory folder; no product command offered; no activation; no Setu-TS file access                                                                                                                                                                                                                                                                                                                                                               |
| Web                                                  | pass     | VS Code web 1.138.0 itself refused the extension ("not a web extension"); no command; no request to a diagnostics port                                                                                                                                                                                                                                                                                                                            |
| Egress, Deno and Node standalone (2)                 | pass     | Under `strace` the extension host reached only `127.0.0.1:49191` (49 connections each); no DNS, IPv6, proxy or remote attempt. One proxy connection per run, attributed to the editor platform (`CONNECT redirector.gvt1.com:443`); webview fetch, image and socket blocked; one allowlisted documentation URL                                                                                                                                    |
| Crash, Deno and Node workspace (2)                   | pass     | Extension host killed while Live: the application ended with it (7 and 9 recorded processes, none survived); the reopened profile activated and restored nothing                                                                                                                                                                                                                                                                                  |
| Stress, Deno standalone                              | pass     | 1,000 actions: p95 503 ms, max 608 ms (bound 750 ms / 2 s); RSS +35.9 MiB, heap +9.8 MiB; framework loss 39,142, host evictions 56,834, snapshot truncated, clipped nodes 924, relationships 3,566, timeline records 3,996; collector drops 0 (exception below); 100-message burst refused and recovered; 25 Clears, five reopens; one frame gap over 50 ms in 75,111                                                                             |
| Nested npm workspace, Bun lock                       | pass     | Refused by launch preparation and by discovery on generated projects, each after its unmodified copy was accepted                                                                                                                                                                                                                                                                                                                                 |
| **Microsoft VS Code, every row (9)**                 | **open** | Not installed on the qualification machine                                                                                                                                                                                                                                                                                                                                                                                                        |

`npm run check:d04-evidence`: **not releasable — 15 pass, 0 fail, 9 open.**

**Collector drops.** The stress gate requires every quality indicator except
collector drops: the framework drops an event only on its own internal
failures (a capture exception, an over-long field, an exhausted sequence),
which no request can cause. Unit tests cover their display (maintainer
decision, 2026-11-16).

### Optional rows

| Context                                 | Status                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------- |
| Remote-SSH, WSL, containers, Codespaces | Unit-tested only (`env.remoteName` refusal), not exercised installed   |
| Windows                                 | Unit-tested only (`process.platform` refusal), not exercised installed |
| macOS                                   | Unit-tested only (`process.platform` refusal), not exercised installed |

## S01–S18 ledger

The release build bundles the published packages, a build-boundary change, so
no prior approval carries on its own: each row rests on the D04 command named,
run against the candidate. "Regression" is `npm run test:coverage` at the
candidate's commit; the prior evidence is the milestone validation record.
"Review findings" names the findings of the `2a4d9b6f` review the row's
evidence now answers; the next review decides each disposition.

| ID  | Prior evidence           | D04 command and result                                                                                                                          | Candidate  | Disposition    |
| --- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------- |
| S01 | D01, D02, D06 validation | Restricted (with trusted control), virtual and web lanes pass; remote, Windows, macOS unit-tested only; VS Code rows open                       | `21bbdbbf` | pending review |
| S02 | D01, D06                 | Regression (discovery and preflight suites); generated Bun-lock and nested-workspace refusals                                                   | `21bbdbbf` | pending review |
| S03 | D02, D06                 | Regression; trusted lanes: after Select no port, supervisor or non-editor process (F8); the modal names every member and the instrumented one   | `21bbdbbf` | pending review |
| S04 | D02, D06, D04 pin move   | Regression (credential, sibling-blank and `.env` exercises on both runtimes); trusted lanes pair with fresh credentials                         | `21bbdbbf` | pending review |
| S05 | D02, D06                 | Regression (executable, npm environment, recipe matching); trusted lanes on the PATH executables; nested-workspace refusal                      | `21bbdbbf` | pending review |
| S06 | D02                      | Regression (occupied port, failed startup, fresh launch); installed occupied-port launch fails on both runtimes (F7)                            | `21bbdbbf` | pending review |
| S07 | D02, D03b                | Regression (transport and DTO suites)                                                                                                           | `21bbdbbf` | pending review |
| S08 | D02, D03                 | Egress lanes: every proxy connection attributed, none the product's (F3); `strace` role classification; webview CSP attempts                    | `21bbdbbf` | pending review |
| S09 | D02, D03b                | Regression (neutral errors, deadline, renewal without retry); installed occupied-port failure shows the neutral Setu-TS message (F7)            | `21bbdbbf` | pending review |
| S10 | D02, D06                 | Trusted lanes: recorded application processes gone (F10); normal-cleanup record on both runtimes; regression (resistant child, early root exit) | `21bbdbbf` | pending review |
| S11 | D03                      | Regression (generation races); trusted lanes: Clear, Stop, close; restart proves activation before "nothing restored" (F4)                      | `21bbdbbf` | pending review |
| S12 | D03                      | Webview suite; approved hostile labels shown as text with no effect (F6); CSP blocks fetch, image and socket; one fixed documentation URL       | `21bbdbbf` | pending review |
| S13 | D03                      | Panel IPC suite; stress burst refused by the message budget and recovered                                                                       | `21bbdbbf` | pending review |
| S14 | D03                      | Exact bound suites; stress lane within every bound                                                                                              | `21bbdbbf` | pending review |
| S15 | D03                      | Trusted lanes: Clear empties the panel, Stop ends the capture, restart restores nothing after activation (F4); no persistence API in source     | `21bbdbbf` | pending review |
| S16 | —                        | Crash lanes on both workspace fixtures, reopen after activation (F4); revalidated external cleanup with group guards (F10) on synthetic records | `21bbdbbf` | pending review |
| S17 | —                        | Audit, reproducibility, published provenance, installed Code - OSS runs with identity checks (F1, F2); VS Code open                             | `21bbdbbf` | pending review |
| S18 | D03                      | Regression (loss and partial projection); every stress indicator shown except collector drops (F5)                                              | `21bbdbbf` | pending review |

## Release decision

**Not releasable.** Every Code - OSS, web and package row passes, but the nine
Microsoft VS Code rows are open: the README names Visual Studio Code 1.138.0 as
a supported editor, so those rows are required. Either they pass on an
installed Microsoft VS Code, or the README drops it (a new candidate). The
candidate also needs a renewed independent review. Creating the GitHub release
remains a separate, explicitly authorized action.
