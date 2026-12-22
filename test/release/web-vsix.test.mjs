import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  REFUSAL,
  WEB_COMMIT,
  extractExtension,
  serverArgs,
  startServer,
  webLane,
} from "../../scripts/release/web-vsix.mjs";

async function scratch(run) {
  const root = await mkdtemp(join(tmpdir(), "web-vsix-"));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("the archive's extension folder is written out, nothing else", () =>
  scratch(async (root) => {
    const entries = new Map([
      ["[Content_Types].xml", Buffer.from("x")],
      ["extension/package.json", Buffer.from("{}")],
      ["extension/dist/extension.cjs", Buffer.from("y")],
    ]);
    assert.equal(await extractExtension(entries, join(root, "e")), 2);
    assert.equal(
      await readFile(join(root, "e/dist/extension.cjs"), "utf8"),
      "y",
    );
    await assert.rejects(stat(join(root, "e/[Content_Types].xml")));
    await assert.rejects(
      extractExtension(new Map([["a", Buffer.alloc(0)]]), join(root, "f")),
      /no extension files/,
    );
  }));

test("the server serves on localhost, server only, at the qualified commit", () => {
  const args = serverArgs({
    port: 1,
    dataDir: "/d",
    extensions: "/e",
    folder: "/f",
  });
  assert.deepEqual(args.slice(1, 5), [
    "--browser",
    "none",
    "--host",
    "localhost",
  ]);
  assert.ok(args.includes(WEB_COMMIT) && args.includes("--esm"));
  assert.equal(args.at(-1), "/f");
  assert.ok(
    REFUSAL.test(
      "Cannot add 'Setu-TS Devtool' because this extension is not a web extension.",
    ),
  );
});

function fakeServer() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => (child.killed = true);
  return child;
}

test("the server is started, waited for, and stopped", async () => {
  const child = fakeServer();
  let polls = 0;
  const server = await startServer(
    { port: 7, dataDir: "/d", extensions: "/e", folder: "/f" },
    {
      spawn: () => child,
      fetchStatus: async () => (++polls < 3 ? 0 : 200),
      waitMs: 1,
    },
  );
  assert.equal(server.url, "http://localhost:7/");
  child.stdout.emit("data", "Listening");
  assert.equal(server.log(), "Listening");
  server.stop();
  assert.equal(child.killed, true);
  const dying = fakeServer();
  const exiting = startServer(
    { port: 7 },
    { spawn: () => dying, fetchStatus: async () => 0, waitMs: 5 },
  );
  dying.stderr.emit("data", "EADDRINUSE");
  dying.emit("exit", 1);
  await assert.rejects(exiting, /exited: EADDRINUSE/);
  const silent = fakeServer();
  await assert.rejects(
    startServer(
      { port: 7 },
      {
        spawn: () => silent,
        fetchStatus: async () => {
          throw new Error("refused");
        },
        attempts: 2,
        waitMs: 1,
      },
    ),
    /did not answer/,
  );
  assert.equal(silent.killed, true);
});

/** A Playwright-like page that replays console lines and requests. */
function fakePage({
  consoleLines = [],
  requests = [],
  title = "Visual Studio Code",
} = {}) {
  const handlers = {};
  return {
    on: (event, handler) => (handlers[event] = handler),
    goto: async () => {
      for (const text of consoleLines) handlers.console?.({ text: () => text });
      for (const url of requests) handlers.request?.({ url: () => url });
    },
    waitForSelector: async () => {},
    title: async () => title,
  };
}
const refused = {
  commands: { refresh: { offered: false }, launch: { offered: false } },
};

function laneDeps(root, page, refusal = refused) {
  return {
    scratch: () => join(root, "web"),
    entries: new Map([["extension/package.json", Buffer.from("{}")]]),
    source: join(root, "fixture"),
    dataDir: join(root, "data"),
    freePort: async () => 9,
    startServer: async (options) => {
      assert.equal(options.port, 9);
      return { url: "http://localhost:9/", stop: () => {} };
    },
    launchBrowser: async () => ({
      newPage: async () => page,
      close: async () => {},
    }),
    settle: async () => {},
    driveRefusal: async () => refusal,
  };
}

test("the web lane requires the workbench's refusal and no command or route", () =>
  scratch(async (root) => {
    await mkdir(join(root, "fixture/node_modules/x"), { recursive: true });
    await writeFile(join(root, "fixture/deno.json"), "{}");
    const line =
      "INFO Error while fetching the additional builtin extension x. Cannot add 'Setu-TS Devtool' because this extension is not a web extension.";
    const result = await webLane(
      laneDeps(
        root,
        fakePage({
          consoleLines: ["other", line],
          requests: ["https://main.vscode-cdn.net/a", "http://localhost:9/b"],
        }),
      ),
    );
    assert.equal(result.refusal, line);
    assert.deepEqual(result.origins, [
      "http://localhost:9",
      "https://main.vscode-cdn.net",
    ]);
    assert.ok((await stat(join(root, "web/folder/deno.json"))).isFile());
    await assert.rejects(stat(join(root, "web/folder/node_modules")));
    await assert.rejects(
      webLane(laneDeps(root, fakePage())),
      /did not refuse the extension/,
    );
    await assert.rejects(
      webLane(
        laneDeps(root, fakePage({ consoleLines: [line] }), {
          commands: { launch: { offered: true } },
        }),
      ),
      /offered launch/,
    );
    await assert.rejects(
      webLane(
        laneDeps(
          root,
          fakePage({
            consoleLines: [line],
            requests: ["http://127.0.0.1:49191/session"],
          }),
        ),
      ),
      /reached a diagnostics port/,
    );
  }));

import { createServer } from "node:http";

test("a failed browser launch still stops the server", () =>
  scratch(async (root) => {
    await mkdir(join(root, "fixture"), { recursive: true });
    let stopped = 0;
    const deps = laneDeps(root, fakePage());
    deps.startServer = async () => ({
      url: "http://localhost:9/",
      stop: () => stopped++,
    });
    deps.launchBrowser = async () => {
      throw new Error("no browser");
    };
    await assert.rejects(webLane(deps), /no browser/);
    assert.equal(stopped, 1);
  }));

test("the default readiness check fetches the served page", async () => {
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((resolveListen) =>
    server.listen(0, "localhost", resolveListen),
  );
  try {
    const { port } = server.address();
    const started = await startServer(
      { port, dataDir: "/d", extensions: "/e", folder: "/f" },
      { spawn: () => fakeServer(), waitMs: 1 },
    );
    assert.equal(started.url, `http://localhost:${port}/`);
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});
