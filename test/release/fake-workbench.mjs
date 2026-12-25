// A scripted stand-in for the VS Code workbench, answering exactly the
// selectors scripts/release/drive-editor.mjs uses. Commands, quick picks,
// input boxes, dialogs, the status bar and an inspection-panel frame are
// plain state; each test scripts the product's behaviour on top.

class Locator {
  constructor(resolve, actions = {}) {
    this.resolve = resolve; // () => array of element-like objects
    this.actions = actions;
  }
  first() {
    return new Locator(() => this.resolve().slice(0, 1), this.actions);
  }
  async count() {
    return this.resolve().length;
  }
  async allInnerTexts() {
    return this.resolve().map((element) => element.text);
  }
  async allTextContents() {
    return this.allInnerTexts();
  }
  async innerText() {
    const [element] = this.resolve();
    if (!element) throw new Error("locator.innerText: no element");
    return element.text;
  }
  async isVisible() {
    return this.resolve().length > 0;
  }
  async waitFor() {
    for (let i = 0; i < 50; i++) {
      if (this.resolve().length > 0) return;
      await new Promise((resolveWait) => setTimeout(resolveWait, 10));
    }
    throw new Error("waitFor: timeout");
  }
  async click() {
    const [element] = this.resolve();
    if (!element) throw new Error("click: no element");
    await element.click?.();
  }
  async dispatchEvent(type) {
    if (type === "click") await this.click();
  }
  async fill(value) {
    await this.actions.fill?.(value);
  }
  async getAttribute(name) {
    return this.actions.attribute?.(name) ?? null;
  }
  async inputValue() {
    return this.actions.value?.() ?? "";
  }
  async hover() {}
  async evaluateAll(fn) {
    return fn(
      this.resolve().map((element) => ({
        innerText: element.text,
        getAttribute: (name) => element.attributes?.[name] ?? null,
        querySelector: () => null,
      })),
    );
  }
  locator(selector, options) {
    return this.actions.child?.(selector, options) ?? new Locator(() => []);
  }
}

const matches = (text, hasText) =>
  hasText === undefined
    ? true
    : hasText instanceof RegExp
      ? hasText.test(text)
      : text.includes(hasText);

