import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test } from "vitest";
import { ariadneMcp } from "../../src/mcp/server.js";
import { openNodeConnection } from "../../src/store/node.js";
import type { DemoSeed } from "../../src/web/engine.js";

test("read-only MCP tools return registry evidence and roll back each note", async () => {
  const seed = JSON.parse(readFileSync(new URL("../../web/data/demo.json", import.meta.url), "utf8")) as DemoSeed;
  const conn = openNodeConnection();
  const server = ariadneMcp(seed, conn, conn);
  const client = new Client({ name: "fixture-client", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const counts = () => [
      conn.query("MATCH (n) RETURN count(n) AS count").rows,
      conn.query("MATCH ()-[r]->() RETURN count(r) AS count").rows,
    ];
    const before = counts();
    expect((await client.listTools()).tools.map(({ name, annotations }) => [name, annotations?.readOnlyHint])).toEqual([
      ["match_trials", true],
      ["explain_trial", true],
      ["rule_cost", true],
      ["concept_path", true],
      ["check_claims", true],
    ]);
    const marker = "private-fixture-token";
    const note = seed.cases[0].text + " " + marker;
    const trial = "NCT00000001";
    const tests = [
      ["match_trials", { note }, false],
      ["match_trials", { note, condition: "Breast Neoplasms" }, false],
      ["explain_trial", { note, trial }, false],
      ["rule_cost", { trial }, false],
      ["concept_path", { a: "Myocardial Infarction", b: "Cardiovascular Diseases" }, false],
      ["check_claims", { note, answer: "The patient is eligible for " + trial + ". " + marker }, false],
      ["match_trials", { note, condition: "Unknown condition" }, true],
      ["explain_trial", { note, trial: "NCT99999999" }, true],
      ["explain_trial", { note, trial: "bad id" }, true],
      ["match_trials", { note: "" }, true],
      ["match_trials", { note: marker + "a".repeat(50_001) }, true],
      ["match_trials", { note, [marker]: marker }, true],
    ] as const;
    const rules = new Set(seed.rules.map(({ id }) => id));
    for (const [name, args, isError] of tests) {
      const response = await client.callTool({ name, arguments: args });
      expect(response.isError ?? false).toBe(isError);
      const data = JSON.stringify(response);
      expect(data).not.toContain(marker);
      if (!isError) {
        for (const ref of data.matchAll(/NCT\d{8}#\d+/g)) expect(rules.has(ref[0])).toBe(true);
      }
      expect(counts()).toEqual(before);
    }
    expect(
      (await client.callTool({ name: "match_trials", arguments: { note, condition: marker } })).structuredContent,
    ).toMatchObject({ code: "unknown_concept" });
    expect(
      (await client.callTool({ name: "rule_cost", arguments: { trial: "NCT99999999" } })).structuredContent,
    ).toMatchObject({ code: "unknown_trial" });
    const missing = "Breast cancer. Denies diabetes and cardiovascular disease.";
    const underAge = "A 12-year-old girl. " + missing;
    const unknown = await client.callTool({ name: "explain_trial", arguments: { note: missing, trial } });
    expect(unknown.structuredContent).toMatchObject({
      state: "needs_checking",
      demographics: expect.arrayContaining([
        { constraint: "minimum_age", value: "unknown", required: 18, reason: expect.any(String) },
      ]),
    });
    const checks = await client.callTool({
      name: "check_claims",
      arguments: { note: underAge, answer: "The patient is eligible for " + trial + "." },
    });
    expect(checks.structuredContent).toMatchObject({
      checks: [{ result: "contradicted", demographic: { constraint: "minimum_age", required: 18, value: "false" } }],
    });
    expect(counts()).toEqual(before);
  } finally {
    await client.close();
    await server.close();
    conn.close();
  }
});
