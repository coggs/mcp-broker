import crypto from "node:crypto";
import { readSecrets, writeSecrets } from "./json-store.js";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createToken(client: string): Promise<{ id: string; token: string }> {
  const secrets = await readSecrets();
  const token = `mb_${crypto.randomBytes(32).toString("base64url")}`;
  const id = crypto.randomUUID();
  secrets.tokens.push({
    id,
    client,
    tokenHash: hashToken(token),
    createdAt: new Date().toISOString()
  });
  await writeSecrets(secrets);
  return { id, token };
}

export async function revokeToken(id: string): Promise<boolean> {
  const secrets = await readSecrets();
  const token = secrets.tokens.find((candidate) => candidate.id === id);
  if (!token || token.revokedAt) {
    return false;
  }
  token.revokedAt = new Date().toISOString();
  await writeSecrets(secrets);
  return true;
}

export async function validateToken(token: string | undefined): Promise<{ ok: true; client: string } | { ok: false }> {
  if (!token) {
    return { ok: false };
  }
  const secrets = await readSecrets();
  const tokenHash = hashToken(token);
  const record = secrets.tokens.find((candidate) => candidate.tokenHash === tokenHash && !candidate.revokedAt);
  if (!record) {
    return { ok: false };
  }
  return { ok: true, client: record.client };
}
