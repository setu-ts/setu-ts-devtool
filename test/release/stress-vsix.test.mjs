import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LIMITS,
  evaluateStress,
  heapProbe,
  load,
  meanBetween,
  parseQuality,
  QUALITY_LABELS,
  percentile,
  rssBytes,
  sampler,
} from "../../scripts/release/stress-vsix.mjs";

test("percentiles", () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([5], 95), 5);
  assert.equal(
    percentile(
      Array.from({ length: 100 }, (_, i) => i + 1),
      95,
    ),
    95,
  );
  assert.equal(percentile([3, 1, 2], 50), 2);
});

test("the load tallies statuses over keep-alive connections", async () => {
  const server = createServer((req, res) => {
    res.statusCode = req.url === "/items" ? 200 : 404;
    res.end("[]");
  });
  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  try {
    const { port } = server.address();
    const result = await load(port, { count: 50, concurrency: 4 });
    assert.deepEqual(result.statuses, { 200: 50 });
    assert.equal(result.count, 50);
    const missing = await load(port, {
      count: 3,
      concurrency: 8,
      path: "/nope",
    });
    assert.deepEqual(missing.statuses, { 404: 3 });
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
  const refused = await load(1, { count: 2, concurrency: 1 });
  assert.deepEqual(refused.statuses, { error: 2 });
  let n = 0;
  const custom = await load(0, {
    count: 5,
    concurrency: 2,
    send: async () => (n++ % 2 ? 200 : 503),
  });
  assert.deepEqual(custom.statuses, { 503: 3, 200: 2 });
  // Paced: ten requests at 200 per second take about 45 ms or more.
  const started = Date.now();
  const paced = await load(0, {
    count: 10,
    concurrency: 4,
    ratePerSecond: 200,
    send: async () => 200,
  });
  assert.deepEqual(paced.statuses, { 200: 10 });
  assert.equal(paced.ratePerSecond, 200);
  assert.ok(Date.now() - started >= 40);
});

test("the load treats a stalled request as an error", async () => {
  const server = createServer(() => {});
  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const { port } = server.address();
  try {
    // A short request timeout: the stalled request must end as an error
    // before the connection is closed below.
    const result = await load(port, {
      count: 1,
      concurrency: 1,
      requestTimeoutMs: 100,
    });
    assert.deepEqual(result.statuses, { error: 1 });
  } finally {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});

test("RSS comes from /proc status", async () => {
  const root = await mkdtemp(join(tmpdir(), "stress-"));
  try {
    await mkdir(join(root, "5"));
    await writeFile(join(root, "5/status"), "Name:\tx\nVmRSS:\t  2048 kB\n");
    assert.equal(await rssBytes(5, root), 2048 * 1024);
    await mkdir(join(root, "6"));
    await writeFile(join(root, "6/status"), "Name:\tx\n");
    assert.equal(await rssBytes(6, root), null);
    assert.equal(await rssBytes(7, root), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** A fake inspector socket answering Runtime.getHeapUsage. */
class FakeSocket extends EventTarget {
  static answer = true;
  static refuse = false;
  constructor(url) {
    super();
    this.url = url;
    setTimeout(() =>
      this.dispatchEvent(new Event(FakeSocket.refuse ? "error" : "open")),
    );
  }
  send(text) {
    const { id } = JSON.parse(text);
    if (!FakeSocket.answer) return;
    setTimeout(() => {
      const event = new Event("message");
      event.data = JSON.stringify({ id, result: { usedSize: 4096 } });
      this.dispatchEvent(event);
    });
  }
  close() {
    this.closed = true;
  }
}

test("heap usage comes from the extension host's inspector", async () => {
  let calls = 0;
  const fetchJson = async () =>
    calls++ < 2 ? [] : [{ webSocketDebuggerUrl: "ws://127.0.0.1:1/x" }];
  const probe = await heapProbe(1, { fetchJson, Socket: FakeSocket });
  assert.equal(await probe.sample(), 4096);
  FakeSocket.answer = false;
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, ms === 2000 ? 1 : ms);
  try {
    assert.equal(await probe.sample(), null);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    FakeSocket.answer = true;
  }
  probe.close();
  await assert.rejects(
    heapProbe(1, {
      fetchJson: async () => [],
      Socket: FakeSocket,
      attempts: 2,
    }),
    /did not answer/,
  );
  await assert.rejects(
    heapProbe(1, {
      fetchJson: async () => {
        throw new Error("refused");
      },
      Socket: FakeSocket,
      attempts: 1,
    }),
    /did not answer/,
  );
  FakeSocket.refuse = true;
  try {
    await assert.rejects(
      heapProbe(1, { fetchJson, Socket: FakeSocket }),
      /refused the connection/,
    );
  } finally {
    FakeSocket.refuse = false;
  }
});

test("samplers keep values; means cover a window", async () => {
  let n = 0;
  const s = sampler(async () => (n++ % 2 ? null : n), 5);
  try {
    // Wait for two kept samples, not a fixed delay; fail after 5 s.
    const deadline = Date.now() + 5000;
    while (s.values.length < 2) {
      assert.ok(Date.now() < deadline, "the sampler kept fewer than 2 values");
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }
  } finally {
    s.stop();
  }
  assert.ok(s.values.length >= 2);
  assert.ok(s.values.every(({ value }) => typeof value === "number"));
  const values = [
    { at: 1, value: 10 },
    { at: 2, value: 20 },
    { at: 3, value: 90 },
  ];
  assert.equal(meanBetween(values, 1, 2), 15);
  assert.equal(meanBetween(values, 5, 6), null);
});

test("the quality labels are the ones the panel shows", async () => {
  const panel = await readFile("webview/main.ts", "utf8");
  for (const label of Object.values(QUALITY_LABELS))
    assert.ok(panel.includes(`"${label}"`), label);
});

test("the quality details parse into numbers", () => {
  assert.deepEqual(
    parseQuality(
      "Lost before they were read: 1; Dropped by the application: 2; Dropped here to make room: 3; Composition cut short: yes; Components and routes on other pages: 4; Relationships not drawn: 5; Requests and steps on other pages: 6.",
    ),
    {
      frameworkLost: 1,
      collectorDropped: 2,
      hostEvicted: 3,
      snapshotTruncated: true,
      clippedNodes: 4,
      clippedEdges: 5,
      clippedEvents: 6,
    },
  );
  assert.deepEqual(parseQuality(null), {
    frameworkLost: null,
    collectorDropped: null,
    hostEvicted: null,
    snapshotTruncated: false,
    clippedNodes: null,
    clippedEdges: null,
    clippedEvents: null,
  });
});

const PASSING = {
  latencies: [100, 200, 300],
  rss: { baseline: 100e6, settled: 150e6 },
  heap: { baseline: 50e6, settled: 60e6 },
  quality: {
    frameworkLost: 2,
    collectorDropped: 0,
    hostEvicted: 10,
    snapshotTruncated: true,
    clippedNodes: 5,
    clippedEdges: 7,
    clippedEvents: 9,
  },
  burst: { refused: true, recovered: true },
  staleAfterClear: false,
};

test("the stress bounds: latency, memory, indicators, burst and Clear", () => {
  // Collector drops are the documented exception: zero still passes.
  assert.deepEqual(evaluateStress(PASSING), []);
  // Review F5: every other indicator must show.
  for (const [key, value, message] of [
    ["frameworkLost", 0, "no framework loss was shown under load"],
    ["hostEvicted", null, "no host eviction was shown under load"],
    ["clippedNodes", 0, "no clipped node was shown under load"],
    ["clippedEdges", 0, "no clipped relationship was shown under load"],
    ["clippedEvents", 0, "no request beyond the page was shown under load"],
    [
      "snapshotTruncated",
      false,
      "no snapshot truncation was shown at the maxima",
    ],
  ])
    assert.deepEqual(
      evaluateStress({
        ...PASSING,
        quality: { ...PASSING.quality, [key]: value },
      }),
      [message],
      key,
    );
  const failing = evaluateStress({
    latencies: [100, 600, 2500],
    rss: { baseline: 0, settled: LIMITS.rssDeltaBytes + 1 },
    heap: { baseline: 0, settled: LIMITS.heapDeltaBytes + 1 },
    quality: PASSING.quality,
    burst: { refused: false, recovered: false },
    staleAfterClear: true,
  });
  assert.deepEqual(failing, [
    "UI action p95 2500 ms exceeds 750 ms",
    "UI action maximum 2500 ms reaches 2000 ms",
    "settled RSS is 192 MiB above baseline",
    "settled heap is 96 MiB above baseline",
    "the 100-message burst was not refused",
    "the panel did not recover after the burst",
    "a record reappeared after Clear",
  ]);
  assert.deepEqual(evaluateStress({ latencies: [] }), [
    "no UI action was measured",
    "no RSS measurement",
    "no heap measurement",
    "no framework loss was shown under load",
    "no host eviction was shown under load",
    "no clipped node was shown under load",
    "no clipped relationship was shown under load",
    "no request beyond the page was shown under load",
    "no snapshot truncation was shown at the maxima",
    "the 100-message burst was not refused",
    "the panel did not recover after the burst",
  ]);
});
