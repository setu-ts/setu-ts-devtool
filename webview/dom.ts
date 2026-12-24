/** Element helpers. Text reaches the page only through `textContent`. */
export function el(name: string, className = "", text?: string): HTMLElement {
  const value = document.createElement(name);
  if (className) value.className = className;
  if (text !== undefined) value.textContent = text;
  return value;
}

export function button(
  text: string,
  className: string,
  action: () => void,
): HTMLButtonElement {
  const value = el("button", className, text) as HTMLButtonElement;
  value.type = "button";
  value.addEventListener("click", action);
  return value;
}

export function svg(name: string, attributes: Record<string, string>) {
  const value = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, text] of Object.entries(attributes))
    value.setAttribute(key, text);
  return value;
}

export interface Column {
  readonly title: string;
  readonly className?: string;
  readonly hint?: string;
}

/** A selectable table that keeps its rows, focus and scroll between frames. */
export class Table<T extends { readonly id: string }> {
  readonly element = el("table");
  private readonly body = el("tbody");
  private readonly rows = new Map<string, { row: HTMLElement; key: string }>();
  constructor(
    label: string,
    columns: readonly Column[],
    private readonly cells: (value: T) => readonly HTMLElement[],
    private readonly select: (id: string) => void,
  ) {
    this.element.setAttribute("role", "grid");
    this.element.setAttribute("aria-label", label);
    const heading = el("tr");
    for (const column of columns) {
      const cell = el("th", column.className, column.title);
      cell.setAttribute("scope", "col");
      if (column.hint) cell.title = column.hint;
      heading.append(cell);
    }
    const head = el("thead");
    head.append(heading);
    this.element.append(head, this.body);
  }
  update(values: readonly T[], selected: string | null): void {
    const kept = new Set(values.map((value) => value.id));
    for (const [id, { row }] of this.rows)
      if (!kept.has(id)) {
        row.remove();
        this.rows.delete(id);
      }
    values.forEach((value, index) => {
      const key = JSON.stringify(value);
      let entry = this.rows.get(value.id);
      if (!entry) {
        entry = { row: this.row(value.id), key: "" };
        this.rows.set(value.id, entry);
      }
      if (entry.key !== key) {
        entry.row.replaceChildren(...this.cells(value));
        entry.key = key;
      }
      entry.row.setAttribute("aria-selected", String(value.id === selected));
      // Rows already in place are not moved: that would drop their focus.
      const current = this.body.children[index];
      if (current !== entry.row)
        this.body.insertBefore(entry.row, current ?? null);
    });
  }
  private row(id: string): HTMLElement {
    const row = el("tr");
    row.tabIndex = 0;
    row.dataset.id = id;
    row.addEventListener("click", () => this.select(id));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") this.select(id);
      else if (event.key === "ArrowDown")
        (row.nextElementSibling as HTMLElement | null)?.focus();
      else if (event.key === "ArrowUp")
        (row.previousElementSibling as HTMLElement | null)?.focus();
      else return;
      event.preventDefault();
    });
    return row;
  }
}
