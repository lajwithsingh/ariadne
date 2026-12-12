/**
 * Builds the Ariadne graph and loads it into Relate.
 *
 *   (:Concept)-[:BROADER]->(:Concept)                 MeSH hierarchy
 *   (:Trial)-[:STUDIES]->(:Concept)                   the trial's conditions
 *   (:Trial)-[:REQUIRES]->(:Criterion {kind:'inc'})   inclusion lines
 *   (:Trial)-[:EXCLUDES]->(:Criterion {kind:'exc'})   exclusion lines
 *   (:Criterion)-[:ROOT]->(:Expr)-[:ARG]->(:Expr|Atom)
 *   (:Patient)-[:HAS {certainty, span}]->(:Concept)
 */
import type { MeshGraph } from "../core/mesh.js";
import {
  compiledRuleSchema,
  type CompiledRule,
  type Duration,
  type Expr,
  type PatientGraph,
} from "../core/contracts.js";
import { dateFromEpochDay, shiftCalendarDate, utcEpochDay } from "../core/temporal.js";
import type { PhraseDict } from "../core/text.js";
import type { Trial } from "../core/trials.js";
import type { QueryConnection, QueryParams } from "./connection.js";
import { schemaStatements } from "./schema.js";

/** A flat trial row with its resolved study concepts. */
export type TrialRow = {
  id: string;
  title: string;
  conditionsText: string;
  summary: string;
  eligibilityText: string;
  minAge: number | null;
  maxAge: number | null;
  sex: string;
  phase: string;
  status: string;
  studies: string[];
  interventionClasses?: string[];
};

/** Determine if an atom explicitly scopes its criterion to a different condition. */
export function isOtherCondition(span: string): boolean {
  return /\b(?:other|another)\b/i.test(span);
}

/** Project parsed trial metadata and its MeSH study targets. */
export function trialMetadata(
  t: Pick<
    Trial,
    | "id"
    | "title"
    | "officialTitle"
    | "summary"
    | "eligibilityText"
    | "conditions"
    | "conditionMesh"
    | "interventionMesh"
    | "interventions"
    | "minAge"
    | "maxAge"
    | "sex"
    | "phase"
    | "status"
  >,
  dict: PhraseDict,
  nameToUi: Map<string, string>,
  known: Set<string>,
  drugClasses: readonly MeshGraph["drugClasses"][number][] = [],
): TrialRow {
  const studies = new Set<string>();
  for (const h of t.conditionMesh) {
    const ui = nameToUi.get(h);
    if (ui && known.has(ui)) studies.add(ui);
  }
  for (const c of t.conditions) for (const m of dict.match(c)) for (const id of m.ids) studies.add(id);
  const drugs = new Set(t.interventionMesh.flatMap((name) => nameToUi.get(name) ?? []));
  for (const intervention of t.interventions)
    for (const match of dict.match(intervention)) for (const id of match.ids) drugs.add(id);
  const interventionClasses = [
    ...new Set(drugClasses.filter(({ from, to }) => drugs.has(from) || drugs.has(to)).map(({ to }) => to)),
  ].sort();

  return {
    id: t.id,
    title: t.title || t.officialTitle,
    conditionsText: t.conditions.join("; "),
    summary: t.summary.slice(0, 2000),
    eligibilityText: t.eligibilityText.slice(0, 8000),
    minAge: t.minAge,
    maxAge: t.maxAge,
    sex: t.sex,
    phase: t.phase,
    status: t.status,
    studies: [...studies],
    ...(interventionClasses.length && { interventionClasses }),
  };
}

/** Create constraints and indexes. Full-text indexes are skipped where the engine (WASM) does not need them. */
export function applySchema(conn: QueryConnection, opts: { fulltext?: boolean } = {}): void {
  for (const stmt of schemaStatements()) {
    if (opts.fulltext === false && /FULLTEXT/i.test(stmt)) continue;
    conn.query(stmt);
  }
}

function batches<T>(rows: T[], size: number, fn: (b: T[]) => void): void {
  for (let i = 0; i < rows.length; i += size) fn(rows.slice(i, i + size));
}

