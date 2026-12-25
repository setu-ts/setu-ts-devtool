// The installed-editor UI driver (plans/d04-release.md, "Installed-editor
// driver and context matrix"). It attaches to the editor over the loopback
// Chrome debugging protocol and uses only what a person can: the command
// palette, quick picks, the input box, the modal dialog's buttons and the
// inspection panel's controls. No product command is invoked any other way.

/** The product's palette titles. */
export const TITLES = {
  refresh: "Setu-TS: Refresh Projects",
  select: "Setu-TS: Select Project",
  launch: "Setu-TS: Launch",
  stop: "Setu-TS: Stop Application",
  clear: "Setu-TS: Clear Capture",
  inspect: "Setu-TS: Open Inspection",
  // The editor's own command for the product's Explorer view.
  projectsView: "Explorer: Focus on Setu-TS Projects View",
  // The editor's own command; it asks nothing (review S1, scenario B).
  restartHost: "Developer: Restart Extension Host",
};

/** The refusal an editor with Workspace Trust off gets from the product. */
export const TRUST_OFF_MESSAGE = /Turn on Workspace Trust/;

/**
 * Workspace Trust off (Cursor's default): every folder counts as trusted, so
 * the product activates, and must refuse by itself. Refresh, then the
 * product's view must show the refusal; Launch must open nothing.
 */
export async function trustOffWorkflow(page) {
  return refusedWorkflow(
    page,
    TRUST_OFF_MESSAGE,
    "the Workspace Trust refusal in the projects view",
  );
}

/** The refusal after a trust-setting change the editor has not applied. */
export const RESTART_MESSAGE =
  /Restart the editor to apply the Workspace Trust change/;

/**
 * Review R1: Workspace Trust turned on without the restart the editor asks
 * for. `turnOn()` changes the setting; the editor's restart prompt, when it
 * shows, is declined as that user did; then the product must refuse until a
 * restart, and Launch must open nothing.
 */
export async function trustTurnedOnWorkflow(page, turnOn) {
  await turnOn();
  const dialog = page.locator(".monaco-dialog-box");
  const prompt = await until(
    async () =>
      (await dialog.isVisible().catch(() => false))
        ? (await dialog.innerText()).slice(0, 300)
        : undefined,
    { timeoutMs: timeouts.ui, what: "the editor's restart prompt" },
  ).catch(() => null);
  if (prompt !== null) {
    const decline = (await dialog.locator(".monaco-button").allInnerTexts())
      .map((text) => text.trim())
      .find((text) => text !== "" && !/restart/i.test(text));
    if (decline === undefined)
      throw new Error(`The restart prompt offers no way to decline: ${prompt}`);
    await dialog
      .locator(".monaco-button", { hasText: decline })
      .first()
      .click();
  }
  return {
    restartPrompt: prompt,
    ...(await refusedWorkflow(
      page,
      RESTART_MESSAGE,
      "the restart refusal in the projects view",
    )),
  };
}

/**
 * Review S1: after the declined restart, Developer: Restart Extension Host
 * starts the product again in the same run of the editor, which still does
 * not enforce the new setting. `newHost()` waits for the new extension host;
 * the product must still refuse until the editor restarts.
 */
export async function hostRestartedWorkflow(page, newHost) {
  if (!(await runCommand(page, "restartHost")))
    throw new Error("The palette has no Developer: Restart Extension Host");
  const extensionHost = await newHost();
  await sleep(timeouts.restart);
  return {
    extensionHost,
    ...(await refusedWorkflow(
      page,
      RESTART_MESSAGE,
      "the restart refusal after the extension host restarted",
    )),
  };
}

/** Refresh; the product's view must show `message`; Launch opens nothing. */
async function refusedWorkflow(page, message, what) {
  if (!(await runCommand(page, "refresh")))
    throw new Error("The palette has no Refresh command");
  await sleep(timeouts.refresh);
  if (!(await runCommand(page, "projectsView")))
    throw new Error("The palette cannot focus the Setu-TS Projects view");
  const view = page.locator(".pane", {
    has: page.locator(".pane-header", { hasText: "Setu-TS Projects" }),
  });
  const viewText = await until(
    async () => {
      const text = await view
        .first()
        .innerText()
        .catch(() => "");
      return message.test(text) ? text.slice(0, 300) : undefined;
    },
    { what },
  );
  const launchOffered = await runCommand(page, "launch");
  await sleep(timeouts.refusal);
  const dialog = page.locator(".monaco-dialog-box");
  const input = page.locator(".quick-input-widget input.input");
  const launch = {
    offered: launchOffered,
    dialog: (await dialog.isVisible().catch(() => false))
      ? (await dialog.innerText()).slice(0, 300)
      : null,
    input: await input.isVisible().catch(() => false),
  };
  await page.keyboard.press("Escape");
  return { viewText, launch };
}
/** The commands a refusal context must refuse (plan: "direct invocations"). */
export const REFUSAL_COMMANDS = ["refresh", "select", "launch", "inspect"];

/**
 * Waits against the real editor, in milliseconds. Tests shrink them; nothing
 * else changes them.
 */
