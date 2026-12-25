import type {
  DiagnosticsSnapshot,
  DiagnosticsEvent,
  DiagnosticsBatch,
} from "@setu-ts/common";
const add = (a: number, b: number) => Math.min(Number.MAX_SAFE_INTEGER, a + b);
export const endOf = (event: DiagnosticsEvent) =>
  (event.atMs ?? 0) + (event.durationMs ?? 0);
export class Capture {
  snapshot: DiagnosticsSnapshot | undefined;
  readonly events: DiagnosticsEvent[] = [];
  cursor = 0;
  revision = 0;
  lost = 0;
  evicted = 0;
  /**
   * When the last cleared record ended, on the application's clock. A request
   * that began by then may have lost steps to Clear.
   */
  clearedAtMs: number | null = null;
  /** When the last evicted record ended, on the same clock. */
  evictedAtMs: number | null = null;
  /**
   * The last sequence number that was cleared or evicted. The application
   * numbers its records without gaps, so any other number that is not held was
   * lost.
   */
  droppedThrough = 0;
  private bytes = 0;
  readonly sizes: number[] = [];
  setSnapshot(value: DiagnosticsSnapshot): void {
    this.snapshot = value;
  }
  append(batch: DiagnosticsBatch, revision: number): void {
    this.cursor = batch.next;
    this.lost = add(this.lost, batch.lost);
    if (revision !== this.revision) {
      this.noteCleared(batch.events);
      this.droppedThrough = batch.next;
      return;
    }
    for (const event of batch.events) {
      const size = Buffer.byteLength(JSON.stringify(event));
      this.events.push(event);
      this.sizes.push(size);
      this.bytes += size;
    }
    while (this.events.length > 4096 || this.bytes > 4 * 1024 * 1024) {
      const evicted = this.events.shift()!;
      // Only records from before the runtime carry no times.
      if (evicted.atMs !== null) this.evictedAtMs = endOf(evicted);
      this.droppedThrough = evicted.sequence;
      this.bytes -= this.sizes.shift()!;
      this.evicted = add(this.evicted, 1);
    }
  }
  clear(): void {
    this.revision++;
    this.noteCleared(this.events);
    this.events.length = 0;
    this.sizes.length = 0;
    this.bytes = 0;
    this.lost = 0;
    this.evicted = 0;
    this.evictedAtMs = null;
    this.droppedThrough = this.cursor;
  }
  reset(): void {
    this.clear();
    this.snapshot = undefined;
    this.cursor = 0;
    this.droppedThrough = 0;
    this.clearedAtMs = null;
  }
  private noteCleared(events: readonly DiagnosticsEvent[]): void {
    for (const event of events)
      if (event.atMs !== null)
        this.clearedAtMs = Math.max(this.clearedAtMs ?? 0, endOf(event));
  }
}