/** Load MeSH concepts and their hierarchy and classification relationships. */
export function loadConcepts(
  conn: QueryConnection,
  mesh: Pick<MeshGraph, "concepts" | "broader" | "drugClasses">,
): void {
  batches(mesh.concepts, 5000, (b) =>
    conn.query("UNWIND $rows AS r CREATE (:Concept {id: r.ui, name: r.name, trees: r.trees})", { rows: b }),
  );
  batches(mesh.broader, 5000, (b) =>
    conn.query("UNWIND $rows AS r MATCH (a:Concept {id: r.from}), (b:Concept {id: r.to}) CREATE (a)-[:BROADER]->(b)", {
      rows: b,
    }),
  );
  batches(mesh.drugClasses, 5000, (b) =>
    conn.query(
      "UNWIND $rows AS r MATCH (drug:Concept {id: r.from}), (class:Concept {id: r.to}) CREATE (drug)-[:IS_A_CLASS {source: r.source}]->(class)",
      { rows: b },
    ),
  );
}

/** Load registry metadata and study-concept edges in batches. */
export function loadTrials(conn: QueryConnection, rows: TrialRow[]): void {
  batches(rows, 500, (rows) =>
    conn.query(
      `UNWIND $rows AS r
     CREATE (t:Trial {id: r.id, title: r.title, conditionsText: r.conditionsText, summary: r.summary,
                      eligibilityText: r.eligibilityText, minAge: r.minAge, maxAge: r.maxAge, sex: r.sex,
                      phase: r.phase, status: r.status, interventionClasses: r.interventionClasses})
     WITH t, r UNWIND r.studies AS s
     MATCH (c:Concept {id: s}) CREATE (t)-[:STUDIES]->(c)`,
      { rows: rows.map((row) => ({ ...row, interventionClasses: row.interventionClasses ?? null })) },
    ),
  );
}

/** Load scoped patient evidence for the caller's temporary graph transaction. */
export function loadPatient(conn: QueryConnection, p: PatientGraph): void {
  conn.query("CREATE (:Patient {id: $id, age: $age, sex: $sex, refDate: $refDate})", {
    id: p.id,
    age: p.age ?? null,
    sex: p.sex ?? null,
    refDate: p.refDate,
  });
  conn.query(
    `UNWIND $rows AS r MATCH (p:Patient {id: $id}), (c:Concept {id: r.concept})
     CREATE (p)-[:HAS {certainty: r.certainty, span: r.span, atDays: r.atDays,
                       agoDays: r.agoDays, v: r.v, unit: r.unit}]->(c)`,
    {
      id: p.id,
      rows: p.facts.map(({ concept, certainty, span, when, value }) => ({
        concept,
        certainty,
        span,
        atDays: when?.at ? utcEpochDay(when.at) : null,
        agoDays: when?.agoDays ?? null,
        v: value?.v ?? null,
        unit: value?.unit ?? null,
      })),
    },
  );
}

function compiledRows(rules: readonly CompiledRule[]) {
  const expressions: { id: string; trial: string; op: Expr["op"] }[] = [];
  const atoms: ({ id: string; concept: string | null } & QueryParams)[] = [];
  const argumentsOf: { parent: string; child: string; i: number; leaf: boolean }[] = [];
  // Persist calendar units as well as the derived duration used for graph inspection.
  const durationDays = (duration: Duration | undefined) =>
    duration ? utcEpochDay(shiftCalendarDate(dateFromEpochDay(0), duration, 1).toISOString().slice(0, 10)) : null;
  function visit(expression: Expr, id: string, rule: CompiledRule): void {
    expressions.push({ id, trial: rule.trial, op: expression.op });
    if (expression.op === "ATOM") {
      const { atom } = expression;
      const atomId = `${id}/atom`;
      atoms.push({
        id: atomId,
        rule: rule.id,
        trial: rule.trial,
        kind: atom.kind,
        concept: atom.concept ?? null,
        span: atom.span,
        otherCondition: isOtherCondition(atom.span),
        cmp: atom.value?.cmp ?? null,
        v: atom.value?.v ?? null,
        v2: atom.value?.v2 ?? null,
        unit: atom.value?.unit ?? null,
        withinDays: durationDays(atom.window?.within),
        sinceDays: durationDays(atom.window?.since),
        withinN: atom.window?.within?.n ?? null,
        withinUnit: atom.window?.within?.unit ?? null,
        sinceN: atom.window?.since?.n ?? null,
        sinceUnit: atom.window?.since?.unit ?? null,
        qualifiers: atom.qualifier ?? null,
        unresolvedScope: atom.unresolvedScope ?? null,
      });
      argumentsOf.push({ parent: id, child: atomId, i: 0, leaf: true });
      return;
    }
    const children =
      expression.op === "NOT"
        ? [expression.arg]
        : expression.op === "EXCEPT"
          ? [expression.main, expression.unless]
          : expression.args;
    for (const [i, child] of children.entries()) {
      const childId = `${id}/${i}`;
      argumentsOf.push({ parent: id, child: childId, i, leaf: false });
      visit(child, childId, rule);
    }
  }
  const criteria = rules.map((rule) => {
    const root = `${rule.id}/root`;
    visit(rule.root, root, rule);
    return {
      id: rule.id,
      trial: rule.trial,
      root,
      text: rule.text,
      kind: rule.kind,
      compiler: rule.compiler,
      validator: rule.provenance.validator,
      model: rule.provenance.model ?? null,
      promptHash: rule.provenance.promptHash ?? null,
      date: rule.provenance.date ?? null,
    };
  });
  return { criteria, expressions, atoms, argumentsOf };
}

