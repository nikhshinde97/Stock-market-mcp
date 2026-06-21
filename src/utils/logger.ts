import winston from "winston";
import { appConfig } from "../config.js";
import fs from "fs";
import path from "path";

const logDir = path.dirname(appConfig.logFile);
if (logDir && logDir !== ".") {
  fs.mkdirSync(logDir, { recursive: true });
}

const formats = [
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
];

// File transport is ALWAYS active so we have an audit trail.
// Console transport is only added when NOT in stdio mode — writing to stdout
// in stdio mode corrupts the MCP wire protocol.
export const logger = winston.createLogger({
  level: appConfig.logLevel,
  format: winston.format.combine(...formats),
  defaultMeta: { service: "indian-market-mcp" },
  transports: [
    new winston.transports.File({
      filename: appConfig.logFile,
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
      tailable: true,
    }),
  ],
});

if (appConfig.transport !== "stdio") {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    })
  );
}

export function logToolCall(toolName: string, args: Record<string, unknown>): void {
  logger.info("tool_call", { tool: toolName, args });
}

export function logApiCall(provider: string, endpoint: string, durationMs?: number): void {
  logger.debug("api_call", { provider, endpoint, durationMs });
}

export function logError(context: string, error: unknown): void {
  if (error instanceof Error) {
    logger.error(context, { message: error.message, stack: error.stack });
  } else {
    logger.error(context, { error: String(error) });
  }
}
