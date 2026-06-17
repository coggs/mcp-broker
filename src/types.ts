export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: JsonValue;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: JsonValue;
  error?: {
    code: number;
    message: string;
    data?: JsonValue;
  };
}

export type DownstreamTransport =
  | {
      type: "stdio";
      command: string;
      args?: string[];
      env?: Record<string, string>;
      cwd?: string;
    }
  | {
      type: "http";
      url: string;
      headers?: Record<string, string>;
    };

export interface DownstreamServer {
  id: string;
  name: string;
  enabled: boolean;
  transport: DownstreamTransport;
  profile?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: JsonValue;
  outputSchema?: JsonValue;
  annotations?: JsonValue;
}

export interface CatalogueEntry {
  id: string;
  serverId: string;
  serverName: string;
  toolName: string;
  title?: string;
  description?: string;
  inputSchema?: JsonValue;
  outputSchema?: JsonValue;
  annotations?: JsonValue;
  riskTags: string[];
  updatedAt: string;
}

export interface CatalogueState {
  tools: CatalogueEntry[];
  updatedAt?: string;
}

export type PolicyAction = "allow" | "confirm" | "deny";

export interface PolicyRule {
  id: string;
  client?: string;
  serverId?: string;
  toolId?: string;
  action: PolicyAction;
  reason?: string;
  createdAt: string;
}

export interface PolicyState {
  defaultAction: PolicyAction;
  rules: PolicyRule[];
}

export interface ApprovalRequest {
  id: string;
  client: string;
  toolId: string;
  arguments: JsonValue;
  reason?: string;
  status: "pending" | "approved" | "denied";
  createdAt: string;
  decidedAt?: string;
}

export interface ApprovalState {
  requests: ApprovalRequest[];
}

export interface TokenRecord {
  id: string;
  client: string;
  tokenHash: string;
  createdAt: string;
  revokedAt?: string;
}

export interface SecretsState {
  tokens: TokenRecord[];
}

export interface BrokerContext {
  client: string;
}
