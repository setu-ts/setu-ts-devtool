import { discover, type Discovery, type Project } from "./discovery/discover";
import { refusal } from "./editor/context";
import { editorRun, trustRecord, TRUST_RECORD } from "./editor/run";
import { RefreshQueue } from "./editor/refresh";
import * as vscode from "vscode";
import { realpath } from "node:fs/promises";
import { connectCommands } from "./editor/connection";
import { InspectionPanel } from "./presentation/panel";
import type { SessionController } from "./session/controller";
let activeSession: SessionController | undefined;
export async function deactivate(): Promise<void> {
  await activeSession?.stop();
  activeSession = undefined;
}
declare const __DEV__: boolean;
interface Row {
  readonly label: string;
  readonly project?: Project;
}
export function activate(context: vscode.ExtensionContext): {
  rows(): readonly string[];
  projectIds(): readonly string[];
  selected(): string | undefined;
} {
  const changed = new vscode.EventEmitter<void>();
  let rows: Row[] = [{ label: "Refresh to discover local Setu-TS projects." }];
  let projects: readonly Project[] = [],
    selected: string | undefined;
  let watchers: vscode.Disposable[] = [],
    debounce: ReturnType<typeof setTimeout> | undefined;
  let uiGeneration = 0;
  let disposed = false,
    sample = false;
  let inspection: InspectionPanel | undefined;
  // Only an explicit true counts as enforced. The setting applies only after
  // an editor restart, so it must have been true when this run of the editor
  // started and still be true now; any change refuses until the editor
  // restarts. The extension activates at startup and records the value per
  // run, which survives extension-host restarts (review S1).
  const trustSetting = () =>
    vscode.workspace
      .getConfiguration("security")
      .get<boolean>("workspace.trust.enabled") === true;
  let trustAtStart = trustRecord(
    context.globalState.get(TRUST_RECORD),
    editorRun(),
    trustSetting(),
  );
  if (trustAtStart) void context.globalState.update(TRUST_RECORD, trustAtStart);
  let trustChanged = trustAtStart?.changed === true;
  const guard = () =>
    refusal({
      trustChanged,
      trustEnabled: trustSetting(),
      trustAtStart: trustAtStart?.enabledAtStart,
      trusted: vscode.workspace.isTrusted,
      desktop: vscode.env.uiKind === vscode.UIKind.Desktop,
      remote: vscode.env.remoteName !== undefined,
      platform: process.platform,
      schemes: (vscode.workspace.workspaceFolders ?? []).map(
        (f) => f.uri.scheme,
      ),
    });
  const clearWatchers = () => {
    for (const w of watchers) w.dispose();
    watchers = [];
  };
  const clear = (label: string) => {
    projects = [];
    selected = undefined;
    rows = [{ label }];
    tree.message = "";
    changed.fire();
  };
  const tree = vscode.window.createTreeView<Row>("setuDevtool.projects", {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getChildren: () => rows,
      getTreeItem: (row) => {
        const item = new vscode.TreeItem(row.label);
        if (row.project) {
          const runtime = row.project.runtime === "node" ? "Node" : "Deno";
          item.description =
            row.project.task === "candidate"
              ? runtime
              : `${runtime}, no dev ${row.project.runtime === "node" ? "script" : "task"}`;
          item.tooltip =
            row.project.task === "candidate"
              ? row.project.root
              : `${row.project.root}\nRun "setu devtool enable${row.project.member === null ? "" : ` ${row.project.member}`}" there to prepare it.`;
          item.command = {
            command: "setuDevtool.select",
            title: "Select project",
            arguments: [row.project.id],
          };
          item.contextValue = "setuProject";
        }
        return item;
      },
    },
  });
  const session = connectCommands(
    context,
    guard,
    () => projects.find((p) => p.id === selected),
    () => (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath),
    () => {
      changed.fire();
      inspection?.update();
    },
  );
  activeSession = session;
  const queue = new RefreshQueue<Discovery>(
    async () => {
      const reason = guard();
      if (reason)
        return { projects: [], watchDirectories: [], issues: [reason] };
      return discover(
        (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath),
      );
    },
    (result) => {
      const reason = guard();
      if (reason) {
        void session.stop();
        clearWatchers();
        clear(reason);
        return;
      }
      sample = false;
      tree.message = "";
      projects = result.projects;
      selected = undefined;
      rows = [
        ...result.projects.map((project) => ({
          label: project.label,
          project,
        })),
        ...result.issues.map((label) => ({ label })),
      ];
      if (!rows.length)
        rows = [
          { label: "No Setu-TS projects found in these workspace folders." },
        ];
      clearWatchers();
      for (const directory of result.watchDirectories) {
        const watcher = vscode.workspace.createFileSystemWatcher(
          new vscode.RelativePattern(
            directory,
            "{setu.workspace.json,deno.json,deno.jsonc,package.json,.npmrc,bun.lock,bun.lockb}",
          ),
        );
        const schedule = () => {
          if (disposed || sample) return;
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => {
            debounce = undefined;
            void queue.request();
          }, 250);
        };
        watchers.push(
          watcher,
          watcher.onDidChange(schedule),
          watcher.onDidCreate(schedule),
          watcher.onDidDelete(schedule),
        );
      }
      changed.fire();
    },
    () => {
      clearWatchers();
      clear("Project discovery failed. Refresh to try again.");
    },
  );
  const refresh = async () => {
    uiGeneration++;
    const reason = guard();
    if (reason) {
      queue.invalidate();
      clearWatchers();
      clear(reason);
      return;
    }
    sample = false;
    await queue.request();
  };
  context.subscriptions.push(
    changed,
    tree,
    vscode.commands.registerCommand("setuDevtool.refresh", refresh),
    vscode.commands.registerCommand("setuDevtool.openInspection", () => {
      if (guard() || disposed) return;
      if (inspection?.closed) inspection = undefined;
      if (inspection) inspection.reveal();
      else inspection = new InspectionPanel(context, session);
    }),
    vscode.commands.registerCommand(
      "setuDevtool.select",
      async (id: unknown) => {
        if (session.busy) return;
        const reason = guard();
        if (reason) {
          queue.invalidate();
          clearWatchers();
          clear(reason);
          return;
        }
        let project: Project | undefined;
        if (id === undefined) {
          const choice = await vscode.window.showQuickPick(
            projects.map((p) => ({ label: p.label, id: p.id })),
            { placeHolder: "Select a project (does not launch it)" },
          );
          if (guard() || disposed) return;
          project = projects.find((p) => p.id === choice?.id);
        } else if (typeof id === "string")
          project = projects.find((p) => p.id === id);
        if (!project) return;
        selected = project.id;
        tree.message = `${project.label} is selected. Run Setu-TS: Launch to review and start it.`;
      },
    ),
    tree.onDidChangeVisibility((event) => {
      if (event.visible && !sample) void refresh();
    }),
    // Workspace Trust turned off while running: stop and forget everything.
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("security.workspace.trust.enabled"))
        return;
      trustChanged = true;
      if (trustAtStart) {
        trustAtStart = { ...trustAtStart, changed: true };
        void context.globalState.update(TRUST_RECORD, trustAtStart);
      }
      const reason = guard();
      if (!reason) return;
      void session.stop();
      uiGeneration++;
      if (debounce) clearTimeout(debounce);
      debounce = undefined;
      queue.invalidate();
      clearWatchers();
      clear(reason);
      sample = false;
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      const activeRoot = session.activeRoot;
      void Promise.allSettled(
        (vscode.workspace.workspaceFolders ?? []).map((f) =>
          realpath(f.uri.fsPath),
        ),
      ).then((results) => {
        if (
          activeRoot &&
          session.activeRoot === activeRoot &&
          !results.some(
            (result) =>
              result.status === "fulfilled" && result.value === activeRoot,
          )
        )
          void session.stop();
      });
      uiGeneration++;
      if (debounce) clearTimeout(debounce);
      debounce = undefined;
      queue.invalidate();
      clearWatchers();
      clear("Workspace changed. Refresh to discover projects.");
      sample = false;
    }),
    {
      dispose: () => {
        disposed = true;
        void session.stop();
        queue.dispose();
        if (debounce) clearTimeout(debounce);
        clearWatchers();
        projects = [];
        rows = [];
        selected = undefined;
        inspection?.dispose();
        inspection = undefined;
      },
    },
  );
  if (__DEV__ && context.extensionMode !== vscode.ExtensionMode.Production) {
    context.subscriptions.push(
      vscode.commands.registerCommand("setuDevtool.sample", async () => {
        if (session.busy) return;
        const reason = guard();
        if (reason) {
          queue.invalidate();
          clearWatchers();
          clear(reason);
          return;
        }
        const generation = ++uiGeneration;
        queue.invalidate();
        clearWatchers();
        if (debounce) clearTimeout(debounce);
        const { sampleLabels, sampleSession } =
          await import("../test/fixtures/sample.js");
        if (disposed || guard() || generation !== uiGeneration) return;
        sample = true;
        projects = [];
        selected = undefined;
        rows = sampleLabels.map((label) => ({ label }));
        tree.message = "Sample data — no live connection";
        inspection?.dispose();
        inspection = new InspectionPanel(context, sampleSession(), true);
        changed.fire();
      }),
      vscode.commands.registerCommand(
        "setuDevtool.verifyInspection",
        () => inspection?.waitForRenderer() ?? Promise.resolve(false),
      ),
    );
  }
  return {
    rows: () => rows.map((r) => r.label),
    projectIds: () => projects.map((p) => p.id),
    selected: () => selected,
  };
}
