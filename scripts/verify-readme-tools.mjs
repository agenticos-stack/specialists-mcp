import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEMO_TOOL_NAMES } from "../dist/demo.js";

const root = resolve(new URL("..", import.meta.url).pathname);
const readme = readFileSync(resolve(root, "README.md"), "utf8");
const distCli = resolve(root, "dist", "cli.js");

const blockMatch = readme.match(
  /<!-- BEGIN TOOL TABLE -->([\s\S]*?)<!-- END TOOL TABLE -->/,
);
if (!blockMatch) {
  throw new Error("README.md is missing BEGIN/END TOOL TABLE markers");
}

const readmeTools = Array.from(
  blockMatch[1].matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|/gm),
  (m) => m[1],
).sort();

const expectedTools = [...DEMO_TOOL_NAMES].sort();

if (
  readmeTools.length !== expectedTools.length ||
  readmeTools.some((name, i) => name !== expectedTools[i])
) {
  console.error("README tools:", readmeTools);
  console.error("Expected DEMO_TOOL_NAMES:", expectedTools);
  throw new Error("Tool list mismatch between README.md and DEMO_TOOL_NAMES");
}

// Verify the compiled stdio --demo server actually registers the exact same tools.
const registeredTools = await new Promise((resolveTools, rejectTools) => {
  const child = spawn("node", [distCli, "--demo"], { stdio: ["pipe", "pipe", "pipe"] });
  let stdoutBuf = "";
  let stderrBuf = "";
  const timer = setTimeout(() => {
    child.kill();
    rejectTools(new Error(`Timed out waiting for tools/list from dist/cli.js --demo. stderr=${stderrBuf}`));
  }, 8_000);

  child.stderr.on("data", (chunk) => {
    stderrBuf += chunk.toString("utf8");
  });
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk.toString("utf8");
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id === 2) {
        clearTimeout(timer);
        child.stdin.end();
        const names = (msg.result?.tools ?? []).map((t) => t.name).sort();
        resolveTools(names);
      }
    }
  });
  child.on("error", (err) => {
    clearTimeout(timer);
    rejectTools(err);
  });

  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "verify-readme-tools", version: "1.0.0" },
      },
    })}\n`,
  );
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
});

if (
  readmeTools.length !== registeredTools.length ||
  readmeTools.some((name, i) => name !== registeredTools[i])
) {
  console.error("README tools:", readmeTools);
  console.error("Registered --demo tools:", registeredTools);
  throw new Error("Tool list mismatch between README.md and built dist/cli.js --demo");
}

console.log(`Verified ${registeredTools.length} demo tools match README.md 1:1.`);
