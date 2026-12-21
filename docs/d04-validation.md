# D04 validation record

The candidate, how it was built and audited, every installed run, and the
S01–S18 ledger. The plan is [plans/d04-release.md](../plans/d04-release.md);
the independent review is [d04-security-review.md](d04-security-review.md).

## Candidate

| Item                   | Value                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Archive                | `setu-ts-devtool-0.0.1.vsix`                                                                                                               |
| SHA-256                | `6706a910bd9c2451aa091169af99c45e479288e24bb3cd9795a45b57e7b600de`                                                                         |
| Built from             | `feat/d04-preview` at `9426121` (package, reproducibility and every installed run)                                                         |
| Release set            | `@setu-ts/{common,diagnostics-plugin,kernel,runtime,testing,cli}@0.12.0`, resolved before 2026-11-07T16:14:50.087Z, digest `95ebde1286bc…` |
| Framework commit       | `5b5d0d0f9f915e90ba9084a47c8e259bbe46897d` (`v0.12.0`)                                                                                     |
| Tools                  | Node 24.22.1, npm 11.19.1, `tsx` 4.23.15, Deno 2.9.6                                                                                       |
| Bundled framework code | `@setu-ts/common@0.12.0` and `@setu-ts/diagnostics-plugin@0.12.0`, from the npm registry                                                   |

The candidate replaces `682c03fe`, which the independent review of 2026-12-21
blocked on R1: turning Workspace Trust on without the restart the editor asks
for let the product run in a folder never trusted. Since then:

- **A trust-setting change waits for a restart** (`fcc1b00`, a product
  change). The extension records `security.workspace.trust.enabled` at
  activation and refuses unless it was exactly `true` then and still is;
  after any change to it, it refuses and asks for a restart until the next
  activation.
- **Review findings R2–R4 in the harness** (`1c10c49`): the trust-off record
  no longer carries the machine's process list; each run has its own `HOME`;
  egress attributes the product's helper programs to the product.
- **Driver fixes** (`b1b3076`, `9426121`): Select retries refresh, and the
  project is picked once any earlier Refresh has settled.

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
  set; every entry DEFLATE, mode 0100644, 1980-01-01, no extra fields, CRC-32
  verified; no paths, markers, credential values or remote assets; bundles
  parsed for imports (only `vscode` and Node built-ins) and for Deno or
  module-resolution references (none); manifests checked; notices name both
  bundled packages. The bundle and README link the protocol at `5b5d0d0f`.
- **Reproducibility** (`npm run test:reproducible-vsix`): two `git archive`
  extractions of `9426121` (136 files each, checked against the clean tree's
  manifest) each installed, prepared both framework sets, built and packaged
  under `TZ=UTC`, `LC_ALL=C` and `SOURCE_DATE_EPOCH`; both produced the
  candidate, identical in all nine entries.
- **Locks.** The root lock (384 packages) and the CLI lock (35) resolve every
  package from `registry.npmjs.org` with integrity.
- **Coverage.** `npm run test:coverage` (110 tests) and `npm run
test:release-unit` (182 tests) keep every source and release-script file at
  or above 90% branch, function and line coverage.

## Installed runs

Linux 7.3.8 x64, 2026-12-21. Each run installs the candidate with the editor's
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
fingerprint of the user's `~/.cursor`, `~/.vscode-oss` and
`~/.vscode-oss-shared` was identical before and after the whole run.

| Row                                           | Code - OSS | Cursor | What it showed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trusted, Deno and Node, standalone and ws (4) | pass       | pass   | After Select: ports closed, no supervisor, only the editor's JSON language server in the fixture. Modal scope; capture, literal filter, selection, Clear without rewind, hide and reopen; five approved hostile labels shown as text with no effect; every recorded application process (3, 4, 7, 9) gone after close. Restart: activation proven, nothing restored; a launch on an occupied port failed with the neutral message; relaunch, Stop                                                                                                      |
| Normal cleanup summary                        | pass       | pass   | Every trusted fixture left no port open and no application process, after the close and after Stop. Code - OSS exited fully; Cursor stays up after its last window (19 editor processes per run, recorded), as it does without the extension                                                                                                                                                                                                                                                                                                           |
| Restricted (file-traced)                      | pass       | pass   | Restricted Mode shown; no product command offered; no activation; no process touched a Setu-TS file during the invocations. Control: the same copy, trusted, activated the product and tripped the file gate (6 accesses on each)                                                                                                                                                                                                                                                                                                                      |
| Workspace Trust off (file-traced)             | pass       | pass   | The product activated and its view showed "Turn on Workspace Trust (security.workspace.trust.enabled) to use this extension."; Launch opened no modal or input. Then, review R1's case: trust turned on in the profile, the editor's own "requires a restart" prompt declined; the view showed "Restart the editor to apply the Workspace Trust change." and Launch again opened nothing. No process touched a Setu-TS file during either phase; afterwards port 49191 closed, no supervisor; the record keeps only the editor tooling found (6–11 KB) |
| Virtual (file-traced)                         | pass       | pass   | In-memory folder; no product command offered; no activation; no Setu-TS file access                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Egress, Deno and Node standalone (2)          | pass       | pass   | Under `strace` the extension host, and the product's helper programs it starts (traced `execve`), reached only `127.0.0.1:49191` (Code - OSS 47 and 51 connections in 36 s; Cursor 347 and 347 in about 130 s); no DNS, IPv6, proxy or remote attempt. Every proxy connection was the editor's own (Code - OSS one; Cursor 25, to `cursor.sh`, `x.ai` and `gvt1.com` hosts); webview fetch, image and socket blocked; one allowlisted documentation URL                                                                                                |
| Crash, Deno and Node workspace (2)            | pass       | —      | Extension host killed while Live: the application ended with it (7 and 9 recorded processes, none survived); the reopened profile activated and restored nothing                                                                                                                                                                                                                                                                                                                                                                                       |
| Stress, Deno standalone                       | pass       | —      | 1,000 actions: p95 504 ms, max 516 ms (bound 750 ms / 2 s); RSS +44.7 MiB, heap +11.3 MiB; framework loss 39,402, host evictions 56,574, snapshot truncated, clipped nodes 924, relationships 3,566, timeline records 3,996; collector drops 0 (exception below); 100-message burst refused and recovered; 25 Clears, five reopens; no frame gap over 50 ms (max 35 ms) in 75,133                                                                                                                                                                      |
| Web (product-independent)                     | pass       | shared | VS Code web 1.138.0 itself refused the extension ("not a web extension"); no command; no request to a diagnostics port                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nested npm workspace, Bun lock (prepared)     | pass       | shared | Refused by launch preparation and by discovery on generated projects, each after its unmodified copy was accepted                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Crash and stress run on Code - OSS, as the plan requires. The web and refusal
rows run once and do not depend on the desktop product ("shared").

