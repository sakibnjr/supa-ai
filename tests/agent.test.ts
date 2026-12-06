import test from "node:test";
import assert from "node:assert/strict";
import { executeTool, AGENT_TOOLS } from "../src/tools.ts";
import { deleteMemory, listMemories } from "../src/memory.ts";
import { extractThinkingAndReply } from "../src/agent.ts";
import { createServer } from "../src/server.ts";

test("registers all 9 agent tools", () => {
  assert.equal(AGENT_TOOLS.length, 9);
  const names = AGENT_TOOLS.map((t) => t.function.name);
  for (const expected of [
    "get_current_time",
    "web_search",
    "fetch_url",
    "run_code",
    "write_file",
    "read_file",
    "list_files",
    "save_memory",
    "recall_memory",
  ]) {
    assert.ok(names.includes(expected), `Missing tool: ${expected}`);
  }
});

test("get_current_time returns valid ISO timestamp", async () => {
  const res = await executeTool("get_current_time", {});
  assert.equal(res.ok, true);
  const parsed = JSON.parse(res.output);
  assert.ok(!Number.isNaN(Date.parse(parsed.iso)));
});

test("run_code executes JavaScript safely and returns output", async () => {
  const res = await executeTool("run_code", {
    code: "const nums = [1, 2, 3, 4, 5]; return nums.reduce((a, b) => a + b, 0);",
  });
  assert.equal(res.ok, true);
  assert.equal(res.output.trim(), "15");
});

test("workspace file tools write, read, list, and block path traversal", async () => {
  const writeRes = await executeTool("write_file", {
    path: "test_agent_file.txt",
    content: "hello from supa ai agent",
  });
  assert.equal(writeRes.ok, true);

  const readRes = await executeTool("read_file", { path: "test_agent_file.txt" });
  assert.equal(readRes.ok, true);
  assert.equal(readRes.output, "hello from supa ai agent");

  const listRes = await executeTool("list_files", {});
  assert.equal(listRes.ok, true);
  assert.ok(listRes.output.includes("test_agent_file.txt"));

  const traversalRes = await executeTool("read_file", { path: "../../package.json" });
  assert.equal(traversalRes.ok, false);
  assert.ok(traversalRes.output.includes("Access denied"));
});

test("persistent memory tools save, recall, and delete", async () => {
  const saveRes = await executeTool("save_memory", {
    key: "__test_key__",
    value: "TypeScript rocks",
  });
  assert.equal(saveRes.ok, true);

  const recallRes = await executeTool("recall_memory", { query: "__test_key__" });
  assert.equal(recallRes.ok, true);
  assert.ok(recallRes.output.includes("TypeScript rocks"));

  assert.equal(deleteMemory("__test_key__"), true);
  assert.ok(!listMemories().some((m) => m.key === "__test_key__"));
});

test("fetch_url blocks private/localhost SSRF and fetches public URL", async () => {
  const blocked = await executeTool("fetch_url", { url: "http://127.0.0.1:3003/" });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.output.includes("blocked"));

  const pub = await executeTool("fetch_url", { url: "https://example.com" });
  assert.equal(pub.ok, true);
  assert.ok(pub.output.includes("Example Domain"));
});

test("web_search returns live search results", async () => {
  const res = await executeTool("web_search", { query: "Node.js official website" });
  assert.equal(res.ok, true);
  assert.ok(res.output.length > 20);
});

test("extractThinkingAndReply handles complete and unclosed think tags", () => {
  const closed = extractThinkingAndReply("<think>step 1</think>Final answer");
  assert.equal(closed.thinking, "step 1");
  assert.equal(closed.reply, "Final answer");
  assert.equal(closed.isThinking, false);

  const unclosed = extractThinkingAndReply("<think>still thinking...");
  assert.equal(unclosed.thinking, "still thinking...");
  assert.equal(unclosed.reply, "");
  assert.equal(unclosed.isThinking, true);
});

test("HTTP server exposes config, tools, memory, and workspace APIs", async () => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const cfg = await fetch(`${base}/api/config`).then((r) => r.json());
    assert.equal(cfg.toolCount, 9);

    const tools = await fetch(`${base}/api/tools`).then((r) => r.json());
    assert.equal(tools.length, 9);

    const mem = await fetch(`${base}/api/memory`).then((r) => r.json());
    assert.ok(Array.isArray(mem.memories));

    const ws = await fetch(`${base}/api/workspace`).then((r) => r.json());
    assert.ok(Array.isArray(ws.files));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