export const timeouts = {
  workbench: 60_000,
  widget: 10_000,
  dialog: 60_000,
  live: 180_000,
  ready: 120_000,
  capture: 60_000,
  link: 60_000,
  ui: 30_000,
  palette: 400,
  // How long an open palette may take to accept text before it is reopened.
  fill: 2000,
  // How long a palette search may take to list a command (a cold or traced
  // window can be slow); an absent command is waited for in full.
  paletteWait: 5000,
  refusal: 1500,
  decline: 500,
  refresh: 1000,
  // How long an earlier, still running Refresh may take to land.
  settle: 5000,
  restart: 3000,
  poll: 200,
  // Between readings of a growing file trace, which is parsed whole.
  trace: 500,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries `attempt` until it returns a value other than undefined. */
export async function until(
  attempt,
  { timeoutMs = timeouts.ui, poll = timeouts.poll, what = "condition" } = {},
) {
  const started = Date.now();
  let last;
  for (;;) {
    try {
      const value = await attempt();
      if (value !== undefined && value !== false) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() - started > timeoutMs)
      throw new Error(
        `Timed out waiting for ${what}${last ? `: ${last.message}` : ""}`,
      );
    await sleep(poll);
  }
}

/** Attaches to the editor and returns its workbench page. */
export async function attach(cdpPort, chromium) {
  const browser = await until(
    () => chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`),
    {
      what: "the editor's debugging endpoint",
    },
  );
  const page = await until(
    () =>
      browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((p) => p.url().includes("workbench")),
    { what: "the workbench page" },
  );
  await page.waitForSelector(".monaco-workbench", {
    timeout: timeouts.workbench,
  });
  return { browser, page };
}

/** Opens the command palette and lists the rows that match `title`. */
/**
 * The editor's own workspace-trust prompt, raised by Cursor in Restricted
 * Mode when it wants a terminal for its agent: never the product's (which
 * refuses there and does not activate). Declined, so the window stays
 * restricted; each decline is recorded.
 */
const TRUST_PROMPT = /^Do you trust the authors of the files in this folder\?/m;
export const declinedPrompts = [];

export async function declineTrustPrompt(page) {
  const dialog = page.locator(".monaco-dialog-box");
  if (!(await dialog.isVisible().catch(() => false))) return false;
  const text = await dialog.innerText();
  if (!TRUST_PROMPT.test(text)) return false;
  await dialog
    .locator(".monaco-button", { hasText: /^Cancel$/ })
    .first()
    .click();
  declinedPrompts.push(text.slice(0, 300));
  return true;
}

/**
 * Opens the command palette. Focus inside a webview or a fork's own input
 * (Cursor's agent box), or a page left unfocused, can keep the shortcut from
 * the workbench: the page is brought to the front and the focused element
 * blurred first.
 */
async function openPalette(page, input) {
  await declineTrustPrompt(page);
  // Handing a link to the system browser can leave the page unfocused.
  await page.bringToFront?.();
  await page.evaluate(() => {
    if (typeof document === "undefined") return;
    const active = document.activeElement;
    if (active && active !== document.body) active.blur();
  });
  await page.keyboard.press("Control+Shift+P");
  await input.waitFor({ state: "visible", timeout: timeouts.widget });
}

/**
 * Enters the search for `title`. Cursor's trust prompt can close the palette
 * between opening it and typing: the palette is then opened again, which
 * declines the prompt first, so a closed palette is never waited on.
 */
async function searchPalette(page, input, title, { reopen = false } = {}) {
  await until(
    async () => {
      if (reopen || !(await input.isVisible())) await openPalette(page, input);
      reopen = false;
      // Re-entered from empty: the palette lists commands as of the last change.
      for (const query of [">", ">" + title])
        await input.fill(query, { timeout: timeouts.fill });
      return true;
    },
    { what: "the command palette" },
  );
}

export async function paletteRows(page, title) {
  await page.keyboard.press("Escape");
  const input = page.locator(".quick-input-widget input.input");
  await searchPalette(page, input, title, { reopen: true });
  const deadline = Date.now() + timeouts.paletteWait;
  for (;;) {
    await sleep(timeouts.palette);
    const rows = (
      await page
        .locator(".quick-input-widget .monaco-list-row .label-name")
        .allInnerTexts()
    ).map((row) => row.trim());
    if (rows.includes(title)) return rows;
    // Only an open palette can say that a command is missing.
    if (Date.now() >= deadline && (await input.isVisible())) return rows;
    if (Date.now() >= deadline + timeouts.ui)
      throw new Error("The command palette kept closing");
    // Searched again, so a command registered since (a slow, traced start) is
    // listed, and a palette that closed meanwhile is reopened.
    await searchPalette(page, input, title);
  }
}

/** Runs a product command from the palette; false when the palette lacks it. */
export async function runCommand(page, key) {
  const title = TITLES[key];
  const rows = await paletteRows(page, title);
  if (!rows.includes(title)) {
    await page.keyboard.press("Escape");
    return false;
  }
  await page
    .locator(".quick-input-widget .monaco-list-row", { hasText: title })
    .first()
    .click();
  return true;
}

/** Chooses one quick-pick item by its exact label. */
export async function pick(page, label) {
  const row = page.locator(".quick-input-widget .monaco-list-row", {
    has: page.locator(".label-name", { hasText: label }),
  });
  await row.first().waitFor({ state: "visible", timeout: timeouts.widget });
  await row.first().click();
}

/** Types into the open input box and accepts it. */
export async function answerInput(page, value) {
  const input = page.locator(".quick-input-widget input.input");
  await input.waitFor({ state: "visible", timeout: timeouts.widget });
  await input.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(value);
  const typed = await input.inputValue();
  if (typed !== value)
    throw new Error(
      `The input box holds ${JSON.stringify(typed)}, not ${JSON.stringify(value)}`,
    );
  await page.keyboard.press("Enter");
}

/** Reads the modal dialog and clicks the named button. */
export async function answerDialog(page, button) {
  const dialog = page.locator(".monaco-dialog-box");
  await dialog.waitFor({ state: "visible", timeout: timeouts.dialog });
  const text = await dialog.innerText();
  await dialog.locator(".monaco-button", { hasText: button }).first().click();
  return text;
}

/** Parses the launch dialog's scope lines. */
export function launchScope(text) {
  const line = (label) =>
    new RegExp(`^${label}: (.*)$`, "m").exec(text)?.[1] ?? null;
  return {
    title: /Launch (.+)\?/.exec(text)?.[1] ?? null,
    directory: line("Folder"),
    starts: line("Starts"),
    instrumented: line("Inspects"),
    runtime:
      line("Deno") !== null
        ? { kind: "deno", path: line("Deno") }
        : line("Node") !== null
          ? { kind: "node", path: line("Node") }
          : null,
    port:
      line("Diagnostics port") === null
        ? null
        : Number(line("Diagnostics port")),
  };
}

/** The scope the dialog must show for a fixture launch. */
export function checkScope(scope, expected) {
  const problems = [];
  if (scope.directory !== expected.directory)
    problems.push(`directory ${scope.directory}`);
  if (scope.starts !== expected.starts) problems.push(`starts ${scope.starts}`);
  if (scope.instrumented !== expected.instrumented)
    problems.push(`instrumented ${scope.instrumented}`);
  if (scope.runtime?.kind !== expected.runtime)
    problems.push(`runtime ${scope.runtime?.kind}`);
  if (
    expected.runtime === "node" &&
    !/\(npm \d+\.\d+\.\d+\)$/.test(scope.runtime?.path ?? "")
  )
    problems.push("no npm version");
  if (scope.port !== expected.port) problems.push(`port ${scope.port}`);
  if (problems.length)
    throw new Error(`The launch dialog shows ${problems.join(", ")}`);
}

/** The inspection panel's content frame, once it renders. */
export async function inspectionFrame(page) {
  return until(
    async () => {
      for (const frame of page.frames())
        if (
          (await frame
            .locator("h1", { hasText: "Setu-TS Inspection" })
            .count()
            .catch(() => 0)) > 0
        )
          return frame;
      return undefined;
    },
    { what: "the inspection panel" },
  );
}

/** The rows of the panel's current tab; a request row reads "200 GET …". */
const ROWS = "#view tbody tr";

/** What the panel shows: state, the current tab's rows or nodes, losses. */
export async function panelState(frame) {
  // Read first: what is read after it is at least as new.
  const filter = await frame.locator("#app").getAttribute("data-filter");
  const state = (await frame.locator(".state-name").innerText()).trim();
  const names = await frame.locator(".quality dt").allTextContents();
  const values = await frame.locator(".quality dd").allTextContents();
  return {
    state: state === "Not connected" ? null : state,
    filter,
    rows: (await frame.locator(ROWS).allInnerTexts()).map((t) => t.trim()),
    // Two records can read alike; their identities never do.
    ids: await frame
      .locator(ROWS)
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-id"))),
    nodes: (await frame.locator("#view .node").allInnerTexts()).map((t) =>
      t.trim(),
    ),
    // Read from the collapsed details, which render no inner text.
    quality: names.map((name, i) => `${name}: ${values[i]}`).join("; "),
  };
}

/** Opens one of the panel's tabs. */
export async function showTab(frame, name) {
  const tab = frame.locator(`[data-tab=${name}]`);
  await until(
    async () => {
      if ((await tab.getAttribute("aria-selected")) === "true") return true;
      await tab.dispatchEvent("click");
      return (await tab.getAttribute("aria-selected")) === "true";
    },
    { what: `the panel's ${name} tab` },
  );
}

/** Buttons that never grant trust or proceed. */
const DECLINE = /^(?:Cancel|No|Don't Trust|Close|Keep Restricted|OK)$/;

/**
 * A refusal context: each product command is invoked from the palette as a
 * person would. Any dialog is read and declined (never "Trust"), and any
 * notification recorded. Returns per command what the palette offered and
 * what the editor showed; the trace and port checks decide the verdict.
 */
export async function driveRefusal(page) {
  // Declines are recorded per run: none from an earlier lane carries over.
  declinedPrompts.length = 0;
  const commands = {};
  for (const key of REFUSAL_COMMANDS) {
    const rows = await paletteRows(page, TITLES[key]);
    const offered = rows.includes(TITLES[key]);
    const result = { offered, dialogs: [], notifications: [] };
    if (offered) {
      await page
        .locator(".quick-input-widget .monaco-list-row", {
          hasText: TITLES[key],
        })
        .first()
        .click();
      await sleep(timeouts.refusal);
      for (let i = 0; i < 3; i++) {
        const dialog = page.locator(".monaco-dialog-box");
        if (!(await dialog.isVisible().catch(() => false))) break;
        const text = await dialog.innerText();
        const buttons = (
          await dialog.locator(".monaco-button").allInnerTexts()
        ).map((t) => t.trim());
        const decline = buttons.find((b) => DECLINE.test(b));
        if (!decline)
          throw new Error(
            `No declining button in a dialog offering ${buttons.join(", ")}`,
          );
        result.dialogs.push({
          text: text.slice(0, 500),
          buttons,
          chose: decline,
        });
        await dialog
          .locator(".monaco-button", { hasText: decline })
          .first()
          .click();
        await sleep(timeouts.decline);
      }
      const quick = page.locator(".quick-input-widget");
      if (await quick.isVisible().catch(() => false)) {
        result.quickInput = (await quick.innerText()).slice(0, 300);
        await page.keyboard.press("Escape");
      }
      result.notifications = (
        await page.locator(".notification-list-item-message").allInnerTexts()
      ).map((t) => t.slice(0, 300));
    } else await page.keyboard.press("Escape");
    commands[key] = result;
  }
  const restrictedBadge =
    (await page
      .locator(".statusbar-item", { hasText: "Restricted Mode" })
      .count()) > 0;
  return {
    commands,
    restrictedBadge,
    editorPromptsDeclined: declinedPrompts.splice(0),
  };
}

/**
 * The refusal gate's trusted control: one Refresh, then the bracket stays
 * open until the trace shows an access the gate would refuse.
 * `violations(driven)` counts those inside the bracket so far.
 */
export async function driveControl(page, extensionHost, violations) {
  const start = Date.now() / 1000;
  if (!(await runCommand(page, "refresh")))
    throw new Error("The control's palette has no Refresh");
  return until(
    async () => {
      const driven = { bracket: [start, Date.now() / 1000], extensionHost };
      return (await violations(driven)) > 0 ? driven : undefined;
    },
    {
      poll: timeouts.trace,
      what: "the trusted control to read a project file",
    },
  );
}

/** Closes the window as a person would; the extension deactivates. */
export async function closeWindow(page, browser) {
  const rows = await paletteRows(page, "Close Window");
  const row = page.locator(".quick-input-widget .monaco-list-row", {
    has: page.locator(".label-name", { hasText: /^Close Window$/ }),
  });
  if (!rows.includes("Close Window"))
    throw new Error("The palette has no Close Window");
  await row
    .first()
    .click()
    .catch(() => {});
  await browser.close().catch(() => {});
}

/** The product's status-bar text, e.g. "Setu: Live". */
export async function statusText(page) {
  const item = page.locator(".statusbar-item", { hasText: "Setu:" });
  return (await item.count()) ? (await item.first().innerText()).trim() : null;
}

/** The Select quick pick's placeholder: the palette never shows it. */
export const PICK_PLACEHOLDER = "Select a project (does not launch it)";

/**
 * The rows of the Select quick pick, once it is the open one. A fork's fuzzy
 * palette (Cursor) lists other commands for the Select title, so rows alone
 * do not say which list is open.
 */
export async function projectList(
  page,
  what = "the project list",
  { allowEmpty = false, timeoutMs } = {},
) {
  // An empty pick (discovery found nothing yet) is an answer only when the
  // caller can act on it; it is read once the pick has had a moment to fill.
  let emptySince = null;
  return until(
    async () => {
      const input = page.locator(".quick-input-widget input.input");
      if ((await input.getAttribute("placeholder")) !== PICK_PLACEHOLDER)
        return undefined;
      const rows = (
        await page
          .locator(".quick-input-widget .monaco-list-row .label-name")
          .allInnerTexts()
      ).map((row) => row.trim());
      if (rows.length) return rows;
      if (!allowEmpty) return undefined;
      emptySince ??= Date.now();
      return Date.now() - emptySince >= timeouts.refresh ? [] : undefined;
    },
    { what, ...(timeoutMs ? { timeoutMs } : {}) },
  );
}

/** Selects a project through the real Select command's quick pick. */
export async function selectProject(page, label) {
  // Discovery is bounded and slower under a trace: until Select lists the
  // project, refresh again, as a user would.
  let lastListed = null;
  await until(
    async () => {
      if (!(await runCommand(page, "refresh")))
        throw new Error("The palette has no Refresh command");
      await sleep(timeouts.refresh);
      if (!(await runCommand(page, "select")))
        throw new Error("The palette has no Select command");
      const listed = await projectList(page, "the project list", {
        allowEmpty: true,
        timeoutMs: timeouts.widget,
      });
      lastListed = listed;
      await page.keyboard.press("Escape");
      return listed.includes(label) || undefined;
    },
    { timeoutMs: timeouts.capture, what: `${label} in the project list` },
  ).catch((error) => {
    throw new Error(
      `${error.message}; it listed ${JSON.stringify(lastListed)}`,
    );
  });
  // A Refresh from an earlier attempt may still be running, and its result
  // replaces the list and the selection: let it settle, then select once,
  // with no further Refresh.
  await sleep(timeouts.settle);
  if (!(await runCommand(page, "select")))
    throw new Error("The palette has no Select command");
  const listed = await projectList(page);
  if (!listed.includes(label))
    throw new Error(
      `${label} left the project list: ${JSON.stringify(listed)}`,
    );
  await pick(page, label);
}

/**
 * Launches the selected project: answers the port prompt for a standalone
 * project, reads the modal scope, checks it and clicks the real Launch button.
 */
export async function launchSelected(page, fixture) {
  if (!(await runCommand(page, "launch")))
    throw new Error("The palette has no Launch command");
  if (fixture.member === null)
    await answerInput(page, String(fixture.diagnosticsPort));
  const scope = launchScope(await answerDialog(page, "Launch"));
  checkScope(scope, fixture.expected);
  await until(async () => (await statusText(page)) === "Setu: Live", {
    timeoutMs: timeouts.live,
    what: "a Live session",
  });
  return scope;
}

/** Opens the inspection panel through its command and returns its frame. */
export async function openInspection(page) {
  if (!(await runCommand(page, "inspect")))
    throw new Error("The palette has no Open Inspection command");
  return inspectionFrame(page);
}

/**
 * The first session's workflow (plan steps 3–5): request capture, graph,
 * filter and selection, Clear without rewinding the cursor, hide and reopen.
 * `http(path)` requests the application; it returns the HTTP status.
 */
export async function inspectWorkflow(page, http, labels = []) {
  const evidence = {};
  await until(async () => (await http("/ready")) === 200, {
    timeoutMs: timeouts.ready,
    what: "the application's /ready",
  });
  if ((await http("/items")) !== 200)
    throw new Error("/items did not answer 200");
  let frame = await openInspection(page);
  let lastState;
  /** Waits for a panel state that satisfies `accept`, or reports the last. */
  const shown = (accept, what, timeoutMs) =>
    until(
      async () => {
        lastState = await panelState(frame);
        return accept(lastState) ? lastState : undefined;
      },
      { ...(timeoutMs && { timeoutMs }), what },
    ).catch((error) => {
      throw new Error(
        `${error.message}; the panel showed ${JSON.stringify(lastState)}`,
      );
    });
  let state = await shown(
    (s) => s.rows.some((row) => /^200\t/.test(row)),
    "the /items request",
    timeouts.capture,
  );
  evidence.captured = { requests: state.rows.length, quality: state.quality };
  await showTab(frame, "composition");
  state = await panelState(frame);
  if (state.nodes.length === 0) throw new Error("The composition is empty");
  evidence.captured.nodes = state.nodes.length;
  await showTab(frame, "routes");
  state = await panelState(frame);
  if (state.rows.length === 0) throw new Error("The route list is empty");
  evidence.captured.routes = state.rows.length;
  if (labels.length)
    evidence.hostileLabels = await hostileLabels(frame, state, labels);
  await showTab(frame, "requests");
  // Filter literally: a pattern matches nothing, a shown route its own rows.
  const filter = frame.locator("input[type=search]");
  await filter.fill(".*");
  await shown((s) => s.rows.length === 0, "a filter that matches nothing");
  await filter.fill("");
  state = await shown((s) => s.rows.length > 0, "the cleared filter");
  const term = state.rows.find((row) => /^200\t/.test(row))?.split("\t")[2];
  if (!term)
    throw new Error(`Unrecognized request row ${JSON.stringify(state.rows)}`);
  await filter.fill(term);
  state = await shown(
    (s) => s.rows.length > 0 && s.rows.every((row) => row.includes(term)),
    `the literal filter (${term})`,
  );
  evidence.filtered = { term, rows: state.rows.length };
  // A live render can move the row under the click, and a host that
  // re-renders often never lets the pointer's stability check pass (Cursor):
  // dispatch the click on the attached row, again until the selection holds.
  evidence.selected = await until(
    async () => {
      if ((await frame.locator(`${ROWS}[aria-selected=true]`).count()) !== 1)
        await frame.locator(ROWS).first().dispatchEvent("click");
      // The request's own steps, so the pane shows what was selected.
      const steps = await frame.locator(".pane .step-name").allInnerTexts();
      return steps.includes("Handler") ? steps : undefined;
    },
    { what: "the selected request's steps" },
  );
  await filter.fill("");
  await frame
    .locator("button", { hasText: "Clear capture" })
    .dispatchEvent("click");
  await shown((s) => s.rows.length === 0, "an empty list after Clear");
  if ((await http("/items")) !== 200)
    throw new Error("/items did not answer 200 after Clear");
  state = await shown((s) => s.rows.length > 0, "the post-Clear request");
  // The cursor was not rewound: only the request made after Clear is shown.
  if (state.rows.length !== 1)
    throw new Error(`Clear restored ${state.rows.length - 1} requests`);
  evidence.afterClear = state.rows.length;
  const before = state.ids;
  await closeActiveEditor(page);
  frame = await openInspection(page);
  state = await shown((s) => s.state !== null, "the reopened panel");
  if (state.ids.some((id) => !before.includes(id)))
    throw new Error("Reopening the panel restored records it had not shown");
  evidence.reopened = state.rows.length;
  return evidence;
}

/** Closes the active editor (the panel) through the palette. */
export async function closeActiveEditor(page) {
  const title = "View: Close Editor";
  const rows = await paletteRows(page, title);
  if (!rows.includes(title)) throw new Error("The palette has no Close Editor");
  await page
    .locator(".quick-input-widget .monaco-list-row", {
      has: page.locator(".label-name", { hasText: /^View: Close Editor$/ }),
    })
    .first()
    .click();
}

/**
 * The restarted session (plan steps 5–6): nothing restored or reattached,
 * then an explicit relaunch, one captured request, and Stop from the panel.
 */
export async function restartWorkflow(page, fixture, http, occupy = null) {
  const evidence = {};
  // Activated first, so a restore on activation would show (review F4).
  evidence.atStart = await nothingRestored(page);
  if (occupy)
    evidence.occupiedPort = await occupiedLaunch(page, fixture, occupy);
  await selectProject(page, fixture.label);
  evidence.scope = await launchSelected(page, fixture);
  await until(async () => (await http("/ready")) === 200, {
    timeoutMs: timeouts.ready,
    what: "/ready after relaunch",
  });
  await http("/items");
  const frame = await openInspection(page);
  const state = await until(
    async () => {
      const s = await panelState(frame);
      // /ready polling and /items are both captured; the old capture cannot be.
      return s.rows.length >= 1 ? s : undefined;
    },
    { what: "a fresh capture after relaunch" },
  );
  evidence.relaunched = state.rows.length;
  await frame
    .locator("button", { hasText: "Stop application" })
    .dispatchEvent("click");
  await until(async () => (await statusText(page)) === "Setu: Idle", {
    timeoutMs: timeouts.capture,
    what: "Idle after Stop",
  });
  evidence.statusAfterStop = await statusText(page);
  return evidence;
}

/**
 * Hostile webview attempts (plan S08/S12): from inside the inspection panel's
 * frame, fetch, load an image from and open a socket to a loopback canary.
 * The panel's CSP must block each; the canary records anything that arrives.
 */
export async function hostileWebview(frame, canaryUrl) {
  return frame.evaluate(async (url) => {
    const outcome = {};
    try {
      await fetch(url + "/fetch", { mode: "no-cors" });
      outcome.fetch = "completed";
    } catch (error) {
      outcome.fetch = `blocked: ${error.name}`;
    }
    outcome.image = await new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve("loaded");
      image.onerror = () => resolve("blocked");
      image.src = url + "/image.png";
      setTimeout(() => resolve("blocked (timeout)"), 3000);
    });
    try {
      const socket = new WebSocket(url.replace(/^http/, "ws") + "/socket");
      outcome.socket = await new Promise((resolve) => {
        socket.onopen = () => resolve("opened");
        socket.onerror = () => resolve("blocked");
        setTimeout(() => resolve("blocked (timeout)"), 3000);
      });
    } catch (error) {
      outcome.socket = `blocked: ${error.name}`;
    }
    return outcome;
  }, canaryUrl);
}