**Documentation link.** The editor confirms an external link unless its product
trusts the host. Code - OSS trusts only `open-vsx.org` and showed the dialog;
Cursor's product trusts `github.com` and opened the link directly. The lane
derives which from the running editor's `product.json`, so a missing dialog on
Code - OSS still fails.

`npm run check:d04-evidence`: **26 pass, 0 fail, 0 open.** The checker covers
the evidence only; the candidate still needs the independent re-review of the R1 fix.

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

| ID  | Prior evidence           | D04 command and result                                                                                                                                                                                               | Candidate  | Disposition    |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------- |
| S01 | D01, D02, D06 validation | Restricted (with trusted control), Workspace-Trust-off (including turned on without a restart, R1), virtual and web lanes pass on both products; regression (both refusals); remote, Windows, macOS unit-tested only | `6706a910` | pending review |
| S02 | D01, D06                 | Regression (discovery and preflight suites); generated Bun-lock and nested-workspace refusals                                                                                                                        | `6706a910` | pending review |
| S03 | D02, D06                 | Regression; trusted lanes on both products: after Select no port, supervisor or non-editor process (F8); the modal names every member                                                                                | `6706a910` | pending review |
| S04 | D02, D06, D04 pin move   | Regression (credential, sibling-blank and `.env` exercises on both runtimes); trusted lanes pair with fresh credentials on both products                                                                             | `6706a910` | pending review |
| S05 | D02, D06                 | Regression (executable, npm environment, recipe matching); trusted lanes on the PATH executables; nested-workspace refusal                                                                                           | `6706a910` | pending review |
| S06 | D02                      | Regression (occupied port, failed startup, fresh launch); installed occupied-port launch fails on both runtimes and products (F7)                                                                                    | `6706a910` | pending review |
| S07 | D02, D03b                | Regression (transport and DTO suites)                                                                                                                                                                                | `6706a910` | pending review |
| S08 | D02, D03                 | Egress lanes on both products: every proxy connection attributed, none the product's (F3); the product's helper programs counted as the product (R4); `strace` role classification; webview CSP attempts             | `6706a910` | pending review |
| S09 | D02, D03b                | Regression (neutral errors, deadline, renewal without retry); installed occupied-port failure shows the neutral Setu-TS message (F7)                                                                                 | `6706a910` | pending review |
| S10 | D02, D06                 | Trusted lanes: recorded application processes gone (F10); normal-cleanup record on both products; regression (resistant child, early root exit)                                                                      | `6706a910` | pending review |
| S11 | D03                      | Regression (generation races, trust turned off while Live); trusted lanes: Clear, Stop, close; restart proves activation before "nothing restored" (F4)                                                              | `6706a910` | pending review |
| S12 | D03                      | Webview suite; approved hostile labels shown as text with no effect (F6); CSP blocks fetch, image and socket; one fixed documentation URL                                                                            | `6706a910` | pending review |
| S13 | D03                      | Panel IPC suite; stress burst refused by the message budget and recovered                                                                                                                                            | `6706a910` | pending review |
| S14 | D03                      | Exact bound suites; stress lane within every bound                                                                                                                                                                   | `6706a910` | pending review |
| S15 | D03                      | Trusted lanes: Clear empties the panel, Stop ends the capture, restart restores nothing after activation (F4); no persistence API in source                                                                          | `6706a910` | pending review |
| S16 | —                        | Crash lanes on both workspace fixtures, reopen after activation (F4); revalidated external cleanup with group guards (F10) on synthetic records                                                                      | `6706a910` | pending review |
| S17 | —                        | Audit, reproducibility (fixtures resolved as of the release), published provenance, installed runs on Code - OSS and Cursor with identity checks (F1, F2)                                                            | `6706a910` | pending review |
| S18 | D03                      | Regression (loss and partial projection); every stress indicator shown except collector drops (F5)                                                                                                                   | `6706a910` | pending review |

## Release decision

**Blocked.** Every package, refusal, Code - OSS and Cursor row passes and the
evidence checker reports no open row, but the independent re-review of
`6706a910` (2026-12-21, recorded in `docs/d04-security-review.md`) found S1:
the trust-setting check is tied to the extension's activation, so turning
trust on before the first activation, or restarting the extension host after
declining the editor's restart, still reaches discovery in an untrusted
folder. Fixing it needs a new candidate. Creating the GitHub release remains a
separate, explicitly authorized action.
