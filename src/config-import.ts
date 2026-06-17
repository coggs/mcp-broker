import fs from "node:fs/promises";
import { readServers, writeServers } from "./json-store.js";
import { slugify } from "./naming.js";
import type { DownstreamServer } from "./types.js";

interface RawMcpConfig {
  mcpServers?: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item): item is string => typeof item === "string");
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  const record = asRecord(value);
  const entries = Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export async function importMcpConfig(filePath: string): Promise<DownstreamServer[]> {
  const raw = JSON.parse(await fs.readFile(filePath, "utf8")) as RawMcpConfig;
  const mcpServers = raw.mcpServers ?? {};
  const existing = await readServers();
  const now = new Date().toISOString();
  const imported: DownstreamServer[] = [];

  for (const [name, value] of Object.entries(mcpServers)) {
    const entry = asRecord(value);
    const id = slugify(name);
    const type = typeof entry.type === "string" ? entry.type : entry.url ? "http" : "stdio";

    let server: DownstreamServer | undefined;
    if (type === "http" && typeof entry.url === "string") {
      server = {
        id,
        name,
        enabled: entry.disabled !== true,
        transport: {
          type: "http",
          url: entry.url,
          headers: stringRecord(entry.headers)
        },
        createdAt: now,
        updatedAt: now
      };
    } else if (typeof entry.command === "string") {
      server = {
        id,
        name,
        enabled: entry.disabled !== true,
        transport: {
          type: "stdio",
          command: entry.command,
          args: stringArray(entry.args),
          env: stringRecord(entry.env),
          cwd: typeof entry.cwd === "string" ? entry.cwd : undefined
        },
        createdAt: now,
        updatedAt: now
      };
    }

    if (server) {
      imported.push(server);
    }
  }

  const byId = new Map(existing.map((server) => [server.id, server]));
  for (const server of imported) {
    const previous = byId.get(server.id);
    byId.set(server.id, previous ? { ...server, createdAt: previous.createdAt, updatedAt: now } : server);
  }
  await writeServers([...byId.values()].sort((a, b) => a.id.localeCompare(b.id)));
  return imported;
}