export class FakeWorkbench {
  constructor({
    commands = {},
    status = "Setu: Idle",
    restricted = false,
  } = {}) {
    this.commands = {
      "Close Window": () => (this.closed = true),
      "View: Close Editor": () => this.closeEditor(),
      ...commands,
    };
    this.status = status;
    this.restricted = restricted;
    this.palette = null; // { query }
    this.quick = null; // { items, onPick }
    this.input = null; // { title, value, onAccept }
    this.dialog = null; // { text, buttons, onButton }
    this.notifications = [];
    this.panel = null; // FakePanel
    this.closed = false;
    this.selectAll = false;
    this.keyboard = {
      press: async (key) => this.press(key),
      type: async (text) => {
        if (!this.input) return;
        this.input.value = this.selectAll ? text : this.input.value + text;
        this.selectAll = false;
      },
    };
  }
  url() {
    return "vscode-file://vscode-app/out/vs/code/electron-browser/workbench/workbench.html";
  }
  async waitForSelector() {}
  async screenshot() {}
  async evaluate(fn, arg) {
    return fn(arg);
  }
  frames() {
    return this.panel ? [this.panel] : [];
  }
  press(key) {
    if (key === "Escape") {
      this.palette = null;
      this.quick = null;
      this.input = null;
    } else if (key === "Control+Shift+P") {
      // A modal dialog keeps the shortcut from the workbench.
      if (!this.dialog) this.palette = { query: "" };
    } else if (key === "Control+A") this.selectAll = true;
    else if (key === "Enter" && this.input) {
      const { value, onAccept } = this.input;
      this.input = null;
      return onAccept?.(value);
    }
  }
  /** Product hooks */
  showQuickPick(
    items,
    onPick,
    placeholder = "Select a project (does not launch it)",
  ) {
    this.palette = null;
    this.quick = { items, onPick, placeholder };
  }
  showInput(title, value, onAccept) {
    this.palette = null;
    this.input = { title, value, onAccept };
  }
  showDialog(text, buttons, onButton) {
    this.dialog = { text, buttons, onButton };
  }
  closeEditor() {
    this.panel = null;
  }
  rows() {
    if (this.palette) {
      const query = this.palette.query.replace(/^>/, "").toLowerCase();
      // Like the real palette, results are computed when the query changes.
      return (this.palette.listed ?? Object.keys(this.commands))
        .filter((title) => title.toLowerCase().includes(query))
        .map((title) => ({
          text: title,
          click: async () => {
            this.palette = null;
            await this.commands[title]();
          },
        }));
    }
    if (this.quick)
      return this.quick.items.map((label) => ({
        text: label,
        click: async () => {
          const { onPick } = this.quick;
          this.quick = null;
          await onPick(label);
        },
      }));
    return [];
  }
  locator(selector, options = {}) {
    const visible = (on, element) => () => (on() ? [element()] : []);
    switch (selector) {
      case ".quick-input-widget input.input":
        return new Locator(
          visible(
            () => this.palette || this.input,
            () => ({ text: "", click: async () => {} }),
          ),
          {
            fill: async (value) => {
              this.beforeFill?.(value);
              // A real page waits for the input to show, then gives up.
              if (!this.palette && !this.input)
                throw new Error("locator.fill: Timeout exceeded");
              if (this.palette) {
                this.palette.query = value;
                this.palette.listed = Object.keys(this.commands);
              } else if (this.input) this.input.value = value;
            },
            value: () => this.input?.value ?? this.palette?.query ?? "",
            attribute: (name) =>
              name === "placeholder" ? (this.quick?.placeholder ?? null) : null,
          },
        );
      case ".quick-input-widget .monaco-list-row .label-name":
        return new Locator(() => this.rows());
      case ".quick-input-widget .monaco-list-row": {
        const hasText = options.has?.hasText ?? options.hasText;
        return new Locator(() =>
          this.rows().filter((row) => matches(row.text, hasText)),
        );
      }
      case ".label-name":
        return { hasText: options.hasText };
      case ".pane-header":
        return { hasText: options.hasText };
      case ".pane":
        // Explorer view panes; `viewText` is the product view's body.
        return new Locator(() =>
          this.viewText === undefined ||
          !matches("Setu-TS Projects", options.has?.hasText)
            ? []
            : [{ text: `Setu-TS Projects\n${this.viewText}` }],
        );
      case ".quick-input-widget":
        return new Locator(
          visible(
            () => this.palette || this.quick || this.input,
            () => ({ text: this.input?.title ?? "quick input" }),
          ),
        );
      case ".monaco-dialog-box":
        return new Locator(
          visible(
            () => this.dialog,
            () => ({ text: this.dialog.text }),
          ),
          {
            child: (child, childOptions = {}) =>
              new Locator(() =>
                (this.dialog?.buttons ?? [])
                  .filter((label) => matches(label, childOptions.hasText))
                  .map((label) => ({
                    text: label,
                    click: async () => {
                      const { onButton } = this.dialog;
                      this.dialog = null;
                      await onButton?.(label);
                    },
                  })),
              ),
          },
        );
      case ".notification-list-item-message":
        return new Locator(() => this.notifications.map((text) => ({ text })));
      case ".statusbar-item": {
        const items = [
          { text: this.status },
          ...(this.restricted ? [{ text: "Restricted Mode" }] : []),
        ];
        return new Locator(() =>
          items.filter(
            (item) => item.text !== null && matches(item.text, options.hasText),
          ),
        );
      }
      case ".monaco-workbench":
        return new Locator(() => [{ text: "workbench" }]);
      default:
        throw new Error(`The fake workbench does not know ${selector}`);
    }
  }
}

