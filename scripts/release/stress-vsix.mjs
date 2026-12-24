// The installed stress workload and its thresholds (plans/d04-release.md,
// "Egress, stress, crash, and cleanup exercises"): 50,000 /items requests at
// concurrency 32, extension-host RSS and heap sampled every 250 ms, renderer
// frame gaps, UI action latency, and the fixed acceptance bounds.
import { Agent, request } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const LIMITS = {
  // The panel sends at most one frame per 500 ms (FRAME_INTERVAL_MS, D03), so
  // under streaming an action waits for the next slot; the bound is that
  // interval plus 250 ms for render and IPC (maintainer decision, 2026-11-16).
  p95LatencyMs: 750,
  maxLatencyMs: 2000,
  rssDeltaBytes: 192 * 1024 * 1024,
  heapDeltaBytes: 96 * 1024 * 1024,
};

/** The p-th percentile (0–100) of a list of numbers; null when empty. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  ];
}

/**
 * Sends `count` GETs of `path` at `concurrency` over keep-alive connections,
 * at most `ratePerSecond` started per second.
 * Returns the status tally and the elapsed time; never throws on a failed
 * request (each failure is tallied as "error").
 */
export async function load(
  port,
  {
    count = 50_000,
    concurrency = 32,
    path = "/items",
    send,
    ratePerSecond = Infinity,
    now = Date.now,
    requestTimeoutMs = 10_000,
  } = {},
) {
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
  const one =
    send ??
    (() =>
      new Promise((resolveOne) => {
        const req = request(
          { host: "127.0.0.1", port, path, agent, timeout: requestTimeoutMs },
          (res) => {
            res.resume();
            res.on("end", () => resolveOne(res.statusCode));
          },
        );
        req.on("timeout", () => req.destroy(new Error("timeout")));
        req.on("error", () => resolveOne("error"));
        req.end();
      }));
  const statuses = {};
  let next = 0;
  const started = Date.now();
  const worker = async () => {
    while (next < count) {
      // Paced so the events reach the host instead of overflowing the
      // framework's own buffer in a single second.
      const due = started + (next / ratePerSecond) * 1000;
      if (due > now())
        await new Promise((resolveWait) =>
          setTimeout(resolveWait, due - now()),
        );
      if (next >= count) break;
      next++;
      const status = String(await one());
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, count) }, worker),
  );
  agent.destroy();
  return {
    count,
    concurrency,
    ratePerSecond,
    statuses,
    elapsedMs: Date.now() - started,
  };
}

/** Resident set size of a process in bytes (Linux /proc). */
export async function rssBytes(pid, proc = "/proc") {
  const status = await readFile(
    join(proc, String(pid), "status"),
    "utf8",
  ).catch(() => null);
  const kb = status && /^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1];
  return kb ? Number(kb) * 1024 : null;
}

/**
 * Heap usage from the extension host's inspector (--inspect-extensions).
 * Returns { sample(): Promise<number|null>, close() }.
 */
export async function heapProbe(
  port,
  {
    fetchJson = (url) => fetch(url).then((r) => r.json()),
    Socket = WebSocket,
    attempts = 100,
  } = {},
) {
  let targets = [];
  for (let i = 0; i < attempts && targets.length === 0; i++) {
    targets = await fetchJson(`http://127.0.0.1:${port}/json/list`).catch(
      () => [],
    );
    if (targets.length === 0)
      await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  }
  if (targets.length === 0)
    throw new Error("The extension host's inspector did not answer");
  const socket = new Socket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener(
      "error",
      () => reject(new Error("The inspector refused the connection")),
      { once: true },
    );
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const call = (method) =>
    new Promise((resolveCall) => {
      const message = { id: ++id, method };
      pending.set(message.id, resolveCall);
      socket.send(JSON.stringify(message));
      setTimeout(() => {
        if (pending.delete(message.id)) resolveCall({});
      }, 2000);
    });
  return {
    sample: async () =>
      (await call("Runtime.getHeapUsage")).result?.usedSize ?? null,
    close: () => socket.close(),
  };
}