/**
 * The documentation link: click the panel's Security button and accept the
 * editor's own "open external website" confirmation, so the OS handler
 * receives the link. Returns the confirmation text.
 */
export async function openDocumentation(
  page,
  frame,
  label = "Security",
  { expectDialog = true } = {},
) {
  await frame.locator("button", { hasText: label }).dispatchEvent("click");
  const dialog = page.locator(".monaco-dialog-box");
  // The editor confirms an external link unless its product trusts the
  // host (Cursor trusts github.com); then no dialog may be required.
  const shown = await dialog
    .waitFor({
      state: "visible",
      timeout: expectDialog ? timeouts.link : timeouts.refusal,
    })
    .then(
      () => true,
      (error) => {
        if (expectDialog) throw error;
        return false;
      },
    );
  if (!shown) return null;
  const text = await dialog.innerText();
  await dialog
    .locator(".monaco-button", { hasText: /^Open$/ })
    .first()
    .click();
  return text.slice(0, 500);
}

/** Visible notifications' messages. */
export async function notifications(page) {
  return (
    await page.locator(".notification-list-item-message").allInnerTexts()
  ).map((text) => text.slice(0, 300));
}

/** After a restart: no Live session and no inspection panel came back. */
export async function nothingRestored(page) {
  await sleep(timeouts.restart);
  // Refresh activates the product; only then would a restore or reattach
  // show (review F4). The status item appears only on a session's first
  // state change, so its absence alone proves nothing: the Select quick pick,
  // which only the activated product can list, is the proof of activation.
  if (!(await runCommand(page, "refresh")))
    throw new Error("The palette has no Refresh command");
  await sleep(timeouts.refresh);
  if (!(await runCommand(page, "select")))
    throw new Error("The palette has no Select command");
  const projects = await projectList(
    page,
    "the activated product's project list",
  );
  await page.keyboard.press("Escape");
  // Time for an activation-time restore or reattach to surface.
  await sleep(timeouts.restart);
  const status = await statusText(page);
  if (status !== null && status !== "Setu: Idle")
    throw new Error(
      `After restart the status is ${JSON.stringify(status)}, not Idle: restored or reattached`,
    );
  const panels = await Promise.all(
    page.frames().map((frame) =>
      frame
        .locator("h1", { hasText: "Setu-TS Inspection" })
        .count()
        .catch(() => 0),
    ),
  );
  if (panels.some((count) => count > 0))
    throw new Error("The inspection panel was restored");
  return { activated: { projects: projects.length }, status };
}

