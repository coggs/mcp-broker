import http from "node:http";
import { handleMcpMessage } from "./broker.js";
import { refreshCatalogue } from "./catalogue.js";
import { validateToken } from "./tokens.js";
import type { JsonRpcRequest } from "./types.js";

export interface ServerOptions {
  host: string;
  port: number;
}

export async function startHttpServer(options: ServerOptions): Promise<http.Server> {
  await refreshCatalogue().catch((error) => {
    process.stderr.write(`Catalogue refresh failed: ${error instanceof Error ? error.message : String(error)}\n`);
  });

  const server = http.createServer(async (request, response) => {
    try {
      if (request.url !== "/mcp") {
        response.writeHead(404).end();
        return;
      }
      if (!isAllowedOrigin(request.headers.origin)) {
        response.writeHead(403).end("Invalid Origin");
        return;
      }
      const token = bearerToken(request.headers.authorization);
      const auth = await validateToken(token);
      if (!auth.ok) {
        response.writeHead(401, { "WWW-Authenticate": "Bearer" }).end("Missing or invalid broker token");
        return;
      }
      if (request.method === "GET") {
        response.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive"
        });
        response.write(": connected\n\n");
        return;
      }
      if (request.method !== "POST") {
        response.writeHead(405).end();
        return;
      }

      const body = await readRequestBody(request);
      const message = JSON.parse(body) as JsonRpcRequest;
      const result = await handleMcpMessage(message, { client: auth.client });
      if (!result) {
        response.writeHead(202).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18"
      });
      response.end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: error instanceof Error ? error.message : String(error) } }));
    }
  });

  await new Promise<void>((resolve) => server.listen(options.port, options.host, resolve));
  return server;
}

function bearerToken(header: string | undefined): string | undefined {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }
  try {
    const url = new URL(origin);
    return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
  } catch {
    return false;
  }
}

function readRequestBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}