/** Samples `read()` every `everyMs` until stopped; keeps every value. */
export function sampler(read, everyMs = 250) {
  const values = [];
  const timer = setInterval(async () => {
    const value = await read();
    if (value !== null && value !== undefined)
      values.push({ at: Date.now(), value });
  }, everyMs);
  return { values, stop: () => clearInterval(timer) };
}

/** Mean of the samples taken in [from, to]. */
export function meanBetween(values, from, to) {
  const window = values
    .filter(({ at }) => at >= from && at <= to)
    .map(({ value }) => value);
  return window.length
    ? window.reduce((sum, value) => sum + value, 0) / window.length
    : null;
}

/** The panel's names for what it lost or left out (webview/main.ts). */
export const QUALITY_LABELS = {
  frameworkLost: "Lost before they were read",
  collectorDropped: "Dropped by the application",
  hostEvicted: "Dropped here to make room",
  snapshotTruncated: "Composition cut short",
  clippedNodes: "Components and routes on other pages",
  clippedEdges: "Relationships not drawn",
  clippedEvents: "Requests and steps on other pages",
};

/** The panel's capture-quality details, as numbers. */
export function parseQuality(text) {
  return Object.fromEntries(
    Object.entries(QUALITY_LABELS).map(([key, label]) => {
      const value = new RegExp(`${label}: (\\w+)`).exec(text ?? "")?.[1];
      if (key === "snapshotTruncated") return [key, value === "yes"];
      return [key, value === undefined ? null : Number(value)];
    }),
  );
}

/**
 * The acceptance decision. `measure` holds latencies, baseline and settled
 * memory, the quality seen under load and the burst outcome. Returns the
 * problems; empty when every bound holds.
 */
export function evaluateStress(measure, limits = LIMITS) {
  const problems = [];
  const p95 = percentile(measure.latencies, 95);
  const max = measure.latencies.length ? Math.max(...measure.latencies) : null;
  if (p95 === null) problems.push("no UI action was measured");
  else {
    if (p95 > limits.p95LatencyMs)
      problems.push(
        `UI action p95 ${Math.round(p95)} ms exceeds ${limits.p95LatencyMs} ms`,
      );
    if (max >= limits.maxLatencyMs)
      problems.push(
        `UI action maximum ${Math.round(max)} ms reaches ${limits.maxLatencyMs} ms`,
      );
  }
  for (const [label, key, limit] of [
    ["RSS", "rss", limits.rssDeltaBytes],
    ["heap", "heap", limits.heapDeltaBytes],
  ]) {
    const { baseline, settled } = measure[key] ?? {};
    if (baseline == null || settled == null)
      problems.push(`no ${label} measurement`);
    else if (settled - baseline > limit)
      problems.push(
        `settled ${label} is ${Math.round((settled - baseline) / 1048576)} MiB above baseline`,
      );
  }
  // Every indicator the workload can produce must show (review F5).
  // Collector drops are the exception: the framework drops an event only on
  // its own internal failures (a capture exception, an over-long field, an
  // exhausted sequence), which no request can cause; unit tests cover their
  // display (maintainer decision, 2026-11-16).
  const quality = measure.quality ?? {};
  for (const [key, label] of [
    ["frameworkLost", "framework loss"],
    ["hostEvicted", "host eviction"],
    ["clippedNodes", "clipped node"],
    ["clippedEdges", "clipped relationship"],
    ["clippedEvents", "request beyond the page"],
  ])
    if (!(quality[key] > 0)) problems.push(`no ${label} was shown under load`);
  if (!quality.snapshotTruncated)
    problems.push("no snapshot truncation was shown at the maxima");
  if (!measure.burst?.refused)
    problems.push("the 100-message burst was not refused");
  if (!measure.burst?.recovered)
    problems.push("the panel did not recover after the burst");
  if (measure.staleAfterClear) problems.push("a record reappeared after Clear");
  return problems;
}
