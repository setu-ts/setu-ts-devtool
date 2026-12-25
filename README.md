# Setu-TS Devtool

Local development diagnostics for [Setu-TS](https://github.com/setu-ts/setu-ts)
applications: launch a prepared Deno or Node application from your editor, see
each request with its status and duration, follow where its time went through
middleware and handlers, and see how your plugins fit together. Diagnostic data stays on your machine, in memory. No account is
needed, and the extension is free (MIT).

**Version 0.0.2, free preview.** It supports the Setu-TS 0.14.1 release set:
`@setu-ts/common`, `@setu-ts/diagnostics-plugin`, `@setu-ts/kernel`,
`@setu-ts/runtime`, `@setu-ts/testing`, `@setu-ts/secrets-plugin` and
`@setu-ts/cli`, all at 0.14.1. The
[validation record](https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/d04-validation.md)
lists what was exercised and how.

## Supported

| Item        | Supported                                                                              |
| ----------- | -------------------------------------------------------------------------------------- |
| Editor      | Code - OSS 1.138.0, or Cursor 3.33.38 (VS Code 1.147.0) in its editor window; desktop  |
| System      | Linux x64                                                                              |
| Workspace   | A trusted, local folder (`file:`), with Workspace Trust turned on                      |
| Application | Setu-TS 0.14.1 on Deno 2.9.6, or on Node 24 (24.22.1 or later) with npm 11 under `tsx` |
| Project     | Standalone, or a member of a Setu-TS workspace                                         |

Everything else is refused before the extension reads your project or starts
anything: Workspace Trust turned off (`security.workspace.trust.enabled`, which
Cursor ships off), Restricted Mode, virtual and web workspaces, remote windows
(Remote-SSH, WSL, containers, Codespaces), Windows and macOS. Bun projects, and
a Setu-TS workspace nested inside another npm workspace, are refused too. The
refusal in remote windows (Remote-SSH, WSL, containers, Codespaces), Windows
and macOS is unit-tested only; it has not been exercised in an installed
editor. Microsoft Visual Studio Code and Cursor's Agents (Grok Build) window
have not been tested.

Turning Workspace Trust on takes effect only when the editor restarts. Until
then the extension refuses, even after Developer: Reload Window or Developer:
Restart Extension Host. The extension also asks for one restart when it was
not active during the editor's first 30 seconds: when you install or enable it
later, or when you trust the folder later (an untrusted folder keeps it from
starting). Restart the editor once and it works. Cursor keeps running after
its last window closes: quit it before starting it again.

## Install

Download `setu-ts-devtool-0.0.2.vsix` and `setu-ts-devtool-0.0.2.sha256` from
the [v0.0.2 release](https://github.com/setu-ts/setu-ts-devtool/releases/tag/v0.0.2)
into one folder, check the download, then install it:

```sh
sha256sum -c setu-ts-devtool-0.0.2.sha256
code-oss --install-extension setu-ts-devtool-0.0.2.vsix
```

For Cursor, install with `cursor --install-extension setu-ts-devtool-0.0.2.vsix`.
If that release page does not exist yet, version 0.0.2 is not published:
the [releases page](https://github.com/setu-ts/setu-ts-devtool/releases) lists
the versions that are, each with its own instructions.
`sha256sum` must print `setu-ts-devtool-0.0.2.vsix: OK`; do not install a file
that fails the check.

## Prepare a project

The extension launches only projects whose development entry the Setu-TS CLI
generated. Create one with the devtool enabled, or enable it on an existing
project:

```sh
setu new my-app --devtool
setu devtool enable
```

In a workspace, enable a member with `setu devtool enable <member>`. The
extension launches only what the Setu-TS 0.14.1 CLI generates, and says which
file differs when it refuses. For a project from another version, update its
`@setu-ts/*` packages and CLI to 0.14.1, run `setu devtool enable` again and
make any change it asks for: it does not replace a `dev` script or task it did
not write in this form. Your env file can have any path the CLI accepts
(`setu new --dotenv config/dev.env`).

For a Node project, install its dependencies first; the extension never runs
`npm install`.

## Use

1. Turn on Workspace Trust if your editor has it off (in Cursor, set
   `security.workspace.trust.enabled` to `true`), then open the project folder
   and trust it. **Setu-TS Projects** in the Explorer
   lists what was found; run **Setu-TS: Refresh Projects** to look again.
2. Run **Setu-TS: Select Project** and pick one. Selecting runs nothing.
3. Run **Setu-TS: Launch**. For a standalone project, enter the diagnostics
   port the CLI wrote into its `main.dev.ts`. Read the confirmation: it shows
   the folder, every member that will start, the one it inspects, the Deno or
   Node executable and the port. Nothing starts until you choose **Launch**.
4. Run **Setu-TS: Open Inspection**. The panel has four tabs:
   - **Requests**: every request, newest first. Select one to see how long each
     middleware and the handler took, and which step failed.
   - **Composition**: which plugin provides, requires or optionally uses which
     capability, and the middleware in the order it runs.
   - **Routes**: each route's requests, failures and slowest time.
   - **Startup**: how long each startup step took.

   Each tab has its own filter, which matches names, methods, statuses and notes
   as shown, literally. The line at the bottom says
   whether any records were lost; open it for the counts.

5. **Clear capture** drops what the panel holds; it does not fetch earlier
   records again. **Stop application** (or **Setu-TS: Stop Application**) ends
   the whole launch.

### Show names in the panel

The application decides which names leave it. Until it approves them, the panel
shows ids such as `Route r1` or `Plugin p2`. To approve names, list them exactly
in `setu.config.ts`: replace `diagnostics: devtool.diagnostics` with

```ts
diagnostics: {
  ...devtool.diagnostics,
  labels: {
    plugins: ["orders-plugin"],
    capabilities: ["database"],
    routes: ["/orders", "/orders/:id"],
    middleware: ["authentication"],
  },
},
```

Launch again to see them. Leave `main.dev.ts` as the CLI generated it: the
extension refuses to launch a changed one.

**A workspace launch starts every member**, not only the one you selected; only
the selected member is instrumented. Stop ends all of them.

The connection renews itself while the application allows it. An entry the CLI
generated allows 8 hours in total; the status bar shows how much is left. A
connection that reaches its limit stops the launch at the deadline; launch
again to continue.

If the status bar says **Cleanup required**, the extension could not confirm
that every process it started has stopped. Stop any that remain, then run
**Setu-TS: Recheck Cleanup**; new launches are blocked until it succeeds.

The panel's documentation buttons open only these pages:
[architecture](https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/architecture.md),
[security](https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md)
and the
[framework diagnostics contract](https://github.com/setu-ts/setu-ts/blob/42057574883ae335caa0d75ca0a4c43b411a4495/docs/diagnostics-protocol.md).

## Settings

Both are optional, user-level only; workspace values are ignored.

- `setuDevtool.denoPath`: the absolute path of the Deno executable to use.
- `setuDevtool.nodePath`: the absolute path of Node 24 (24.22.1 or later); npm
  11 must be in the same folder.

Without them, the extension looks on your `PATH`, skipping folders inside the
workspace.

## Privacy and security

Apart from opening a documentation page in your browser when you click one,
the extension talks only to the application you launched, on a loopback port,
with a fresh session credential for each launch.
It keeps diagnostics in memory and clears them on Stop. It does not capture
application output. The credential reaches the application through its
environment, so this is not a sandbox against the application you launch or
against other software running as you. See the
[security model](https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md).

## Known limitations

- Linux only, with Deno or Node applications; Bun is not supported.
- One active application per window; no attaching to an already running
  process, and no automatic restart.
- No persistence, export, log capture, source navigation, account, telemetry or
  billing.
- Streamed response completion is not timed; durations are inclusive elapsed
  time. Graph edges show declared composition, not observed calls. Identities
  are local to one application instance.
- An editor started with `--disable-workspace-trust` treats every folder as
  trusted without changing the setting; the extension cannot detect that, so do
  not start it that way.
- In Cursor, closing the window does not quit the editor (it stays up for its
  agents); the application still stops when the window closes.
- If the editor or its extension host crashes, application processes may keep
  running and need stopping by hand.

## Uninstall

```sh
code-oss --uninstall-extension setu-ts.setu-ts-devtool
```

For Cursor, use `cursor --uninstall-extension setu-ts.setu-ts-devtool`.

## License

MIT; see [LICENSE](LICENSE). Contributors: see
[developing the devtool](https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/development.md).