/**
 * Attach immutable compiled rules to loaded trials in the caller's write transaction.
 * A failed or interrupted load can be rolled back as one unit.
 */
export function loadCompiledRules(conn: QueryConnection, input: readonly CompiledRule[]): void {
  const rules = input.map((rule) => compiledRuleSchema.parse(rule));
  if (new Set(rules.map(({ id }) => id)).size !== rules.length) throw new Error("Duplicate compiled rule identity");
  batches(rules, 300, (batch) => {
    const { criteria, expressions, atoms, argumentsOf } = compiledRows(batch);
    const owners = conn.query(
      `UNWIND $rows AS r MATCH (t:Trial {id: r.trial})
       OPTIONAL MATCH (c:Criterion {id: r.id})-[:ROOT]->(root:Expr)
       RETURN count(t) AS trials, count(root) AS existing`,
      { rows: criteria },
    ).rows[0];
    if (owners?.trials !== criteria.length) throw new Error("Compiled rules refer to missing trials");
    if (owners.existing !== 0) throw new Error("Compiled rules already exist for a requested criterion");
    batches(expressions, 5000, (rows) =>
      conn.query("UNWIND $rows AS r CREATE (n:Expr {id: r.id, trial: r.trial, op: r.op})", { rows }),
    );
    batches(atoms, 5000, (rows) => {
      conn.query("UNWIND $rows AS r CREATE (a:Atom) SET a = r", { rows });
      const links = rows.filter(({ concept }) => concept !== null).map(({ id, concept }) => ({ id, concept }));
      const written = conn.query(
        `UNWIND $rows AS r MATCH (a:Atom {id: r.id}), (c:Concept {id: r.concept})
         CREATE (a)-[:CONCEPT]->(c) RETURN count(*) AS linked`,
        { rows: links },
      ).rows[0]?.linked;
      if (written !== links.length) throw new Error("Compiled rule atoms refer to missing MeSH concepts");
    });
    for (const leaf of [false, true]) {
      batches(
        argumentsOf.filter((row) => row.leaf === leaf),
        5000,
        (rows) =>
          conn.query(
            `UNWIND $rows AS r MATCH (e:Expr {id: r.parent}), (n:${leaf ? "Atom" : "Expr"} {id: r.child})
           CREATE (e)-[:ARG {i: r.i}]->(n)`,
            { rows },
          ),
      );
    }
    conn.query(
      `UNWIND $rows AS r MATCH (t:Trial {id: r.trial}), (e:Expr {id: r.root})
       MERGE (c:Criterion {id: r.id})
       SET c.text = r.text, c.kind = r.kind, c.compiler = r.compiler, c.validator = r.validator,
           c.model = r.model, c.promptHash = r.promptHash, c.date = r.date
       FOREACH (_ IN CASE WHEN r.kind = 'exc' THEN [1] ELSE [] END | MERGE (t)-[:EXCLUDES]->(c))
       FOREACH (_ IN CASE WHEN r.kind = 'inc' THEN [1] ELSE [] END | MERGE (t)-[:REQUIRES]->(c))
       CREATE (c)-[:ROOT]->(e)`,
      { rows: criteria },
    );
  });
}