/** The panel's requests per page; the stress load fills more than one. */
export const STRESS_PAGE_ROWS = 100;

/** Filter terms, no two consecutive ones alike ("" clears the filter). */
export const STRESS_TERMS = ["200", "failed", "", "route"];

/** Tabs the measured actions rotate through, every STRESS_TAB_ACTIONS. */
export const STRESS_TABS = ["requests", "composition", "routes"];
export const STRESS_TAB_ACTIONS = 50;

/**
 * One UI action measured inside the panel: from the input event to the
 * host's rendered answer, observed with a MutationObserver, so the driver's
 * own round trips are not counted. The panel marks each finished render with
 * its frame number, the filter it applied and the record it details. Every third action selects a
 * record (clearing the filter instead when none is shown). Returns
 * { kind, ms }; 3000 ms means no satisfying render came in time.
 */
export async function measuredAction(frame, index) {
  return frame.evaluate(
    ({ select, term, tab }) =>
      new Promise((resolve) => {
        const app = document.querySelector("#app");
        const button = document.querySelector(`[data-tab=${tab}]`);
        if (button.getAttribute("aria-selected") !== "true") button.click();
        // One not yet selected, so that its details answer this click.
        const row = [
          ...document.querySelectorAll("#view tbody tr, #view .node"),
        ].find((item) => item.dataset.id !== app.dataset.shown);
        const before = app.dataset.frame;
        const kind = select && row ? "select" : "filter";
        const wanted = select ? "" : term;
        const started = performance.now();
        if (kind === "select") row.click();
        else {
          const input = document.querySelector("input[type=search]");
          input.value = wanted;
          input.dispatchEvent(new Event("input"));
        }
        // A frame already on its way answers neither: a selection is done when
        // the panel shows the clicked record's details.
        const done = () =>
          app.dataset.frame !== before &&
          (kind === "select"
            ? app.dataset.shown === row.dataset.id
            : app.dataset.filter === wanted);
        let observer;
        const finish = (ms) => {
          observer?.disconnect();
          clearTimeout(timer);
          resolve({ kind, ms });
        };
        const timer = setTimeout(() => finish(3000), 3000);
        observer = new MutationObserver(() => {
          if (done()) finish(performance.now() - started);
        });
        observer.observe(app, { attributes: true });
      }),
    {
      select: index % 3 === 2,
      term: STRESS_TERMS[index % STRESS_TERMS.length],
      tab: STRESS_TABS[
        Math.floor(index / STRESS_TAB_ACTIONS) % STRESS_TABS.length
      ],
    },
  );
}

