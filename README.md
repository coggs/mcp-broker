# Local MCP Broker

A local-first MCP broker for centralising downstream MCP server configuration while exposing a compact broker-native tool surface to clients.

## Quick Start

```bash
npm install
npm run build
node dist/cli.js token create codex
node dist/cli.js import ./claude_desktop_config.json
node dist/cli.js daemon
```

Point MCP clients at one of:

- Streamable HTTP endpoint: `http://127.0.0.1:37373/mcp`
- Stdio shim command: `node /Users/stuart/Dev/mcp-broker/dist/stdio-shim.js`

Set `MCP_BROKER_TOKEN` for the stdio shim.

## Broker Tools

- `broker_search_tools`
- `broker_describe_tool`
- `broker_invoke_tool`
- `broker_list_servers`

Downstream tools are namespaced as `server_id.tool_name` and invoked through `broker_invoke_tool`.

## State

By default state lives in `~/.mcp-broker`.

- `servers.json`
- `catalogue.json`
- `policies.json`
- `approvals.json`
- `secrets.json`
- `audit.jsonl`
