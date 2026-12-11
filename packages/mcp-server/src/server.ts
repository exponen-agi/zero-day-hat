#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { cacheDir } from "@zero-day-hat/engine";
import { createServer, maxFeedAgeFromEnv } from "./create-server.ts";

// zdh-mcp: the Zero-Day Hat MCP server over stdio. stdout carries protocol messages only.
// Repository: the working directory, unless a tool is given a path. Cache: $ZDH_CACHE_DIR, else
// the OS cache directory plus zero-day-hat (the same cache as zdh). Maximum feed age in hours:
// $ZDH_FEED_MAX_AGE_HOURS, else 48 (the zdh default). A bad value stops the server with exit 2.
let maxFeedAgeHours: number;
try {
  maxFeedAgeHours = maxFeedAgeFromEnv();
} catch (err) {
  console.error(`zdh-mcp: ${(err as Error).message}`);
  process.exit(2);
}
const server = createServer({ cwd: process.cwd(), cacheRoot: cacheDir(), maxFeedAgeHours });
await server.connect(new StdioServerTransport());