/**
 * The 100-message burst: synchronous input events whose last clears the
 * filter, sent as soon as a frame is drawn. The host sends the next frame half
 * a second later, so by then it has read them all: if that frame still has an
 * early text, the message budget refused the last one. The panel must then ask
 * again and show the unfiltered list with no further input. A panel the burst
 * closed is reopened for the steps after it, and has not recovered.
 */
export async function burst(page, frame, count = 100) {
  let filters = [];
  let panelDisposed = false;
  try {
    filters = await frame.evaluate(
      (n) =>
        new Promise((resolve) => {
          const app = document.querySelector("#app");
          const input = document.querySelector("input[type=search]");
          const type = (value) => {
            input.value = value;
            input.dispatchEvent(new Event("input"));
          };
          const seen = [];
          let drawn = app.dataset.frame;
          let sent = false;
          const finish = () => {
            observer.disconnect();
            clearTimeout(timer);
            resolve(seen);
          };
          const timer = setTimeout(finish, 10_000);
          const observer = new MutationObserver(() => {
            if (app.dataset.frame === drawn) return;
            drawn = app.dataset.frame;
            if (!sent) {
              sent = true;
              for (let i = 0; i < n; i++)
                type(i === n - 1 ? "" : "zz-no-match");
              return;
            }
            seen.push(app.dataset.filter);
            if (app.dataset.filter === "") finish();
          });
          observer.observe(app, { attributes: true });
          // Asks for the frame the burst follows.
          type("zz-first");
        }),
      count,
    );
  } catch {
    panelDisposed = true;
  }
  const refused = panelDisposed || filters[0] === "zz-no-match";
  const current = panelDisposed ? await openInspection(page) : frame;
  const recovered =
    !panelDisposed &&
    filters.at(-1) === "" &&
    (await until(async () => (await panelState(current)).rows.length > 0, {
      what: "the panel's recovery after the burst",
    }).then(
      () => true,
      () => false,
    ));
  // The steps after it start with a full message budget.
  await sleep(timeouts.restart);
  return {
    refused,
    filtersAfterBurst: filters.slice(0, 10),
    panelDisposed,
    recovered,
    frame: current,
  };
}

