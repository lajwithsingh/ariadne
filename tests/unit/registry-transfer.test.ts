import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "@relate/relate";
import { expect, test } from "vitest";
import {
  assertRegistryOnly,
  openNodeConnection,
  registryConditionTrials,
  writeRegistryDatabase,
} from "../../src/store/node.js";
import { diffRegistryTrials, readRegistry, registryCaptureSchema } from "../../src/store/registry.js";
import type { DemoSeed } from "../../src/web/engine.js";

test("registry diff identifies additions, changes and trials outside the pull", () => {
  const seed = JSON.parse(readFileSync(new URL("../../web/data/demo.json", import.meta.url), "utf8")) as DemoSeed;
  const [a, b, c, d] = seed.trials;
  const replacement = "NCT99999999";
  const baseline = registryCaptureSchema.parse({
    version: 1,
    condition: "Neoplasms",
    trials: seed.trials,
    rules: seed.rules,
  });
  const current = registryCaptureSchema.parse({
    ...baseline,
    trials: [{ ...a, status: "Completed" }, b, { ...c, id: replacement }],
    rules: baseline.rules
      .filter(({ trial }) => trial !== c.id && trial !== d.id)
      .map((rule) => (rule.trial === b.id ? { ...rule, text: "Updated public criterion" } : rule)),
  });
  expect(diffRegistryTrials(baseline, current)).toEqual({
    added: [replacement],
    changed: [a.id, b.id].sort(),
    outsideSlice: [c.id, d.id],
  });
  expect(() => diffRegistryTrials(baseline, { ...current, condition: "Cardiovascular Diseases" })).toThrow(
    "same MeSH condition",
  );
  expect(registryCaptureSchema.safeParse({ ...current, rules: baseline.rules }).success).toBe(false);
});

test("rejects private relationships even when both endpoints have public labels", () => {
  const conn = openNodeConnection();
  try {
    conn.query("CREATE (:Trial {id:'NCT00000001'})-[:HAS]->(:Concept {id:'D001943'})");
    expect(() => assertRegistryOnly(conn)).toThrow("non-public graph content");
  } finally {
    conn.close();
  }
});
test("registry projection round-trips rule IDs and excludes synthetic patient inputs", { timeout: 15_000 }, () => {
  const fixture = JSON.parse(readFileSync(new URL("../../web/data/demo.json", import.meta.url), "utf8")) as DemoSeed;
  const folder = mkdtempSync(join(tmpdir(), "ariadne-registry-"));
  const path = join(folder, "fixture.rl");
  try {
    writeRegistryDatabase(path, fixture);
    expect(() => writeRegistryDatabase(path, fixture)).toThrow("Choose a fresh path");
    const db = Database.open(path, { readOnly: true });
    const conn = db.connect();
    try {
      const labels = conn.query("MATCH (node) UNWIND labels(node) AS label RETURN DISTINCT label ORDER BY label").rows;
      expect(labels.map(({ label }) => label)).toEqual(["Atom", "Concept", "Criterion", "Expr", "Trial"]);
      expect(conn.query("MATCH ()-[edge:HAS]->() RETURN count(edge) AS count").rows[0]?.count).toBe(0);
      const restored = readRegistry(conn);
      expect(restored.trials.map(({ id }) => id).sort()).toEqual(fixture.trials.map(({ id }) => id).sort());
      expect(restored.rules.map(({ id }) => id).sort()).toEqual(fixture.rules.map(({ id }) => id).sort());
      expect(restored.concepts).toHaveLength(fixture.concepts.length);
      const breastTrials = new Set(
        fixture.trials.filter(({ studies }) => studies.includes("D001943")).map(({ id }) => id),
      );
      expect(breastTrials.size).toBeGreaterThan(0);
      expect(registryConditionTrials(conn, "Breast Neoplasms")).toEqual(breastTrials);
      expect(registryConditionTrials(conn, "Neoplasms")).toEqual(breastTrials);
      expect(registryConditionTrials(conn, "Unregistered heading")).toEqual(new Set());
    } finally {
      conn.close();
      db.close();
    }
  } finally {
    if (existsSync(path)) unlinkSync(path);
    rmdirSync(folder);
  }
});
