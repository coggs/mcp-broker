import { createDownstreamClient } from "./downstream.js";
import { readCatalogue, readServers, writeCatalogue } from "./json-store.js";
import { namespacedToolId } from "./naming.js";
import type { CatalogueEntry, DownstreamServer } from "./types.js";

export async function refreshCatalogue(serverFilter?: string): Promise<CatalogueEntry[]> {
  const servers = (await readServers()).filter((server) => server.enabled && (!serverFilter || server.id === serverFilter));
  const existing = await readCatalogue();
  const untouched = serverFilter ? existing.tools.filter((tool) => tool.serverId !== serverFilter) : [];
  const refreshed: CatalogueEntry[] = [];

  for (const server of servers) {
    const client = createDownstreamClient(server);
    try {
      await client.initialize();
      const tools = await client.listTools();
      for (const tool of tools) {
        refreshed.push(toCatalogueEntry(server, tool));
      }
    } finally {
      client.close();
    }
  }

  const catalogue = {
    tools: [...untouched, ...refreshed].sort((a, b) => a.id.localeCompare(b.id)),
    updatedAt: new Date().toISOString()
  };
  await writeCatalogue(catalogue);
  return refreshed;
}

export async function searchCatalogue(query: string, limit = 10, serverId?: string): Promise<CatalogueEntry[]> {
  const catalogue = await readCatalogue();
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return catalogue.tools
    .filter((entry) => !serverId || entry.serverId === serverId)
    .map((entry) => ({ entry, score: scoreEntry(entry, terms) }))
    .filter(({ score }) => score > 0 || terms.length === 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, limit)
    .map(({ entry }) => entry);
}

export async function describeTool(toolId: string): Promise<CatalogueEntry | undefined> {
  const catalogue = await readCatalogue();
  return catalogue.tools.find((entry) => entry.id === toolId);
}

export async function listServerStatuses(): Promise<Array<{ id: string; name: string; enabled: boolean; transport: string }>> {
  const servers = await readServers();
  return servers.map((server) => ({
    id: server.id,
    name: server.name,
    enabled: server.enabled,
    transport: server.transport.type
  }));
}

function toCatalogueEntry(server: DownstreamServer, tool: { name: string; title?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown }): CatalogueEntry {
  return {
    id: namespacedToolId(server.id, tool.name),
    serverId: server.id,
    serverName: server.name,
    toolName: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema as CatalogueEntry["inputSchema"],
    outputSchema: tool.outputSchema as CatalogueEntry["outputSchema"],
    annotations: tool.annotations as CatalogueEntry["annotations"],
    riskTags: inferRiskTags(tool.name, tool.description),
    updatedAt: new Date().toISOString()
  };
}

function scoreEntry(entry: CatalogueEntry, terms: string[]): number {
  const haystack = `${entry.id} ${entry.title ?? ""} ${entry.description ?? ""} ${entry.riskTags.join(" ")}`.toLowerCase();
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function inferRiskTags(name: string, description?: string): string[] {
  const text = `${name} ${description ?? ""}`.toLowerCase();
  const tags = new Set<string>();
  if (/(delete|remove|drop|terminate|destroy)/.test(text)) tags.add("destructive");
  if (/(create|update|write|insert|modify|start|stop|restart)/.test(text)) tags.add("mutating");
  if (/(token|secret|credential|password|auth)/.test(text)) tags.add("sensitive");
  if (tags.size === 0) tags.add("read");
  return [...tags];
}
