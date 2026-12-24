/** The few DOM features the panel uses, enough to read what it shows. */
export class Element {
  className = "";
  type = "";
  value = "";
  placeholder = "";
  title = "";
  id = "";
  tabIndex = 0;
  scrollTop = 0;
  hidden = false;
  disabled = false;
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, (event: unknown) => void>();
  children: Element[] = [];
  parent: Element | null = null;
  private text = "";
  constructor(readonly name: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    this.children = [];
    this.text = value;
  }
  append(...values: Element[]): void {
    for (const value of values) this.insertBefore(value, null);
  }
  insertBefore(value: Element, before: Element | null): void {
    value.remove();
    value.parent = this;
    const index = before ? this.children.indexOf(before) : -1;
    if (index < 0) this.children.push(value);
    else this.children.splice(index, 0, value);
  }
  replaceChildren(...values: Element[]): void {
    for (const child of [...this.children]) child.remove();
    this.append(...values);
  }
  remove(): void {
    if (this.parent)
      this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  private sibling(step: number): Element | null {
    const all = this.parent?.children ?? [];
    return all[all.indexOf(this) + step] ?? null;
  }
  get nextElementSibling(): Element | null {
    return this.sibling(1);
  }
  get previousElementSibling(): Element | null {
    return this.sibling(-1);
  }
  focus(): void {
    page.focused = this;
  }
  setAttribute(name: string, value: string): void {
    if (name === "class") this.className = value;
    else this.attributes.set(name, value);
  }
  addEventListener(kind: string, listener: (event: unknown) => void): void {
    this.listeners.set(kind, listener);
  }
  fire(kind: string, event: Record<string, unknown> = {}): boolean {
    let prevented = false;
    this.listeners.get(kind)?.({
      ...event,
      preventDefault: () => (prevented = true),
    });
    return prevented;
  }
  /** Every element below this one, in document order. */
  all(): Element[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }
  /** Elements with this tag name or, with a leading dot, this class. */
  find(query: string): Element[] {
    return this.all().filter((value) =>
      query.startsWith(".")
        ? value.className.split(" ").includes(query.slice(1))
        : value.name === query,
    );
  }
  button(text: string): Element {
    const found = this.find("button").find((b) => b.textContent === text);
    if (!found) throw new Error(`No button ${text}`);
    return found;
  }
}
export const page = {
  app: new Element("main"),
  focused: null as Element | null,
  messages: [] as Record<string, unknown>[],
  receive: (_value: unknown): void => {
    throw new Error("The webview did not listen");
  },
};
/* The page the webview script expects to find when it is imported. */
Object.assign(globalThis, {
  document: {
    getElementById: (id: string) => (id === "app" ? page.app : null),
    createElement: (name: string) => new Element(name),
    createElementNS: (_: string, name: string) => new Element(name),
  },
  window: {
    addEventListener: (
      kind: string,
      listener: (event: { data: unknown }) => void,
    ) => {
      if (kind === "message") page.receive = (data) => listener({ data });
    },
  },
  acquireVsCodeApi: () => ({
    postMessage: (value: Record<string, unknown>) => page.messages.push(value),
  }),
});
