#!/usr/bin/env node
import { refreshCatalogue, searchCatalogue } from "./catalogue.js";
import { importMcpConfig } from "./config-import.js";
import { readApprovals, readCatalogue, readServers, writeServers } from "./json-store.js";
import { slugify } from "./naming.js";
import { decideApproval, setPolicyRule } from "./policy.js";
import { startHttpServer } from "./http-server.js";
import { createToken, revokeToken } from "./tokens.js";
import type { DownstreamServer, PolicyAction } from "./types.js";

async function main(): Promise<void> {
  const [command, subcommand, ...args] = process.argv.slice(2);

  if (command === "daemon") {
    const host = process.env.MCP_BROKER_HOST ?? "127.0.0.1";
    const port = Number(process.env.MCP_BROKER_PORT ?? 37373);
    await startHttpServer({ host, port });
    process.stderr.write(`MCP broker listening on http://${host}:${port}/mcp\n`);
    return;
  }

  if (command === "import") {
    const filePath = requireArg(subcommand, "config path");
    const imported = await importMcpConfig(filePath);
    print({ imported: imported.map((server) => ({ id: server.id, name: server.name, transport: server.transport.type })) });
    return;
  }

  if (command === "token") {
    await tokenCommand(subcommand, args);
    return;
  }

  if (command === "server") {
    await serverCommand(subcommand, args);
    return;
  }

  if (command === "catalogue") {
    await catalogueCommand(subcommand, args);
    return;
  }

  if (command === "policy") {
    await policyCommand(subcommand, args);
    return;
  }

  if (command === "approvals") {
    await approvalsCommand(subcommand, args);
    return;
  }

  usage();
}

async function tokenCommand(subcommand: string | undefined, args: string[]): Promise<void> {
  if (subcommand === "create") {
    const client = requireArg(args[0], "client");
    print(await createToken(client));
    return;
  }
  if (subcommand === "revoke") {
    print({ revoked: await revokeToken(requireArg(args[0], "token id")) });
    return;
  }
  if (subcommand === "list") {
    const { readSecrets } = await import("./json-store.js");
    const secrets = await readSecrets();
    print({ tokens: secrets.tokens.map(({ tokenHash, ...token }) => token) });
    return;
  }
  usage();
}

async function serverCommand(subcommand: string | undefined, args: string[]): Promise<void> {
  if (subcommand === "add") {
    const id = slugify(requireArg(args[0], "server id"));
    const command = requireArg(args[1], "command");
    const now = new Date().toISOString();
    const servers = await readServers();
    const server: DownstreamServer = {
      id,
      name: id,
      enabled: true,
      transport: { type: "stdio", command, args: args.slice(2) },
      createdAt: now,
      updatedAt: now
    };
    servers.push(server);
    await writeServers(servers);
    print(server);
    return;
  }
  if (subcommand === "enable" || subcommand === "disable") {
    const id = requireArg(args[0], "server id");
    const servers = await readServers();
    const server = servers.find((candidate) => candidate.id === id);
    if (!server) throw new Error(`Unknown server: ${id}`);
    server.enabled = subcommand === "enable";
    server.updatedAt = new Date().toISOString();
    await writeServers(servers);
    print(server);
    return;
  }
  if (subcommand === "test" || subcommand === "refresh") {
    print({ refreshed: await refreshCatalogue(requireArg(args[0], "server id")) });
    return;
  }
  usage();
}

async function catalogueCommand(subcommand: string | undefined, args: string[]): Promise<void> {
  if (subcommand === "refresh") {
    print({ refreshed: await refreshCatalogue(args[0]) });
    return;
  }
  if (subcommand === "search") {
    print({ tools: await searchCatalogue(args.join(" "), 20) });
    return;
  }
  if (subcommand === "describe") {
    const catalogue = await readCatalogue();
    print(catalogue.tools.find((tool) => tool.id === requireArg(args[0], "tool id")) ?? null);
    return;
  }
  usage();
}

async function policyCommand(subcommand: string | undefined, args: string[]): Promise<void> {
  if (subcommand === "set") {
    const action = requireArg(args[0], "action") as PolicyAction;
    if (!["allow", "confirm", "deny"].includes(action)) {
      throw new Error("action must be allow, confirm or deny");
    }
    print(await setPolicyRule({
      action,
      client: args[1],
      serverId: args[2],
      toolId: args[3]
    }));
    return;
  }
  usage();
}

async function approvalsCommand(subcommand: string | undefined, args: string[]): Promise<void> {
  if (subcommand === "list") {
    print(await readApprovals());
    return;
  }
  if (subcommand === "approve" || subcommand === "deny") {
    print({ updated: await decideApproval(requireArg(args[0], "approval id"), subcommand === "approve") });
    return;
  }
  usage();
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function requireArg(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function usage(): never {
  process.stderr.write(`Usage:
  mcp-broker daemon
  mcp-broker import <path>
  mcp-broker token create|revoke|list
  mcp-broker server add|enable|disable|test|refresh
  mcp-broker catalogue search|describe|refresh
  mcp-broker policy set <allow|confirm|deny> [client] [serverId] [toolId]
  mcp-broker approvals list|approve|deny
`);
  process.exit(1);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
