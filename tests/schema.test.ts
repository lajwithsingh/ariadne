import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SCHEMA, schemaStatements } from "../src/store/schema.js";

it("src/schema.ts matches schema/schema.cypher", () => {
  const file = readFileSync(join(import.meta.dirname, "../schema/schema.cypher"), "utf8");
  expect(SCHEMA).toBe(file.replaceAll("\r\n", "\n"));
});

it("includes every migration 002 statement in the live schema", () => {
  const migration = readFileSync(join(import.meta.dirname, "../schema/migrations/002-compiled-rules.cypher"), "utf8");
  expect(schemaStatements()).toEqual(expect.arrayContaining(schemaStatements(migration)));
});
