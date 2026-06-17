import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import readline from "node:readline";
import type { DownstreamServer, JsonRpcResponse, JsonValue, ToolDefinition } from "./types.js";

export interface DownstreamClient {
  initialize(): Promise<void>;
  listTools(): Promise<ToolDefinition[]>;
  callTool(name: string, args: JsonValue): Promise<JsonValue>;
  close(): void;
}

export class StdioDownstreamClient implements DownstreamClient {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: JsonValue) => void; reject: (error: Error) => void }>();

  constructor(private readonly server: DownstreamServer) {}

  async initialize(): Promise<void> {
    if (this.server.transport.type !== "stdio") {
      throw new Error("Expected stdio transport");
    }
    const env = { ...process.env, ...this.server.transport.env };
    this.child = spawn(this.server.transport.command, this.server.transport.args ?? [], {
      cwd: this.server.transport.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"]
    });

    this.child.once("exit", (code, signal) => {
      const error = new Error(`Downstream ${this.server.id} exited with ${code ?? signal}`);
      for (const pending of this.pending.values()) {
        pending.reject(error);
      }
      this.pending.clear();
    });

    readline.createInterface({ input: this.child.stdout }).on("line", (line) => this.handleLine(line));
    this.child.stderr.on("data", (chunk) => {
      process.stderr.write(`[${this.server.id}] ${chunk.toString()}`);
    });

    await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-broker", version: "0.1.0" }
    });
    this.notify("notifications/initialized", {});
  }

  async listTools(): Promise<ToolDefinition[]> {
    const result = await this.request("tools/list", {});
    const record = asRecord(result);
    return Array.isArray(record.tools) ? record.tools.map((tool) => asTool(tool)).filter(Boolean) as ToolDefinition[] : [];
  }

  async callTool(name: string, args: JsonValue): Promise<JsonValue> {
    return this.request("tools/call", { name, arguments: args });
  }

  close(): void {
    this.child?.kill();
  }

  private handleLine(line: string): void {
    if (!line.trim()) {
      return;
    }
    const message = JSON.parse(line) as JsonRpcResponse;
    if (message.id === undefined || message.id === null) {
      return;
    }
    const pending = this.pending.get(Number(message.id));
    if (!pending) {
      return;
    }
    this.pending.delete(Number(message.id));
    if (message.error) {
      pending.reject(new Error(message.error.message));
    } else {
      pending.resolve(message.result ?? null);
    }
  }

  private request(method: string, params: JsonValue): Promise<JsonValue> {
    if (!this.child) {
      throw new Error("Downstream not initialised");
    }
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child?.stdin.write(`${JSON.stringify(payload)}\n`);
      setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`Timed out waiting for ${method} from ${this.server.id}`));
        }
      }, 30000).unref();
    });
  }

  private notify(method: string, params: JsonValue): void {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }
}

export class HttpDownstreamClient implements DownstreamClient {
  private sessionId?: string;

  constructor(private readonly server: DownstreamServer) {}

  async initialize(): Promise<void> {
    await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-broker", version: "0.1.0" }
    });
    await this.notify("notifications/initialized", {});
  }

  async listTools(): Promise<ToolDefinition[]> {
    const result = await this.request("tools/list", {});
    const record = asRecord(result);
    return Array.isArray(record.tools) ? record.tools.map((tool) => asTool(tool)).filter(Boolean) as ToolDefinition[] : [];
  }

  async callTool(name: string, args: JsonValue): Promise<JsonValue> {
    return this.request("tools/call", { name, arguments: args });
  }

  close(): void {}

  private async notify(method: string, params: JsonValue): Promise<void> {
    await this.post({ jsonrpc: "2.0", method, params });
  }

  private async request(method: string, params: JsonValue): Promise<JsonValue> {
    const id = Date.now();
    const response = await this.post({ jsonrpc: "2.0", id, method, params });
    if (response.status === 202) {
      return null;
    }
    const body = await response.text();
    const json = parseJsonOrSse(body) as JsonRpcResponse;
    if (json.error) {
      throw new Error(json.error.message);
    }
    return json.result ?? null;
  }

  private async post(body: unknown): Promise<Response> {
    if (this.server.transport.type !== "http") {
      throw new Error("Expected HTTP transport");
    }
    const headers: Record<string, string> = {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
      ...(this.server.transport.headers ?? {})
    };
    if (this.sessionId) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    const response = await fetch(this.server.transport.url, {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });
    const sessionId = response.headers.get("Mcp-Session-Id");
    if (sessionId) {
      this.sessionId = sessionId;
    }
    return response;
  }
}

export function createDownstreamClient(server: DownstreamServer): DownstreamClient {
  return server.transport.type === "stdio" ? new StdioDownstreamClient(server) : new HttpDownstreamClient(server);
}

function asRecord(value: JsonValue | unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asTool(value: unknown): ToolDefinition | undefined {
  const record = asRecord(value);
  return typeof record.name === "string" ? record as unknown as ToolDefinition : undefined;
}

function parseJsonOrSse(body: string): unknown {
  if (body.trimStart().startsWith("{")) {
    return JSON.parse(body);
  }
  const dataLine = body.split(/\r?\n/).find((line) => line.startsWith("data:"));
  return dataLine ? JSON.parse(dataLine.slice(5).trim()) : null;
}
