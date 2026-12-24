import { test } from "node:test";
import assert from "node:assert/strict";
import { claimPortBlock, freePort } from "../fixtures/projects";

test("claims that start at the same block get different blocks, below the outgoing range", async () => {
  const blocks = await Promise.all([1, 2, 3].map(() => claimPortBlock(7)));
  assert.equal(new Set(blocks).size, 3);
  for (const base of blocks) assert.ok(base >= 10000 && base + 99 < 32768);
});

test("ports of one process are distinct", async () => {
  const ports = [await freePort(), await freePort(), await freePort()];
  assert.equal(new Set(ports).size, 3);
});