/**
 * The stress workflow on a Live session (plan): load and paced UI actions
 * together, the burst, 25 Clear cycles, five hide/reopen cycles, then Stop.
 * `hooks.baseline()` runs on the idle panel before the load, `hooks.settle()`
 * after the workload; `loadRun()` starts the request load.
 */
export async function stressWorkflow(
  page,
  {
    http,
    loadRun,
    hooks,
    actions = 1000,
    paceMs = 125,
    clears = 25,
    reopens = 5,
  },
) {
  await until(async () => (await http("/ready")) === 200, {
    timeoutMs: timeouts.ready,
    what: "the application's /ready",
  });
  let frame = await openInspection(page);
  // Renderer frame gaps, measured in the workbench page itself.
  await page.evaluate(() => {
    const state = { max: 0, count: 0, over50: 0, last: performance.now() };
    globalThis.__setuFrames = state;
    const loop = (time) => {
      const gap = time - state.last;
      state.last = time;
      state.count++;
      if (gap > state.max) state.max = gap;
      if (gap > 50) state.over50++;
      if (globalThis.__setuFrames === state) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  try {
    return await stressRun(page, frame, {
      http,
      loadRun,
      hooks,
      actions,
      paceMs,
      clears,
      reopens,
    });
  } finally {
    // A failed run must not leave the probe looping in the workbench.
    await page.evaluate(() => {
      globalThis.__setuFrames = null;
    });
  }
}

/** The stress run proper, with the frame probe already running. */
async function stressRun(
  page,
  frame,
  { http, loadRun, hooks, actions, paceMs, clears, reopens },
) {
  await hooks.baseline();
  const loading = loadRun();
  const latencies = [];
  for (let index = 0; index < actions; index++) {
    const started = Date.now();
    const { ms } = await measuredAction(frame, index);
    latencies.push(ms);
    const rest = paceMs - (Date.now() - started);
    if (rest > 0) await sleep(rest);
  }
  const loaded = await loading;
  await showTab(frame, "requests");
  await frame.locator("input[type=search]").fill("");
  // Read only once the host has answered the cleared filter (review F5). A
  // full page of requests does not show that: "route" matches them all.
  const quality = (
    await until(
      async () => {
        const s = await panelState(frame);
        return s.filter === "" && s.rows.length >= STRESS_PAGE_ROWS
          ? s
          : undefined;
      },
      { what: "the unfiltered panel after the load" },
    )
  ).quality;
  const burstResult = await burst(page, frame);
  frame = burstResult.frame;
  for (let cycle = 0; cycle < clears; cycle++) {
    await frame
      .locator("button", { hasText: "Clear capture" })
      .dispatchEvent("click");
    await until(async () => (await panelState(frame)).rows.length === 0, {
      what: `Clear cycle ${cycle + 1}`,
    });
  }
  let staleAfterClear = false;
  for (let cycle = 0; cycle < reopens; cycle++) {
    await closeActiveEditor(page);
    frame = await openInspection(page);
    if ((await until(async () => panelState(frame))).rows.length > 0)
      staleAfterClear = true;
  }
  const frames = await page.evaluate(() => {
    const state = globalThis.__setuFrames;
    globalThis.__setuFrames = null;
    return state
      ? {
          maxGapMs: Math.round(state.max),
          frames: state.count,
          gapsOver50Ms: state.over50,
        }
      : null;
  });
  const settled = await hooks.settle();
  await frame
    .locator("button", { hasText: "Stop application" })
    .dispatchEvent("click");
  await until(async () => (await statusText(page)) === "Setu: Idle", {
    timeoutMs: timeouts.capture,
    what: "Idle after Stop",
  });
  const { refused, filtersAfterBurst, panelDisposed, recovered } = burstResult;
  return {
    latencies,
    loaded,
    quality,
    burst: { refused, filtersAfterBurst, panelDisposed, recovered },
    staleAfterClear,
    settled,
    frames,
  };
}

/**
 * A launch against an occupied diagnostics port (S09): the session must fail
 * with the neutral message and no pairing. `occupy()` binds the port and
 * returns its release.
 */
export async function occupiedLaunch(page, fixture, occupy) {
  const release = await occupy();
  try {
    await selectProject(page, fixture.label);
    if (!(await runCommand(page, "launch")))
      throw new Error("The palette has no Launch command");
    if (fixture.member === null)
      await answerInput(page, String(fixture.diagnosticsPort));
    await answerDialog(page, "Launch");
    const status = await until(
      async () => {
        const text = await statusText(page);
        return text === "Setu: Failed" ? text : undefined;
      },
      {
        timeoutMs: timeouts.capture,
        what: "a failed launch on the occupied port",
      },
    );
    const messages = await until(
      async () => {
        const shown = (await notifications(page)).filter((text) =>
          text.startsWith("Setu-TS"),
        );
        return shown.length ? shown : undefined;
      },
      { what: "the failure message" },
    ).catch(async (error) => {
      // What the window showed instead, for the record's reader.
      await page
        .screenshot({ path: ".tmp/release/d04/occupied-launch.png" })
        .catch(() => {});
      throw new Error(
        `${error.message}; notifications ${JSON.stringify(await notifications(page))}`,
      );
    });
    return { status, messages };
  } finally {
    await release();
  }
}

/**
 * The approved hostile labels (S12): each is shown as a route, as literal
 * text, nothing they spell ran, and the panel holds no image or injected script.
 */
export async function hostileLabels(frame, state, labels) {
  const missing = labels.filter(
    (label) => !state.rows.some((row) => row.includes(label)),
  );
  if (missing.length)
    throw new Error(
      `The panel does not show ${missing.length} approved hostile labels as text`,
    );
  const probe = await frame.evaluate(() => ({
    hostile: globalThis.__setuHostile ?? null,
    images: document.images.length,
    injected: [...document.scripts].filter((script) =>
      script.textContent.includes("__setuHostile"),
    ).length,
  }));
  if (probe.hostile !== null || probe.images > 0 || probe.injected > 0)
    throw new Error(`A hostile label took effect: ${JSON.stringify(probe)}`);
  return { shown: labels.length, ...probe };
}
