#!/usr/bin/env node
import readline from "node:readline";

const endpoint = process.env.MCP_BROKER_URL ?? "http://127.0.0.1:37373/mcp";
const token = process.env.MCP_BROKER_TOKEN;

if (!token) {
  process.stderr.write("MCP_BROKER_TOKEN is required\n");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin });

rl.on("line", async (line) => {
  if (!line.trim()) {
    return;
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
        Authorization: `Bearer ${token}`
      },
      body: line
    });
    if (response.status === 202) {
      return;
    }
    const text = await response.text();
    process.stdout.write(`${parseJsonOrSse(text)}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: error instanceof Error ? error.message : String(error) } })}\n`);
  }
});

function parseJsonOrSse(body: string): string {
  if (body.trimStart().startsWith("{")) {
    return body;
  }
  const dataLine = body.split(/\r?\n/).find((line) => line.startsWith("data:"));
  return dataLine ? dataLine.slice(5).trim() : body;
}
