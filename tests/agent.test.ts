import test from "node:test";
import assert from "node:assert/strict";
import { executeTool, AGENT_TOOLS } from "../src/tools.ts";
import { deleteMemory, listMemories } from "../src/memory.ts";
import { extractThinkingAndReply } from "../src/agent.ts";
import { createServer } from "../src/server.ts";

test("registers all 23 agent tools", () => {
  assert.equal(AGENT_TOOLS.length, 23);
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
    "audit_security_headers",
    "dns_tls_check",
    "analyze_code",
    "manage_tasks",
    "summarize_csv",
    "generate_image",
    "get_colab_status",
    "search_files",
    "delete_file",
    "move_file",
    "http_request",
    "query_json",
    "create_plan",
    "delete_memory",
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

test("audit_security_headers grades a public URL and blocks localhost", async () => {
  const blocked = await executeTool("audit_security_headers", { url: "http://127.0.0.1:3003/" });
  assert.equal(blocked.ok, false);

  const pub = await executeTool("audit_security_headers", { url: "https://example.com" });
  assert.equal(pub.ok, true);
  assert.ok(pub.output.includes("Security Header Grade:"));
});

test("dns_tls_check inspects DNS and TLS for a public domain", async () => {
  const res = await executeTool("dns_tls_check", { domain: "example.com" });
  assert.equal(res.ok, true);
  assert.ok(res.output.includes("Domain: example.com"));
  assert.ok(res.output.includes("TLS Protocol:"));
});

test("analyze_code detects common defensive anti-patterns", async () => {
  const res = await executeTool("analyze_code", {
    target: 'const apiKey = "sk-1234567890abcdef"; eval(userInput); el.innerHTML = x;',
  });
  assert.equal(res.ok, true);
  assert.ok(res.output.includes("[HIGH]"));
  assert.ok(res.output.includes("eval()"));
  assert.ok(res.output.includes("innerHTML"));
});

test("manage_tasks adds, lists, completes, and deletes tasks", async () => {
  const addRes = await executeTool("manage_tasks", { action: "add", title: "__test_task__" });
  assert.equal(addRes.ok, true);
  const idMatch = addRes.output.match(/\[([^\]]+)\]/);
  if (!idMatch) assert.fail("Expected task id in output");
  const id = idMatch[1];

  const compRes = await executeTool("manage_tasks", { action: "complete", id });
  assert.equal(compRes.ok, true);

  const delRes = await executeTool("manage_tasks", { action: "delete", id });
  assert.equal(delRes.ok, true);
});

test("summarize_csv computes numeric stats on workspace CSV", async () => {
  await executeTool("write_file", {
    path: "test_metrics.csv",
    content: "name,score\na,10\nb,20\nc,30\n",
  });
  const res = await executeTool("summarize_csv", { path: "test_metrics.csv" });
  assert.equal(res.ok, true);
  assert.ok(res.output.includes("avg=20.00"));
});

test("search_files recursively greps workspace files and blocks path traversal", async () => {
  await executeTool("write_file", {
    path: "search_test/nested.txt",
    content: "alpha line\nneedle_token_991 found here\nomega line",
  });

  const found = await executeTool("search_files", {
    pattern: "needle_token_\\d+",
    path: "search_test",
  });
  assert.equal(found.ok, true);
  assert.ok(found.output.includes("search_test/nested.txt:2:"));

  const blocked = await executeTool("search_files", { pattern: "foo", path: "../../src" });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.output.includes("Access denied"));

  await executeTool("delete_file", { path: "search_test/nested.txt" });
});

test("move_file and delete_file stay sandboxed inside agent_workspace", async () => {
  await executeTool("write_file", { path: "move_src.txt", content: "move me" });

  const moved = await executeTool("move_file", { from: "move_src.txt", to: "moved/dest.txt" });
  assert.equal(moved.ok, true);

  const readMoved = await executeTool("read_file", { path: "moved/dest.txt" });
  assert.equal(readMoved.ok, true);
  assert.equal(readMoved.output, "move me");

  const blockedMove = await executeTool("move_file", { from: "moved/dest.txt", to: "../../evil.txt" });
  assert.equal(blockedMove.ok, false);
  assert.ok(blockedMove.output.includes("Access denied"));

  const blockedDel = await executeTool("delete_file", { path: "../../package.json" });
  assert.equal(blockedDel.ok, false);
  assert.ok(blockedDel.output.includes("Access denied"));

  const deleted = await executeTool("delete_file", { path: "moved/dest.txt" });
  assert.equal(deleted.ok, true);

  const readAfter = await executeTool("read_file", { path: "moved/dest.txt" });
  assert.equal(readAfter.ok, false);
});

