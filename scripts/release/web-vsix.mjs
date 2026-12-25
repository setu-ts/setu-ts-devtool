// The web refusal lane (plans/d04-release.md, "Installed-editor driver and
// context matrix"): @vscode/test-web serves an extraction of the exact VSIX
// beside the VS Code web build of the qualified commit; the UI-only product
// must be refused by the web workbench, offer no command and open no route
// to a diagnostics port. Dependencies are injected for the unit tests.
import { spawn as spawnChild } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const WEB_COMMIT = "7debcd0e2acdea1c52de81bf9ee1620444407dda";
export const REFUSAL =
  /Cannot add 'Setu-TS Devtool' because this extension is not a web extension/;

/** Writes the archive's extension/ entries as an unpacked extension folder. */
export async function extractExtension(entries, dir) {
  await rm(dir, { recursive: true, force: true });
  let count = 0;
  for (const [name, data] of entries) {
    if (!name.startsWith("extension/")) continue;
    const path = join(dir, name.slice("extension/".length));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    count++;
  }
  if (count === 0) throw new Error("The archive holds no extension files");
  return count;
}

/** The test-web server's arguments: server only, on localhost (web endpoints use *.localhost). */
export function serverArgs({
  port,
  commit = WEB_COMMIT,
  dataDir,
  extensions,
  folder,
}) {
  return [
    "node_modules/@vscode/test-web/out/server/index.js",
    "--browser",
    "none",
    "--host",
    "localhost",
    "--port",
    String(port),
    "--quality",
    "stable",
    "--commit",
    commit,
    "--esm",
    "--testRunnerDataDir",
    dataDir,
    "--extensionPath",
    extensions,
    folder,
  ];
}

/** Starts the server and waits until it answers; returns { url, stop, log }. */
export async function startServer(
  options,
  {
    spawn = spawnChild,
    fetchStatus = (url) =>
      fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => r.status),
    attempts = 600,
    waitMs = 500,
  } = {},
) {
  const child = spawn(process.execPath, serverArgs(options), {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const keep = (chunk) => (log = (log + chunk).slice(-16 * 1024));
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let exited = false;
  child.on("exit", () => (exited = true));
  const url = `http://localhost:${options.port}/`;
  for (let i = 0; i < attempts; i++) {
    if (exited)
      throw new Error(`The test-web server exited: ${log.slice(-500)}`);
    if ((await fetchStatus(url).catch(() => 0)) === 200)
      return { url, stop: () => child.kill(), log: () => log };
    await new Promise((resolveWait) => setTimeout(resolveWait, waitMs));
  }
  child.kill();
  throw new Error("The test-web server did not answer");
}

/**
 * The lane: serve, open headless Chromium, invoke the product's commands,
 * and require the workbench's own refusal, no command and no diagnostics route.
 */
export async function webLane(deps) {
  const scratch = deps.scratch("web");
  const extensions = join(scratch, "extensions");
  const folder = join(scratch, "folder");
  await extractExtension(
    deps.entries,
    join(extensions, "setu-ts.setu-ts-devtool-0.0.2"),
  );
  await rm(folder, { recursive: true, force: true });
  await cp(deps.source, folder, {
    recursive: true,
    filter: (path) => !path.split("/").includes("node_modules"),
  });
  const startedAt = new Date().toISOString();
  const server = await deps.startServer({
    port: await deps.freePort(),
    dataDir: deps.dataDir,
    extensions,
    folder,
  });
  // A failed browser launch still stops the server.
  let browser;
  try {
    browser = await deps.launchBrowser();
    const page = await browser.newPage();
    const product = [];
    const origins = new Set();
    const diagnostics = [];
    page.on("console", (message) => {
      if (/setu/i.test(message.text()))
        product.push(message.text().slice(0, 300));
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      origins.add(`${url.protocol}//${url.host}`);
      if (url.port === "49191") diagnostics.push(url.href);
    });
    await page.goto(server.url, { waitUntil: "commit" });
    await page.waitForSelector(".monaco-workbench", { timeout: 120_000 });
    await deps.settle();
    const refusal = await deps.driveRefusal(page);
    const title = await page.title();
    const problems = [];
    if (!product.some((text) => REFUSAL.test(text)))
      problems.push("the web workbench did not refuse the extension");
    const offered = Object.entries(refusal.commands)
      .filter(([, result]) => result.offered)
      .map(([key]) => key);
    if (offered.length)
      problems.push(`the web workbench offered ${offered.join(", ")}`);
    if (diagnostics.length)
      problems.push(
        `requests reached a diagnostics port: ${diagnostics.join(", ")}`,
      );
    if (problems.length) throw new Error(problems.join("; "));
    return {
      startedAt,
      endedAt: new Date().toISOString(),
      survivors: [],
      dirs: { scratch },
      title,
      refusal: product.find((text) => REFUSAL.test(text)),
      commands: refusal.commands,
      origins: [...origins].sort(),
    };
  } finally {
    await browser?.close().catch(() => {});
    server.stop();
  }
}