/** The inspection panel's frame: tabs, their rows or nodes, a filter. */
export class FakePanel {
  constructor({
    state = "Running",
    nodes = ["config"],
    routes = ["GET\tRoute r1\t1\t0\t2 ms"],
    onButton = {},
    evaluate,
  } = {}) {
    this.state = state;
    this.nodes = nodes;
    this.routes = routes;
    this.tab = "requests";
    this.rows = [];
    this.filter = "";
    this.selected = false;
    this.steps = ["Request", "Handler"];
    this.onButton = onButton;
    this.evaluateResult = evaluate;
  }
  request(operation) {
    // Requests can read alike: only the identity tells them apart.
    this.rows.push({ id: operation, text: "200\tGET\tRoute r1\t1 s\t2 ms" });
  }
  shown() {
    const routes = this.routes.map((text) => ({ id: text, text }));
    const rows = { requests: this.rows, routes }[this.tab] ?? [];
    return rows.filter((row) => row.text.includes(this.filter));
  }
  locator(selector, options = {}) {
    const texts = (values) =>
      new Locator(() => values().map((text) => ({ text })));
    const tab = /^\[data-tab=(\w+)\]$/.exec(selector)?.[1];
    if (tab)
      return new Locator(
        () => [
          {
            text: tab,
            click: () => {
              if (this.loseClicks > 0) this.loseClicks--;
              else this.tab = tab;
            },
          },
        ],
        { attribute: () => String(this.tab === tab) },
      );
    switch (selector) {
      case "h1":
        return new Locator(() =>
          matches("Setu-TS Inspection", options.hasText)
            ? [{ text: "Setu-TS Inspection" }]
            : [],
        );
      case "#app":
        return new Locator(() => [{ text: "" }], {
          attribute: (name) =>
            name === "data-filter" ? (this.answered ?? this.filter) : null,
        });
      case ".state-name":
        return texts(() => [this.state]);
      case ".quality dt":
        return texts(() => ["Lost before they were read"]);
      case ".quality dd":
        return texts(() => [this.lost?.() ?? "0"]);
      case "#view tbody tr":
        return new Locator(() =>
          this.shown().map(({ id, text }) => ({
            text,
            attributes: { "data-id": id },
            // A live render can move the row under a click (loseClicks).
            click: async () => {
              if (this.loseClicks > 0) this.loseClicks--;
              else this.selected = true;
            },
          })),
        );
      case "#view tbody tr[aria-selected=true]":
        return texts(() => (this.selected ? ["selected"] : []));
      case "#view .node":
        return texts(() => (this.tab === "composition" ? this.nodes : []));
      case ".pane .step-name":
        return texts(() => (this.selected ? this.steps : []));
      case "input[type=search]":
        return new Locator(() => [{ text: "" }], {
          fill: async (value) => (this.filter = value),
        });
      case "button":
        return new Locator(() =>
          Object.keys(this.onButton)
            .filter((label) => matches(label, options.hasText))
            .map((label) => ({
              text: label,
              click: async () => this.onButton[label](),
            })),
        );
      default:
        throw new Error(`The fake panel does not know ${selector}`);
    }
  }
  async evaluate(fn, arg) {
    return this.evaluateResult ? this.evaluateResult(arg) : fn(arg);
  }
}

/** A Playwright-like chromium whose CDP endpoint yields the workbench. */
export function fakeChromium(page, { failures = 0 } = {}) {
  let attempts = 0;
  return {
    attempts: () => attempts,
    connectOverCDP: async (url) => {
      attempts++;
      if (attempts <= failures) throw new Error(`connect ECONNREFUSED ${url}`);
      return {
        contexts: () => [
          { pages: () => [{ url: () => "devtools://x" }, page] },
        ],
        close: async () => {},
      };
    },
  };
}
