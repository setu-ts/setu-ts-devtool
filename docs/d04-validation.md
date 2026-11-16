# D04 validation record

The candidate, how it was built and audited, every installed run, and the
S01–S18 ledger. The plan is [plans/d04-release.md](../plans/d04-release.md);
the independent review is [d04-security-review.md](d04-security-review.md).

## Candidate

| Item                   | Value                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| Archive                | `setu-ts-devtool-0.0.1.vsix`                                                                     |
| SHA-256                | `2a4d9b6f1f457a16d944f3636c7e7dc5d54865072d780deeb0caa924c3c38e89`                               |
| Built from             | `feat/d04-preview` at `463db11` (reproducibility) and `8029aba` (installed runs)                 |
| Release set            | `@setu-ts/{common,diagnostics-plugin,kernel,runtime,testing,cli}@0.12.0`, digest `f8995a99185a…` |
| Framework commit       | `5b5d0d0f9f915e90ba9084a47c8e259bbe46897d` (`v0.12.0`)                                           |
| Tools                  | Node 24.22.1, npm 11.19.1, `tsx` 4.23.15, Deno 2.9.6                                             |
| Bundled framework code | `@setu-ts/common@0.12.0` and `@setu-ts/diagnostics-plugin@0.12.0`, from the npm registry         |

The two commits differ only in the plan document; the archive is identical.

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
  bundled packages.
