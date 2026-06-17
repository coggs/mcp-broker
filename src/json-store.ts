import fs from "node:fs/promises";
import path from "node:path";
import { getStateDir, statePath } from "./paths.js";
import type {
  ApprovalState,
  CatalogueState,
  DownstreamServer,
  PolicyState,
  SecretsState
} from "./types.js";

async function ensureStateDir(): Promise<void> {
  await fs.mkdir(getStateDir(), { recursive: true });
}

async function readJsonFile<T>(fileName: string, fallback: T): Promise<T> {
  await ensureStateDir();
  try {
    const raw = await fs.readFile(statePath(fileName), "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
}

async function writeJsonFile(fileName: string, value: unknown, mode?: number): Promise<void> {
  await ensureStateDir();
  const filePath = statePath(fileName);
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: "utf8",
    mode
  });
  await fs.rename(tmpPath, filePath);
  if (mode !== undefined) {
    await fs.chmod(filePath, mode);
  }
}

export async function readServers(): Promise<DownstreamServer[]> {
  return readJsonFile<DownstreamServer[]>("servers.json", []);
}

export async function writeServers(servers: DownstreamServer[]): Promise<void> {
  await writeJsonFile("servers.json", servers);
}

export async function readCatalogue(): Promise<CatalogueState> {
  return readJsonFile<CatalogueState>("catalogue.json", { tools: [] });
}

export async function writeCatalogue(catalogue: CatalogueState): Promise<void> {
  await writeJsonFile("catalogue.json", catalogue);
}

export async function readPolicies(): Promise<PolicyState> {
  return readJsonFile<PolicyState>("policies.json", { defaultAction: "confirm", rules: [] });
}

export async function writePolicies(policies: PolicyState): Promise<void> {
  await writeJsonFile("policies.json", policies);
}

export async function readApprovals(): Promise<ApprovalState> {
  return readJsonFile<ApprovalState>("approvals.json", { requests: [] });
}

export async function writeApprovals(approvals: ApprovalState): Promise<void> {
  await writeJsonFile("approvals.json", approvals);
}

export async function readSecrets(): Promise<SecretsState> {
  return readJsonFile<SecretsState>("secrets.json", { tokens: [] });
}

export async function writeSecrets(secrets: SecretsState): Promise<void> {
  await writeJsonFile("secrets.json", secrets, 0o600);
}

export async function appendAudit(entry: unknown): Promise<void> {
  await ensureStateDir();
  await fs.appendFile(statePath("audit.jsonl"), `${JSON.stringify(entry)}\n`, "utf8");
}

export async function resetStateDirForTests(dir: string): Promise<void> {
  await fs.rm(dir, { force: true, recursive: true });
  await fs.mkdir(path.resolve(dir), { recursive: true });
}
