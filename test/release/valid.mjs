// The smallest archive contents the auditor accepts. Each audit test changes
// one thing from here.
export const provenance = {
  kind: "published",
  bundled: [
    { name: "@setu-ts/common", version: "0.12.0" },
    { name: "@setu-ts/diagnostics-plugin", version: "0.12.0" },
  ],
};

export const manifest = {
  name: "setu-ts-devtool",
  publisher: "setu-ts",
  version: "0.0.2",
  license: "MIT",
  repository: {
    type: "git",
    url: "https://github.com/setu-ts/setu-ts-devtool.git",
  },
  preview: true,
  engines: { vscode: "^1.138.0", node: ">=24" },
  main: "./dist/extension.cjs",
  activationEvents: ["*"],
  extensionKind: ["ui"],
  capabilities: {
    untrustedWorkspaces: { supported: false },
    virtualWorkspaces: false,
  },
  contributes: {
    commands: [{ command: "setuDevtool.refresh", title: "Setu-TS: Refresh" }],
  },
};

const vsixmanifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="setu-ts-devtool" Version="0.0.2" Publisher="setu-ts" />
    <GalleryFlags>Public Preview</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.138.0" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="https://github.com/setu-ts/setu-ts-devtool.git" />
    </Properties>
  </Metadata>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/readme.md" Addressable="true" />
  </Assets>
</PackageManifest>`;

const types = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".vsixmanifest" ContentType="text/xml"/><Default Extension=".json" ContentType="application/json"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".txt" ContentType="text/plain"/><Default Extension=".cjs" ContentType="application/javascript"/><Default Extension=".mjs" ContentType="application/javascript"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".css" ContentType="text/css"/></Types>`;

export function validFiles() {
  return new Map([
    ["[Content_Types].xml", types],
    ["extension.vsixmanifest", vsixmanifest],
    [
      "extension/dist/THIRD_PARTY_NOTICES.txt",
      "@setu-ts/common@0.12.0 https://registry.npmjs.org/@setu-ts/common/-/common-0.12.0.tgz\nMIT\n@setu-ts/diagnostics-plugin@0.12.0\nMIT\n",
    ],
    [
      "extension/dist/extension.cjs",
      '"use strict";const v=require("vscode"),f=require("node:fs");' +
        'const recipe="Deno.env.get(\\"SETU_DEVTOOL_SESSION_ID\\")";' +
        'const u="http://127.0.0.1:"+1;' +
        'const d="https://github.com/setu-ts/setu-ts-devtool/blob/main/docs/security.md";' +
        "module.exports={v,f,recipe,u,d};",
    ],
    [
      "extension/dist/supervisor.mjs",
      'import { spawn } from "node:child_process";' +
        "const id=process.env.SETU_DEVTOOL_SESSION_ID;delete process.env.SETU_DEVTOOL_SESSION_KEY;" +
        'const n="/dev/null/user-npmrc";export { spawn, id, n };',
    ],
    [
      "extension/dist/webview/main.js",
      '(()=>{const s="http://www.w3.org/2000/svg";document.createElementNS(s,"svg")})();',
    ],
    [
      "extension/dist/webview/style.css",
      "body{color:var(--vscode-foreground)}",
    ],
    ["extension/package.json", JSON.stringify(manifest, null, 2) + "\n"],
    [
      "extension/readme.md",
      "# Setu-TS Devtool\n\nSee https://github.com/setu-ts/setu-ts-devtool.\n",
    ],
  ]);
}

/** validFiles() as Buffers, ready for writeCanonical. */
export function validEntries(change = (files) => files) {
  const files = change(validFiles());
  return new Map([...files].map(([name, text]) => [name, Buffer.from(text)]));
}
