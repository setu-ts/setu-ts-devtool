export interface HostContext {
  /**
   * `security.workspace.trust.enabled` changed since this run of the editor
   * started, or differs from the value it started with.
   */
  readonly trustChanged: boolean;
  /** The setting is exactly true now. */
  readonly trustEnabled: boolean;
  /**
   * The setting as this run of the editor started with it, or undefined when
   * that cannot be known (the extension was not active when the run started).
   */
  readonly trustAtStart: boolean | undefined;
  readonly trusted: boolean;
  readonly desktop: boolean;
  readonly remote: boolean;
  readonly platform: string;
  readonly schemes: readonly string[];
}
export function refusal(context: HostContext): string | undefined {
  // The editor applies a trust-setting change only after a restart; until
  // then its trust state no longer matches the setting (review R1).
  if (
    context.trustChanged ||
    (context.trustAtStart !== undefined &&
      context.trustAtStart !== context.trustEnabled)
  )
    return "Restart the editor to apply the Workspace Trust change.";
  // With Workspace Trust off every folder counts as trusted (Cursor ships it
  // off), so the trust refusal would never apply: refuse until it is on.
  if (!context.trustEnabled)
    return "Turn on Workspace Trust (security.workspace.trust.enabled) to use this extension.";
  if (!context.trusted)
    return "Trust this workspace before discovering projects.";
  if (
    !context.desktop ||
    context.remote ||
    context.schemes.some((s) => s !== "file")
  )
    return "Use a local desktop workspace for this preview.";
  if (context.platform !== "linux")
    return "This preview is currently qualified on Linux only.";
  if (context.schemes.length > 16)
    return "Select at most 16 workspace folders.";
  // The extension was not active when this run of the editor started
  // (installed or enabled later, or the folder trusted after the first
  // 30 seconds): whether trust is in effect cannot be known (review S1, T1).
  if (context.trustAtStart === undefined)
    return "Restart the editor: this extension was not active when it started.";
  return undefined;
}
