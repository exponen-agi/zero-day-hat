#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { cacheDir } from "@zero-day-hat/engine";
import { createServer } from "./create-server.ts";

// zdh-mcp: the Zero-Day Hat MCP server over stdio. stdout carries protocol messages only.
// Repository: the working directory, unless a tool is given a path. Cache: $ZDH_CACHE_DIR, else
// the OS cache directory plus zero-day-hat (the same cache as zdh).
const server = createServer({ cwd: process.cwd(), cacheRoot: cacheDir() });
await server.connect(new StdioServerTransport());
