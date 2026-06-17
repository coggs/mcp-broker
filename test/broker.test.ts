import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { callBrokerTool } from "../src/broker.js";
import { refreshCatalogue, searchCatalogue } from "../src/catalogue.js";
import { importMcpConfig } from "../src/config-import.js";
import { readCatalogue, readServers, resetStateDirForTests, writePolicies, writeServers } from "../src/json-store.js";
import { createToken } from "../src/tokens.js";
import { startHttpServer } from "../src/http-server.js";

async function withState(name: string): Promise<string> {
  const dir = path.join(os.tmpdir(), `mcp-broker-${name}-${Date.now()}`);
  process.env.MCP_BROKER_STATE_DIR = dir;
  await resetStateDirForTests(dir);
  return dir;
}

test("imports Claude-style MCP config", async () => {
  const dir = await withState("import");
  const configPath = path.join(dir, "config.json");
  await fs.writeFile(configPath, JSON.stringify({
    mcpServers: {
      "OCI Compute": {
        type: "stdio",
        command: "node",
        args: ["server.js"],
        env: { FASTMCP_LOG_LEVEL: "ERROR" }
      }
    }
  }));

  const imported = await importMcpConfig(configPath);
  const servers = await readServers();

  assert.equal(imported[0].id, "oci_compute");
  assert.equal(servers.length, 1);
  assert.equal(servers[0].transport.type, "stdio");
});

test("refreshes catalogue from downstream stdio server and ranks search", async () => {
  await withState("catalogue");
  await writeServers([{
    id: "oci_compute",
    name: "OCI Compute",
    enabled: true,
    transport: {
      type: "stdio",
      command: process.execPath,
      args: [path.resolve("test/fixtures/mock-stdio-server.mjs")]
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }]);

  await refreshCatalogue();
  const catalogue = await readCatalogue();
  const results = await searchCatalogue("compute instances", 5);

  assert.equal(catalogue.tools.length, 2);
  assert.equal(catalogue.tools[0].id, "oci_compute.delete_instance");
  assert.equal(results[0].id, "oci_compute.list_instances");
});

test("policy confirm creates approval instead of invoking downstream", async () => {
  await withState("policy");
  await writeServers([{
    id: "oci_compute",
    name: "OCI Compute",
    enabled: true,
    transport: {
      type: "stdio",
      command: process.execPath,
      args: [path.resolve("test/fixtures/mock-stdio-server.mjs")]
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }]);
  await writePolicies({ defaultAction: "confirm", rules: [] });
  await refreshCatalogue();

  const result = await callBrokerTool("broker_invoke_tool", {
    toolId: "oci_compute.list_instances",
    arguments: {}
  }, { client: "codex" }) as { isError: boolean; content: Array<{ text: string }> };

  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Approval required/);
});

test("HTTP server requires token and handles MCP tools list", async () => {
  await withState("http");
  const { token } = await createToken("codex");
  const server = await startHttpServer({ host: "127.0.0.1", port: 0 });
  const address = server.address();
  assert.equal(typeof address, "object");
  const port = typeof address === "object" && address ? address.port : 0;

  const missing = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
  });
  assert.equal(missing.status, 401);

  const ok = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
  });
  const json = await ok.json() as { result: { tools: Array<{ name: string }> } };
  assert.equal(ok.status, 200);
  assert.equal(json.result.tools.length, 4);
  server.close();
});