test("http_request blocks local/private SSRF and succeeds on public URL", async () => {
  const localServer = createServer();
  await new Promise<void>((resolve) => localServer.listen(0, "127.0.0.1", () => resolve()));
  const addr = localServer.address();
  assert.ok(addr && typeof addr === "object");

  try {
    const blocked = await executeTool("http_request", {
      method: "GET",
      url: `http://127.0.0.1:${addr.port}/api/config`,
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.output.includes("blocked"));

    const blockedPrivate = await executeTool("http_request", {
      method: "GET",
      url: "http://192.168.1.1/",
    });
    assert.equal(blockedPrivate.ok, false);
    assert.ok(blockedPrivate.output.includes("blocked"));
  } finally {
    await new Promise<void>((resolve) => localServer.close(() => resolve()));
  }

  const pub = await executeTool("http_request", {
    method: "GET",
    url: "https://example.com",
    timeoutMs: 10000,
  });
  assert.equal(pub.ok, true);
  assert.ok(pub.output.includes("HTTP 200"));
  assert.ok(pub.output.includes("Example Domain"));
});

test("query_json traverses, filters, and keyword-searches workspace JSON safely", async () => {
  await executeTool("write_file", {
    path: "test_data.json",
    content: JSON.stringify({
      users: [
        { name: "Alice", role: "admin", score: 42 },
        { name: "Bob", role: "viewer", score: 15 },
        { name: "Carol", role: "admin", score: 28 },
      ],
    }),
  });

  const admins = await executeTool("query_json", {
    path: "test_data.json",
    query: "$.users[role=admin].name",
  });
  assert.equal(admins.ok, true);
  assert.deepEqual(JSON.parse(admins.output), ["Alice", "Carol"]);

  const highScores = await executeTool("query_json", {
    path: "test_data.json",
    query: "users[score>=30].name",
  });
  assert.equal(highScores.ok, true);
  assert.equal(JSON.parse(highScores.output), "Alice");

  const kw = await executeTool("query_json", {
    path: "test_data.json",
    query: "viewer",
  });
  assert.equal(kw.ok, true);
  assert.ok(kw.output.includes("viewer"));

  const blocked = await executeTool("query_json", {
    path: "../../package.json",
    query: "$.name",
  });
  assert.equal(blocked.ok, false);

  await executeTool("delete_file", { path: "test_data.json" });
});

test("create_plan handles create, list, advance, complete, and delete lifecycle", async () => {
  const created = await executeTool("create_plan", {
    action: "create",
    title: "__test_plan__",
    steps: ["Step one", "Step two"],
  });
  assert.equal(created.ok, true);
  const idMatch = created.output.match(/\[([^\]]+)\]/);
  if (!idMatch) assert.fail("Expected plan id in output");
  const id = idMatch[1];

  const listed = await executeTool("create_plan", { action: "list" });
  assert.equal(listed.ok, true);
  assert.ok(listed.output.includes("__test_plan__"));

  const adv = await executeTool("create_plan", { action: "advance", id });
  assert.equal(adv.ok, true);
  assert.ok(adv.output.includes("1. [x] Step one"));
  assert.ok(adv.output.includes("2. [ ] Step two"));

  const comp = await executeTool("create_plan", { action: "complete", id });
  assert.equal(comp.ok, true);
  assert.ok(comp.output.includes("COMPLETED"));

  const del = await executeTool("create_plan", { action: "delete", id });
  assert.equal(del.ok, true);
});

test("delete_memory tool removes a saved memory entry", async () => {
  const saved = await executeTool("save_memory", {
    key: "__del_mem_test__",
    value: "temporary value",
  });
  assert.equal(saved.ok, true);

  const del = await executeTool("delete_memory", { key: "__del_mem_test__" });
  assert.equal(del.ok, true);
  assert.ok(del.output.includes("Deleted memory"));

  const delAgain = await executeTool("delete_memory", { key: "__del_mem_test__" });
  assert.equal(delAgain.ok, false);
});

