/** Open the in-memory Relate browser store. */
import init, { RelateDb } from "@relate/relate-wasm";
import type { QueryConnection, QueryParams } from "./connection.js";

/** Initialize WASM and expose its database and synchronous query interface. */
export async function openWasmStore(): Promise<{ db: RelateDb; conn: QueryConnection }> {
  await init();
  const db = new RelateDb();
  return {
    db,
    conn: {
      query(cypher: string, params?: QueryParams) {
        const envelope = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null)) as
          { rows: Record<string, unknown>[]; error?: undefined } | { error: string };
        if (envelope.error) throw new Error(envelope.error);
        if (!("rows" in envelope)) throw new Error("Relate WASM returned no query rows");
        return { rows: envelope.rows };
      },
    },
  };
}
