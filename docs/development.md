# Developing the Setu-TS Devtool

This page is for contributors. The [README](../README.md) is written for people
who install the extension; it is packaged in the VSIX, so it carries no
development detail.

## Status and planning

The [roadmap milestone table](../ROADMAP.md#milestones) is the status record
and links each milestone's evidence. Planning documents:

- [Product roadmap](../ROADMAP.md)
- [Framework contracts and compatibility gates](framework-compatibility.md)
- [Extension architecture](architecture.md)
- [Security model and acceptance matrix](security.md)
- [Implementation sequence](../plans/README.md) and the milestone plans in
  [`plans/`](../plans/)
- [Framework addons assessment](framework-addons.md) (historical; predates
  M98d–n — see the [roadmap's framework baseline](../ROADMAP.md#framework-baseline))

## Working alongside the framework

Keep the framework and devtool in separate Git repositories. Open a worktree
from each in a multi-root editor workspace. Changes to framework APIs belong in
the framework repository and its own milestone branch. Each devtool
implementation milestone gets its own branch and keeps its follow-up fixes there
until merge.

The contract register is pinned to the framework `v0.12.0` release commit
`5b5d0d0f9f915e90ba9084a47c8e259bbe46897d` (`scripts/framework-pin.json`), and
the release set is `scripts/framework-release.json`. The devtool accepts the
development entry and scripts `cli@0.12.0` generates for a Deno or Node
project, whether written by `setu new --devtool` or `setu devtool enable`.

## Develop and verify

Use Node 24.22.1, npm 11 and Deno 2.9.6. Prepare a clean framework checkout at
the pin; preparation refuses a different or dirty tree. Open this repository in
local desktop Code OSS on Linux; the engine floor is 1.138.0.

```sh
npm ci
npm run prepare:framework -- ../path-to-clean-pinned-framework
npm run check
npm run format:check
npm test
npm run test:integration
npm run test:coverage
npm run build:dev
npm run test:host
npm run build
npm run test:host -- --production
npm run test:host -- --restricted
```

`npm run build` is the local build (`--framework=local`), from the prepared
source pin. Host tests need a graphical session and `code-oss` on PATH (or
`SETU_TEST_EDITOR` naming an editor executable); each uses an isolated profile.
CI prepares the same pin and runs the non-GUI checks, real Deno and Node
integration tests and the per-file 90% branch/function/line coverage gate.

Press F5 to start the development extension host. The development build also
registers a sample-data command for a synthetic preview; it is absent from the
production bundle and the command palette.

## Release qualification (D04)

The release is built from the published npm packages, not the source pin. The
full sequence and its evidence are in [the D04 plan](../plans/d04-release.md):

```sh
npm run prepare:published-framework
npm run test:release-unit
npm run package:vsix
npm run audit:vsix -- .tmp/release/d04/setu-ts-devtool-0.0.1.vsix
npm run test:reproducible-vsix -- ../path-to-clean-pinned-framework
SETU_TEST_EDITOR=/usr/bin/code-oss npm run test:host:vsix -- \
  --product code-oss --all-local-contexts
npm run test:egress -- --product code-oss
npm run test:crash -- --product code-oss
npm run test:stress -- --product code-oss
npm run test:web -- --product code-oss
```

`package:vsix` refuses a dirty tree and anything but published provenance.
The installed-editor lanes drive a real editor window; the web lane needs
Playwright's Chromium, installed with
`PLAYWRIGHT_BROWSERS_PATH=.tmp/ms-playwright node node_modules/playwright-core/cli.js install chromium`.

## Behaviour notes for contributors

Discovery accepts standalone Deno configs importing Setu packages, standalone
Node projects whose `package.json` depends on a Setu package, and version 1 or 2
`setu.workspace.json` manifests for Deno or Node with members under
`apps/<name>`. A folder with a Deno config is a Deno project even when it also
has a `package.json`. Bun projects are reported as unsupported. A discovered
`dev` task is only a launch candidate; preflight compares entries, tasks,
scripts and runners byte for byte with the catalog.

A Node project runs its `dev` script through `npm run dev` under a fixed npm
environment; its dependencies must already be installed. A project's `.npmrc`
cannot change the shell, preload code or run `predev`/`postdev` scripts during
a launch, and a `.npmrc` that selects another package's script is refused.

If status says **Cleanup required**, new launches stay blocked until
**Setu-TS: Recheck Cleanup** confirms the processes are gone; it only checks
for disappearance. Deliberately detached descendants and abrupt host or
supervisor death are outside the cleanup guarantee.
