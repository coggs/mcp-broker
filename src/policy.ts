import crypto from "node:crypto";
import { readApprovals, readPolicies, writeApprovals, writePolicies } from "./json-store.js";
import type { JsonValue, PolicyAction, PolicyRule } from "./types.js";

export interface PolicyDecision {
  action: PolicyAction;
  ruleId?: string;
  reason?: string;
}

function matches(pattern: string | undefined, value: string): boolean {
  return !pattern || pattern === "*" || pattern === value || (pattern.endsWith("*") && value.startsWith(pattern.slice(0, -1)));
}

export async function decidePolicy(client: string, serverId: string, toolId: string): Promise<PolicyDecision> {
  const policies = await readPolicies();
  const rule = [...policies.rules]
    .reverse()
    .find((candidate) => matches(candidate.client, client) && matches(candidate.serverId, serverId) && matches(candidate.toolId, toolId));
  if (!rule) {
    return { action: policies.defaultAction };
  }
  return { action: rule.action, ruleId: rule.id, reason: rule.reason };
}

export async function setPolicyRule(input: Omit<PolicyRule, "id" | "createdAt">): Promise<PolicyRule> {
  const policies = await readPolicies();
  const rule: PolicyRule = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString()
  };
  policies.rules.push(rule);
  await writePolicies(policies);
  return rule;
}

export async function createApproval(client: string, toolId: string, args: JsonValue, reason?: string): Promise<string> {
  const approvals = await readApprovals();
  const request = {
    id: crypto.randomUUID(),
    client,
    toolId,
    arguments: args,
    reason,
    status: "pending" as const,
    createdAt: new Date().toISOString()
  };
  approvals.requests.push(request);
  await writeApprovals(approvals);
  return request.id;
}

export async function decideApproval(id: string, approved: boolean): Promise<boolean> {
  const approvals = await readApprovals();
  const request = approvals.requests.find((candidate) => candidate.id === id && candidate.status === "pending");
  if (!request) {
    return false;
  }
  request.status = approved ? "approved" : "denied";
  request.decidedAt = new Date().toISOString();
  await writeApprovals(approvals);
  return true;
}
