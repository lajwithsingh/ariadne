/** Open the native Relate store. */
import { existsSync } from "node:fs";
import { Database, type Connection } from "@relate/relate";
import { z } from "zod";
import type { QueryConnection } from "./connection.js";
import { loadRegistry, type RegistryRows } from "./registry.js";

/** The only node labels permitted in registry transfers and release databases. */
export const registryLabels = ["Concept", "Trial", "Criterion", "Expr", "Atom"];
const registryRelationships = ["STUDIES", "REQUIRES", "EXCLUDES", "ROOT", "ARG", "CONCEPT", "BROADER", "IS_A_CLASS"];

/** Reject patient or other non-registry graph content before reading or transferring registry rows. */
export function assertRegistryOnly(conn: QueryConnection): void {
  const privateNodes = conn.query(
    "MATCH (n) WHERE size(labels(n)) <> 1 OR any(label IN labels(n) WHERE NOT label IN $labels) RETURN count(n) AS count",
    { labels: registryLabels },
  ).rows[0];
  const privateEdges = conn.query("MATCH ()-[r]->() WHERE NOT type(r) IN $types RETURN count(r) AS count", {
    types: registryRelationships,
  }).rows[0];
  if (privateNodes?.count !== 0 || privateEdges?.count !== 0)
    throw new Error("Registry database contains non-public graph content");
}

/** Open a native Relate connection to a directory or an in-memory store. */
export function openNodeConnection(path = ":memory:"): Connection {
  return Database.open(path).connect();
}

/** Cypher that finds trials studying a MeSH heading or any of its descendants. */
export const conditionTrialsCypher =
  "MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..]->(:Concept {name:$condition}) RETURN DISTINCT t.id AS id";

/** List the native registry slice studying a MeSH heading or any of its descendants. */
export function registryConditionTrials(conn: Connection, condition: string): Set<string> {
  const { rows } = conn.query(conditionTrialsCypher, { condition });
  return new Set(rows.map(({ id }) => z.string().parse(id)));
}

/** Write a new registry database and reject any content outside its public graph. */
export function writeRegistryDatabase(path: string, registry: RegistryRows): void {
  if (existsSync(path)) throw new Error("Choose a fresh path for the registry database");
  const db = Database.open(path);
  const conn = db.connect();
  try {
    loadRegistry(conn, conn, registry);
    assertRegistryOnly(conn);
  } finally {
    conn.close();
    db.close();
  }
}
