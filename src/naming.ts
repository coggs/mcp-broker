export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_./-]+/g, "_")
    .replace(/[./-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function namespacedToolId(serverId: string, toolName: string): string {
  return `${slugify(serverId)}.${slugify(toolName)}`;
}
