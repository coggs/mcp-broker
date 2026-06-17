import os from "node:os";
import path from "node:path";

export function getStateDir(): string {
  return process.env.MCP_BROKER_STATE_DIR ?? path.join(os.homedir(), ".mcp-broker");
}

export function statePath(fileName: string): string {
  return path.join(getStateDir(), fileName);
}