test("HTTP server exposes config, tools, memory, tasks, and workspace APIs", async () => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const cfg = await fetch(`${base}/api/config`).then((r) => r.json());
    assert.equal(cfg.toolCount, 23);

    const tools = await fetch(`${base}/api/tools`).then((r) => r.json());
    assert.equal(tools.length, 23);

    const mem = await fetch(`${base}/api/memory`).then((r) => r.json());
    assert.ok(Array.isArray(mem.memories));

    const tasks = await fetch(`${base}/api/tasks`).then((r) => r.json());
    assert.ok(Array.isArray(tasks.tasks));

    const ws = await fetch(`${base}/api/workspace`).then((r) => r.json());
    assert.ok(Array.isArray(ws.files));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ---------- New coding agent feature tests ----------

import { applyPatchToContent, parsePatchBlocks, revertFile } from "../src/patch.ts";
import { classifyRisk, canAutoApprove } from "../src/permissions.ts";
import { loadConfig, saveConfig } from "../src/config.ts";
import { CODING_TOOLS, executeCodingTool, globFiles, grepProject, readProjectFile, writeProjectFile, listProjectFiles } from "../src/coding-tools.ts";
import { createSession, listSessions, loadSession, addMessage, compactSessionMessages, deleteSession } from "../src/session.ts";
import { ALL_TOOLS } from "../src/coding-agent.ts";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

test("registers all coding tools (shell, fs, git, glob, grep, patch, tests)", () => {
  const names = CODING_TOOLS.map((t) => t.function.name);
  for (const expected of [
    "shell", "read_project_file", "write_project_file", "apply_patch",
    "revert_file", "list_project_files", "glob", "grep",
    "git_status", "git_diff", "git_log", "git_commit", "git_branch", "run_tests",
  ]) {
    assert.ok(names.includes(expected), `missing coding tool: ${expected}`);
  }
  assert.ok(ALL_TOOLS.length > AGENT_TOOLS.length, "ALL_TOOLS should combine coding + web tools");
});

test("parsePatchBlocks parses SEARCH/REPLACE format", () => {
  const patch = `<<<<<<< SEARCH
const a = 1;
=======\nconst a = 2;
>>>>>>> REPLACE`;
  const blocks = parsePatchBlocks(patch);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].search, "const a = 1;");
  assert.equal(blocks[0].replace, "const a = 2;");
});

test("applyPatchToContent applies patch and rejects non-unique search", () => {
  const original = "line1\nconst x = 1;\nline3\nconst x = 1;\nline5";
  const patch = `<<<<<<< SEARCH\nconst x = 1;\n=======\nconst x = 99;\n>>>>>>> REPLACE`;
  const result = applyPatchToContent(original, patch);
  assert.equal(result.ok, false);
  assert.match(result.error || "", /matches 2 times/);

  const unique = "line1\nconst x = 1;\nline3\nline5";
  const result2 = applyPatchToContent(unique, patch);
  assert.equal(result2.ok, true);
  assert.ok(result2.newContent!.includes("const x = 99;"));
  assert.ok(result2.diff!.includes("- const x = 1;"));
  assert.ok(result2.diff!.includes("+ const x = 99;"));
});

test("classifyRisk marks shell/delete as dangerous, reads as safe", () => {
  assert.equal(classifyRisk("shell", { command: "rm -rf /" }).risk, "dangerous");
  assert.equal(classifyRisk("delete_file", { path: "x" }).risk, "dangerous");
  assert.equal(classifyRisk("read_project_file", { path: "x" }).risk, "safe");
  assert.equal(classifyRisk("git_status", {}).risk, "safe");
  assert.equal(classifyRisk("apply_patch", {}).risk, "caution");
});

test("canAutoApprove respects permission modes", () => {
  const shellArgs = { command: "ls" };
  assert.equal(canAutoApprove("shell", shellArgs, "full"), true);
  assert.equal(canAutoApprove("shell", shellArgs, "auto"), false);
  assert.equal(canAutoApprove("shell", shellArgs, "read-only"), false);
  assert.equal(canAutoApprove("read_project_file", { path: "x" }, "read-only"), true);
  assert.equal(canAutoApprove("read_project_file", { path: "x" }, "full"), true);
});

test("config loads defaults and saves overrides", () => {
  const cfg = loadConfig();
  assert.ok(cfg.endpoint.length > 0);
  assert.ok(["read-only", "auto", "full"].includes(cfg.permissionMode));
  const saved = saveConfig({ permissionMode: "full" });
  assert.equal(saved.permissionMode, "full");
  saveConfig({ permissionMode: "auto" }); // restore
});

