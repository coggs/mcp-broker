import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin });

rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (!message.id) {
    return;
  }
  if (message.method === "initialize") {
    reply(message.id, {
      protocolVersion: "2025-06-18",
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: "mock", version: "1.0.0" }
    });
    return;
  }
  if (message.method === "tools/list") {
    reply(message.id, {
      tools: [
        {
          name: "list_instances",
          title: "List instances",
          description: "List compute instances",
          inputSchema: { type: "object", properties: {} }
        },
        {
          name: "delete_instance",
          title: "Delete instance",
          description: "Delete a compute instance",
          inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
        }
      ]
    });
    return;
  }
  if (message.method === "tools/call") {
    reply(message.id, {
      content: [{ type: "text", text: `called ${message.params.name}` }],
      structuredContent: { arguments: message.params.arguments },
      isError: false
    });
    return;
  }
  reply(message.id, {});
});

function reply(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}
