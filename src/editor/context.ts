export interface HostContext {
  /** `security.workspace.trust.enabled` changed since this window started. */
  readonly trustChanged: boolean;
  /**
   * The editor enforces Workspace Trust: the setting was exactly true when
   * this window started and still is.
   */
  readonly trustEnabled: boolean;
  readonly trusted: boolean;
  readonly desktop: boolean;
  readonly remote: boolean;
  readonly platform: string;
  readonly schemes: readonly string[];
}
export function refusal(context: HostContext): string | undefined {
  // The editor applies a trust-setting change only after a restart; until
  // then its trust state no longer matches the setting (review R1).
  if (context.trustChanged)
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
  return undefined;
}
