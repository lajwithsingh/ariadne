/** Open a Relate store read-only and confirm that its graph matches a registry slice. */
import { Database } from "@relate/relate";
import { assertRegistryOnly } from "./node.js";
import { diffRegistryTrials, readRegistry, type RegistryRows } from "./registry.js";

/** Row counts of a registry graph. */
export interface RegistryCounts {
  trials: number;
  criteria: number;
  concepts: number;
  broader: number;
}

const counts = (rows: RegistryRows): RegistryCounts => ({
  trials: rows.trials.length,
  criteria: rows.rules.length,
  concepts: rows.concepts.length,
  broader: rows.broader.length,
});

/** Open the store read-only. Throws unless it holds the same trials, criteria and MeSH links as `shipped`. */
export function openVerifiedStore(path: string, shipped: RegistryRows) {
  const db = Database.open(path, { readOnly: true });
  const conn = db.connect();
  const close = () => {
    conn.close();
    db.close();
  };
  try {
    assertRegistryOnly(conn);
    const stored = readRegistry(conn);
    const difference = diffRegistryTrials(shipped, stored);
    const expected = counts(shipped);
    const actual = counts(stored);
    if (JSON.stringify(expected) !== JSON.stringify(actual) || Object.values(difference).some((ids) => ids.length))
      throw new Error(`The store differs from the shipped data: ${JSON.stringify({ expected, actual, difference })}`);
    return { conn, counts: actual, close };
  } catch (error) {
    close();
    throw error;
  }
}
