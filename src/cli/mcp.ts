/** Start Ariadne's local MCP server over standard input and output. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ariadneMcp } from "../mcp/server.js";
import { openNodeConnection } from "../store/node.js";
import type { DemoSeed } from "../web/engine.js";

const seedPath = resolve(
  import.meta.dirname,
  "../../web/data",
  process.argv.includes("--registry") ? "registry-2021.json" : "demo.json",
);
const seed = JSON.parse(readFileSync(seedPath, "utf8")) as DemoSeed;
const conn = openNodeConnection();
const server = ariadneMcp(seed, conn, conn);
await server.connect(new StdioServerTransport());
server.server.onclose = () => conn.close();
