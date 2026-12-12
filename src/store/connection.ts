/** The query surface shared by the Node and browser stores. */
type QueryValue = null | boolean | number | string | QueryValue[] | { [key: string]: QueryValue };

/** JSON parameters accepted by both Relate drivers. */
export type QueryParams = Record<string, QueryValue>;

/** Execute Cypher synchronously and return materialized row values. */
export interface QueryConnection {
  query(cypher: string, params?: QueryParams): { rows: Record<string, unknown>[] };
}