- **Reproducibility** (`npm run test:reproducible-vsix`): two `git archive`
  extractions of `463db11` (131 files each, checked against the clean tree's
  manifest) each installed, prepared both framework sets, built and packaged
  under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH`; both produced the
  candidate, identical in all nine entries.
- **Locks.** The root lock (384 packages) and the CLI lock (35) resolve every
  package from `registry.npmjs.org` with integrity.
- **Coverage.** `npm run test:coverage` (107 tests) and `npm run
test:release-unit` keep every source and release-script file at or above
  90% branch, function and line coverage.

## Installed runs

Code - OSS 1.138.0 (`7debcd0e2acd…`, Arch package `code 1.138.0-1.1`, Electron
42.11.18, Node 24.19.0) on Linux 7.3.3 x64. Each run installs the candidate
with the editor's own CLI into a fresh extensions directory, checks the
installed files against the archive, and drives the real window over loopback
CDP. Evidence: `.tmp/release/d04/evidence/`, checked by
`npm run check:d04-evidence`.

| Row                                                  | Result   | What it showed                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trusted, Deno and Node, standalone and workspace (4) | pass     | Modal scope (directory, members, instrumented target, runtime with npm version, port); capture, literal filter, selection, Clear without rewind, hide and reopen; ports and processes gone after close; a second session on the same profile restored nothing, relaunched and stopped |
| Normal cleanup summary                               | pass     | Every trusted fixture left no port open and no process, after the close and after Stop                                                                                                                                                                                                |
| Restricted (file-traced)                             | pass     | Restricted Mode shown; no product command offered; the product never activated; no process touched a Setu-TS file during the invocations                                                                                                                                              |
| Virtual (file-traced)                                | pass     | In-memory folder; no product command offered; no activation; no Setu-TS file access                                                                                                                                                                                                   |
| Web                                                  | pass     | VS Code web 1.138.0 itself refused the extension ("not a web extension"); no command; no request to a diagnostics port                                                                                                                                                                |
| Egress, Deno and Node standalone (2)                 | pass     | Under `strace` the extension host reached only `127.0.0.1:49191` (31 and 33 connections); no DNS, IPv6, proxy or remote attempt; webview fetch, image and socket blocked; one allowlisted documentation URL                                                                           |
| Crash, Deno and Node workspace (2)                   | pass     | Extension host killed while Live: the application ended with it (7 and 9 recorded processes, none survived); the reopened profile restored nothing                                                                                                                                    |
| Stress, Deno standalone                              | pass     | 1,000 actions: p95 503 ms, max 509 ms (bound 750 ms / 2 s); RSS +35.2 MiB, heap +2.3 MiB; framework loss, host evictions (56,646), snapshot truncation and clipped records shown; 100-message burst refused and recovered; 25 Clears, five reopens                                    |
| Nested npm workspace, Bun lock                       | pass     | Refused by launch preparation and by discovery on generated projects, each after its unmodified copy was accepted                                                                                                                                                                     |
| **Microsoft VS Code, every row (9)**                 | **open** | Not installed on the qualification machine                                                                                                                                                                                                                                            |

`npm run check:d04-evidence`: **not releasable — 15 pass, 0 fail, 9 open.**

### Optional rows

| Context    | Status                                                                 |
| ---------- | ---------------------------------------------------------------------- |
| Remote-SSH | Unit-tested only (`env.remoteName` refusal), not exercised installed   |
| Windows    | Unit-tested only (`process.platform` refusal), not exercised installed |
| macOS      | Unit-tested only (`process.platform` refusal), not exercised installed |

## S01–S18 ledger

The release build bundles the published packages, a build-boundary change, so
no prior approval carries on its own: each row rests on the D04 command named,
run against the candidate. "Regression" is `npm run test:coverage` at the
candidate's commit; the prior evidence is the milestone validation record.

| ID  | Prior evidence           | D04 command and result                                                                                                           | Candidate  | Disposition    |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------- |
| S01 | D01, D02, D06 validation | Restricted, virtual and web lanes pass (traced, no activation); remote, Windows, macOS unit-tested only; VS Code rows open       | `2a4d9b6f` | pending review |
| S02 | D01, D06                 | Regression (discovery and preflight suites); generated Bun-lock and nested-workspace refusals                                    | `2a4d9b6f` | pending review |
| S03 | D02, D06                 | Regression; trusted lanes: selection runs nothing, the modal names every member and the instrumented one                         | `2a4d9b6f` | pending review |
| S04 | D02, D06, D04 pin move   | Regression (credential, sibling-blank and `.env` exercises on both runtimes); trusted lanes pair with fresh credentials          | `2a4d9b6f` | pending review |
| S05 | D02, D06                 | Regression (executable, npm environment, recipe matching); trusted lanes on the PATH executables; nested-workspace refusal       | `2a4d9b6f` | pending review |
| S06 | D02                      | Regression (occupied port, failed startup, fresh launch)                                                                         | `2a4d9b6f` | pending review |
| S07 | D02, D03b                | Regression (transport and DTO suites)                                                                                            | `2a4d9b6f` | pending review |
| S08 | D02, D03                 | Egress lanes: proxy canary, `strace` role classification, webview CSP attempts                                                   | `2a4d9b6f` | pending review |
| S09 | D02, D03b                | Regression (neutral errors, deadline, renewal without retry); installed failure wording seen in lanes                            | `2a4d9b6f` | pending review |
| S10 | D02, D06                 | Trusted lanes and the normal-cleanup record on both runtimes; regression (resistant child, early root exit)                      | `2a4d9b6f` | pending review |
| S11 | D03                      | Regression (generation races); trusted lanes: Clear, Stop, close, restart and relaunch                                           | `2a4d9b6f` | pending review |
| S12 | D03                      | Webview suite; hostile route paths stay ids (labels unapproved); CSP blocks fetch, image and socket; one fixed documentation URL | `2a4d9b6f` | pending review |
| S13 | D03                      | Panel IPC suite; stress burst refused by the message budget and recovered                                                        | `2a4d9b6f` | pending review |
| S14 | D03                      | Exact bound suites; stress lane within every bound                                                                               | `2a4d9b6f` | pending review |
| S15 | D03                      | Trusted lanes: Clear empties the panel, Stop ends the capture, restart restores nothing; no persistence API in source            | `2a4d9b6f` | pending review |
| S16 | —                        | Crash lanes on both workspace fixtures; revalidated external cleanup proven on synthetic records                                 | `2a4d9b6f` | pending review |
| S17 | —                        | Audit, reproducibility, published provenance, installed Code - OSS runs; VS Code open                                            | `2a4d9b6f` | pending review |
| S18 | D03                      | Regression (loss and partial projection); stress indicators visible                                                              | `2a4d9b6f` | pending review |

## Release decision

**Not releasable.** Every Code - OSS, web and package row passes, but the nine
Microsoft VS Code rows are open: the README names Visual Studio Code 1.138.0 as
a supported editor, so those rows are required. Either they pass on an
installed Microsoft VS Code, or the README drops it (a new candidate). Creating
the GitHub release remains a separate, explicitly authorized action.