test("coding file tools read/write/list in project dir with path safety", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "supa-test-"));
  const prevWd = loadConfig().workingDirectory;
  saveConfig({ workingDirectory: tmpDir });
  try {
    writeProjectFile("src/test.ts", "export const x = 1;\n");
    const content = readProjectFile("src/test.ts");
    assert.ok(content.includes("export const x = 1;"));
    const list = listProjectFiles("");
    assert.ok(list.includes("src/"));
    assert.ok(list.includes("test.ts"));
    // Path traversal blocked
    assert.throws(() => readProjectFile("../../../etc/passwd"), /Access denied/);
  } finally {
    saveConfig({ workingDirectory: prevWd });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("glob and grep search the project directory", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "supa-glob-"));
  const prevWd = loadConfig().workingDirectory;
  saveConfig({ workingDirectory: tmpDir });
  try {
    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src", "a.ts"), "const hello = 'world';\n");
    fs.writeFileSync(path.join(tmpDir, "src", "b.js"), "const hello = 'js';\n");
    const tsFiles = globFiles("**/*.ts");
    assert.ok(tsFiles.includes("src/a.ts"));
    assert.ok(!tsFiles.includes("b.js"));
    const grepResult = grepProject("hello", "", "*.ts");
    assert.ok(grepResult.includes("src/a.ts:1"));
  } finally {
    saveConfig({ workingDirectory: prevWd });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("shell tool executes commands and captures output", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "supa-shell-"));
  const prevWd = loadConfig().workingDirectory;
  saveConfig({ workingDirectory: tmpDir });
  try {
    const r = await executeCodingTool("shell", { command: "echo hello-supa" });
    assert.equal(r.ok, true);
    assert.ok(r.output.includes("hello-supa"));
  } finally {
    saveConfig({ workingDirectory: prevWd });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("apply_patch tool edits a real file and revert_file undoes it", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "supa-patch-"));
  const prevWd = loadConfig().workingDirectory;
  saveConfig({ workingDirectory: tmpDir });
  try {
    fs.writeFileSync(path.join(tmpDir, "app.ts"), "const val = 1;\nconsole.log(val);\n");
    const patch = `<<<<<<< SEARCH\nconst val = 1;\n=======\nconst val = 42;\n>>>>>>> REPLACE`;
    const r = await executeCodingTool("apply_patch", { path: "app.ts", patch });
    assert.equal(r.ok, true);
    assert.ok(r.output.includes("Applied 1/1"));
    const after = fs.readFileSync(path.join(tmpDir, "app.ts"), "utf8");
    assert.ok(after.includes("const val = 42;"));
    // Revert
    const rv = await executeCodingTool("revert_file", { path: "app.ts" });
    assert.equal(rv.ok, true);
    const reverted = fs.readFileSync(path.join(tmpDir, "app.ts"), "utf8");
    assert.ok(reverted.includes("const val = 1;"));
  } finally {
    saveConfig({ workingDirectory: prevWd });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("session create, save, load, list, compact, delete lifecycle", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "supa-sess-"));
  const prevWd = loadConfig().workingDirectory;
  saveConfig({ workingDirectory: tmpDir });
  try {
    const s = createSession(tmpDir, "test session");
    assert.ok(s.id.length > 0);
    addMessage(s, { role: "user", content: "hello", timestamp: new Date().toISOString() });
    addMessage(s, { role: "assistant", content: "hi there", timestamp: new Date().toISOString(), toolCalls: 2 });
    const loaded = loadSession(s.id);
    assert.ok(loaded);
    assert.equal(loaded!.messages.length, 2);
    assert.equal(loaded!.totalToolCalls, 2);
    const all = listSessions();
    assert.ok(all.some((x) => x.id === s.id));
    // Compaction
    for (let i = 0; i < 20; i++) {
      addMessage(s, { role: i % 2 === 0 ? "user" : "assistant", content: `msg ${i}`, timestamp: new Date().toISOString() });
    }
    const { compacted, summary } = compactSessionMessages(s.messages, 6);
    assert.ok(compacted.length < s.messages.length);
    assert.ok(summary.length > 0);
    assert.equal(compacted[0].role, "system");
    assert.ok(deleteSession(s.id));
    assert.equal(loadSession(s.id), null);
  } finally {
    saveConfig({ workingDirectory: prevWd });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
