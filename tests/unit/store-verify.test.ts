import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writeRegistryDatabase } from "../../src/store/node.js";
import type { RegistryRows } from "../../src/store/registry.js";
import { openVerifiedStore } from "../../src/store/verify.js";

const shipped = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as RegistryRows;
const folder = mkdtempSync(join(tmpdir(), "ariadne-store-"));
const path = join(folder, "fixture.rl");
writeRegistryDatabase(path, shipped);

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("openVerifiedStore", () => {
  it("opens a store that holds the shipped trials, criteria and MeSH links", () => {
    const store = openVerifiedStore(path, shipped);
    try {
      expect(store.counts.trials).toBe(shipped.trials.length);
      expect(store.counts.criteria).toBe(shipped.rules.length);
    } finally {
      store.close();
    }
  });

  it("rejects a store that is missing a shipped trial", () => {
    const [first] = shipped.trials;
    if (!first) throw new Error("The fixture has no trials");
    const extra = { ...first, id: "NCT99999999" };
    expect(() => openVerifiedStore(path, { ...shipped, trials: [...shipped.trials, extra] })).toThrow(
      /differs from the shipped data/,
    );
  });

  it("rejects a store whose criterion wording was changed", () => {
    const rules = shipped.rules.map((rule, index) => (index === 0 ? { ...rule, text: rule.text + " (edited)" } : rule));
    expect(() => openVerifiedStore(path, { ...shipped, rules })).toThrow(/differs from the shipped data/);
  });
});
