import { describeTool, listServerStatuses, refreshCatalogue, searchCatalogue } from "./catalogue.js";
import { createDownstreamClient } from "./downstream.js";
import { appendAudit, readServers } from "./json-store.js";
import { createApproval, decidePolicy } from "./policy.js";
import type { BrokerContext, JsonRpcRequest, JsonRpcResponse, JsonValue } from "./types.js";

const brokerTools: JsonValue[] = [
  {
    name: "broker_search_tools",
    title: "Search broker tool catalogue",
    description: "Search downstream MCP tools without exposing every tool to the client context",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        serverId: { type: "string" },
        limit: { type: "number" }
      }
    }
  },
  {
    name: "broker_describe_tool",
    title: "Describe broker tool",
    description: "Return full metadata and policy status for a namespaced downstream tool",
    inputSchema: {
      type: "object",
      properties: { toolId: { type: "string" } },
      required: ["toolId"]
    }
  },
  {
    name: "broker_invoke_tool",
    title: "Invoke brokered tool",
    description: "Invoke a downstream MCP tool by namespaced ID after broker policy checks",
    inputSchema: {
      type: "object",
      properties: {
        toolId: { type: "string" },
        arguments: { type: "object" },
        reason: { type: "string" }
      },
      required: ["toolId"]
    }
  },
  {
    name: "broker_list_servers",
    title: "List broker servers",
    description: "List downstream MCP servers configured in the local broker",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["enabled", "disabled", "all"] }
      }
    }
  }
];

export async function handleMcpMessage(message: JsonRpcRequest, context: BrokerContext): Promise<JsonRpcResponse | undefined> {
  if (!message.id && message.method.startsWith("notifications/")) {
    return undefined;
  }

  try {
    if (message.method === "initialize") {
      return response(message.id ?? null, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "mcp-broker", title: "Local MCP Broker", version: "0.1.0" }
      });
    }

    if (message.method === "tools/list") {
      return response(message.id ?? null, { tools: brokerTools });
    }

    if (message.method === "tools/call") {
      const params = asRecord(message.params);
      const name = String(params.name ?? "");
      const args = asRecord(params.arguments);
      const result = await callBrokerTool(name, args, context);
      return response(message.id ?? null, result);
    }

    if (message.method === "ping") {
      return response(message.id ?? null, {});
    }

    return error(message.id ?? null, -32601, `Unsupported method: ${message.method}`);
  } catch (caught) {
    return error(message.id ?? null, -32000, caught instanceof Error ? caught.message : String(caught));
  }
}

export async function callBrokerTool(name: string, args: Record<string, unknown>, context: BrokerContext): Promise<JsonValue> {
  switch (name) {
    case "broker_search_tools": {
      const entries = await searchCatalogue(String(args.query ?? ""), Number(args.limit ?? 10), typeof args.serverId === "string" ? args.serverId : undefined);
      return {
        content: [{ type: "text", text: JSON.stringify(entries.map(compactEntry), null, 2) }],
        structuredContent: { tools: entries.map(compactEntry) },
        isError: false
      };
    }
    case "broker_describe_tool": {
      const toolId = requireString(args.toolId, "toolId");
      const entry = await describeTool(toolId);
      if (!entry) {
        return toolError(`Unknown tool: ${toolId}`);
      }
      const decision = await decidePolicy(context.client, entry.serverId, entry.id);
      return {
        content: [{ type: "text", text: JSON.stringify({ ...entry, policy: decision }, null, 2) }],
        structuredContent: { ...entry, policy: decision as unknown as JsonValue },
        isError: false
      };
    }
    case "broker_invoke_tool":
      return invokeTool(requireString(args.toolId, "toolId"), args.arguments as JsonValue ?? {}, context, typeof args.reason === "string" ? args.reason : undefined);
    case "broker_list_servers": {
      const status = typeof args.status === "string" ? args.status : "all";
      const servers = (await listServerStatuses()).filter((server) => status === "all" || (status === "enabled" ? server.enabled : !server.enabled));
      return {
        content: [{ type: "text", text: JSON.stringify(servers, null, 2) }],
        structuredContent: { servers },
        isError: false
      };
    }
    default:
      return toolError(`Unknown broker tool: ${name}`);
  }
}

export async function invokeTool(toolId: string, args: JsonValue, context: BrokerContext, reason?: string): Promise<JsonValue> {
  let entry = await describeTool(toolId);
  if (!entry) {
    await refreshCatalogue();
    entry = await describeTool(toolId);
  }
  if (!entry) {
    return toolError(`Unknown tool: ${toolId}`);
  }

  const decision = await decidePolicy(context.client, entry.serverId, toolId);
  await appendAudit({ at: new Date().toISOString(), client: context.client, toolId, action: decision.action, reason });

  if (decision.action === "deny") {
    return toolError(`Denied by broker policy${decision.reason ? `: ${decision.reason}` : ""}`);
  }
  if (decision.action === "confirm") {
    const approvalId = await createApproval(context.client, toolId, args, reason);
    return toolError(`Approval required before invoking ${toolId}. Approval ID: ${approvalId}`);
  }

  const server = (await readServers()).find((candidate) => candidate.id === entry.serverId && candidate.enabled);
  if (!server) {
    return toolError(`Server is disabled or missing: ${entry.serverId}`);
  }

  const client = createDownstreamClient(server);
  try {
    await client.initialize();
    return await client.callTool(entry.toolName, args);
  } finally {
    client.close();
  }
}

function compactEntry(entry: { id: string; serverId: string; serverName: string; title?: string; description?: string; riskTags: string[] }): JsonValue {
  return {
    id: entry.id,
    serverId: entry.serverId,
    serverName: entry.serverName,
    title: entry.title ?? entry.id,
    description: entry.description ?? "",
    riskTags: entry.riskTags
  };
}

function response(id: string | number | null, result: JsonValue): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function error(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolError(message: string): JsonValue {
  return { content: [{ type: "text", text: message }], isError: true };
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || !value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
