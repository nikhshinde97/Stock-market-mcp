import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { randomUUID } from "node:crypto";
import { createServer } from "./server.js";
import { appConfig } from "./config.js";
import { logger } from "./utils/logger.js";

async function main(): Promise<void> {
  logger.info("server_starting", {
    transport: appConfig.transport,
    marketDataProvider: appConfig.marketDataProvider,
    nodeEnv: appConfig.nodeEnv,
  });

  if (appConfig.transport === "stdio") {
    const server = createServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    logger.info("server_connected_stdio");

    process.on("SIGINT", () => {
      logger.info("server_shutting_down");
      process.exit(0);
    });
  } else if (appConfig.transport === "http") {
    await startHttpTransport();
  } else {
    throw new Error(`Unknown transport: ${String(appConfig.transport)}`);
  }
}

async function startHttpTransport(): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let StreamableHTTPServerTransport: any;
  try {
    ({ StreamableHTTPServerTransport } = await import(
      "@modelcontextprotocol/sdk/server/streamableHttp.js"
    ));
  } catch {
    process.stderr.write(
      "StreamableHTTPServerTransport not available in this version of @modelcontextprotocol/sdk.\n"
    );
    process.exit(1);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let express: any;
  try {
    express = (await import("express")).default;
  } catch {
    process.stderr.write("express package not installed. Run: npm install express\n");
    process.exit(1);
  }

  const app = express();
  app.use(express.json());

  // Each HTTP request gets its own Server + Transport instance.
  // MCP Server.connect() is NOT idempotent; calling it twice on the same
  // instance throws. Creating a fresh server per request is the correct
  // stateless HTTP pattern.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.post("/mcp", async (req: any, res: any) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
    });
    const server = createServer();
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.get("/health", (_req: any, res: any) => {
    res.json({ status: "ok", service: "indian-market-mcp", version: "1.0.0" });
  });

  const { httpHost, httpPort } = appConfig;
  app.listen(httpPort, httpHost, () => {
    logger.info("http_server_started", { host: httpHost, port: httpPort });
  });
}

main().catch((err) => {
  // Use stderr so it doesn't corrupt the stdio MCP wire protocol
  process.stderr.write(`Fatal error: ${String(err)}\n`);
  process.exit(1);
});
