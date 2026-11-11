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
