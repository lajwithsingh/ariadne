/**
 * Graph evidence for one patient against a set of candidate trials. Every
 * feature comes from a Cypher query over the Relate store, and every hit
 * carries the path that produced it, so the app can show why.
 */
import { z } from "zod";
import { candidateCypher } from "./cypher.js";
import {
  atomSchema,
  compiledRuleSchema,
  factSchema,
  patientGraphSchema,
  type Atom,
  type CompiledRule,
  type Expr,
  type Verdict,
} from "../core/contracts.js";
import { expressionAtoms } from "../core/compiler/deterministic.js";
import { studyScore } from "../core/rank.js";
import { evaluateTrial, type AtomCandidate, type EvaluationOptions } from "../core/evaluator/evaluate.js";
import { dateFromEpochDay } from "../core/temporal.js";
import type { QueryConnection, QueryParams } from "./connection.js";
import { isOtherCondition } from "./load.js";

const rows = (conn: QueryConnection, q: string, params: QueryParams) => conn.query(q, params).rows;
const asserted = "h.certainty = 'present'";
const studiesUp = `
    MATCH (p:Patient {id: $pid})-[h:HAS]->(c:Concept) WHERE ${asserted}
    MATCH path = (c)-[:BROADER*0..2]->(s:Concept)<-[:STUDIES]-(t:Trial) WHERE t.id IN $pool
    RETURN t.id AS trial, s.id AS studied, c.id AS patientConcept, min(size(nodes(path)) - 2) AS steps`;
const studiesDown = `
    MATCH (p:Patient {id: $pid})-[h:HAS]->(c:Concept) WHERE ${asserted}
    MATCH path = (s:Concept)-[:BROADER*1..2]->(c) WHERE EXISTS { MATCH (s)<-[:STUDIES]-(:Trial) }
    MATCH (s)<-[:STUDIES]-(t:Trial) WHERE t.id IN $pool
    RETURN t.id AS trial, s.id AS studied, c.id AS patientConcept, -min(size(nodes(path)) - 1) AS steps`;

const studyEvidenceRow = z.object({ trial: z.string(), steps: z.number() });

/** Read the strongest positive study-condition match per candidate trial from Relate. */
export function studyRelevance(conn: QueryConnection, pid: string, pool: readonly string[]): Map<string, number> {
  const params = { pid, pool: [...pool] };
  const scores = new Map<string, number>();
  for (const query of [studiesUp, studiesDown]) {
    for (const row of rows(conn, query, params)) {
      const { trial, steps } = studyEvidenceRow.parse(row);
      scores.set(trial, Math.max(scores.get(trial) ?? 0, studyScore(steps)));
    }
  }
  return scores;
}

const compiledRoots = `
  MATCH (t:Trial)-[:REQUIRES|EXCLUDES]->(cr:Criterion)-[:ROOT]->(root:Expr)
  WHERE t.id IN $pool
  RETURN t.id AS trial, properties(cr) AS criterion, root.id AS root`;
const compiledArguments = `
  MATCH (node:Expr)-[edge:ARG]->(child)
  WHERE node.trial IN $pool
  RETURN node.id AS id, node.op AS op, child.id AS child, edge.i AS position`;
const storedAtoms = `
  MATCH (a:Atom) WHERE a.trial IN $pool
  OPTIONAL MATCH (a)-[:CONCEPT]->(c:Concept)
  RETURN properties(a) AS atom, c.id AS concept`;
const studyMatches = `
  MATCH (:Patient {id: $pid})-[:HAS]->(c:Concept)-[:BROADER*0..3]->(:Concept)<-[:STUDIES]-(t:Trial)
  WHERE t.id IN $pool
  RETURN t.id AS trial, c.id AS concept
  UNION
  MATCH (:Patient {id: $pid})-[:HAS]->(c:Concept)<-[:BROADER*1..3]-(:Concept)<-[:STUDIES]-(t:Trial)
  WHERE t.id IN $pool
  RETURN t.id AS trial, c.id AS concept`;

const ruleMetadata = compiledRuleSchema.omit({ root: true });
const propertyMap = z.record(z.string(), z.unknown());
const rootRow = z.object({
  trial: z.string(),
  criterion: propertyMap,
  root: z.string(),
});
const argumentRow = z.object({ id: z.string(), op: z.string(), child: z.string(), position: z.number().int() });
const atomRow = z.object({ atom: propertyMap, concept: z.string().nullable() });
const patientRow = patientGraphSchema.pick({ refDate: true, age: true, sex: true });
const candidateRow = z.object({
  target: z.string(),
  concept: z.string(),
  fact: propertyMap,
  path: z.array(z.string()).min(1),
  viaClass: z.boolean(),
});
const studyRow = z.object({ trial: z.string(), concept: z.string() });

function readAtom(node: Record<string, unknown>): Atom {
  return atomSchema.parse({
    kind: node.kind,
    concept: node.concept ?? undefined,
    span: node.span,
    qualifier: node.qualifiers ?? undefined,
    unresolvedScope: node.unresolvedScope ?? undefined,
    value: node.cmp == null ? undefined : { cmp: node.cmp, v: node.v, v2: node.v2 ?? undefined, unit: node.unit },
    window:
      node.withinN == null && node.sinceN == null
        ? undefined
        : {
            within: node.withinN == null ? undefined : { n: node.withinN, unit: node.withinUnit },
            since: node.sinceN == null ? undefined : { n: node.sinceN, unit: node.sinceUnit },
          },
  });
}

function decodeRules(conn: QueryConnection, pool: string[]) {
  const roots = rows(conn, compiledRoots, { pool }).map((row) => rootRow.parse(row));
  const operations = new Map<string, string>();
  const children = new Map<string, Map<number, string>>();
  const atoms = new Map<string, Atom>();
  const targets = new Set<string>();
  const guarded = new Set<Atom>();
  for (const raw of rows(conn, compiledArguments, { pool })) {
    const { id, op, child, position } = argumentRow.parse(raw);
    operations.set(id, op);
    const links = children.get(id) ?? new Map<number, string>();
    if (links.has(position) && links.get(position) !== child)
      throw new Error("Duplicate argument position in compiled rule");
    links.set(position, child);
    children.set(id, links);
  }
  for (const raw of rows(conn, storedAtoms, { pool })) {
    const { atom: props, concept } = atomRow.parse(raw);
    const id = z.string().parse(props.id);
    if (atoms.has(id)) throw new Error("A compiled atom has more than one concept");
    const atom = readAtom({ ...props, concept });
    atoms.set(id, atom);
    if (atom.concept) targets.add(atom.concept);
    if (props.otherCondition === true) guarded.add(atom);
  }
  function expression(id: string, route = new Set<string>()): Expr {
    const op = operations.get(id);
    if (!op || route.has(id)) throw new Error("Invalid graph topology in compiled rule");
    const parts = [...(children.get(id) ?? [])].sort(([a], [b]) => a - b).map(([, part]) => part);
    if (op === "ATOM" && parts.length === 1) {
      const atom = atoms.get(parts[0]);
      if (!atom) throw new Error("Missing atom in compiled rule");
      return { op: "ATOM", atom };
    }
    route.add(id);
    try {
      const args = parts.map((part) => expression(part, route));
      if ((op === "AND" || op === "OR") && args.length) return { op, args };
      if (op === "NOT" && args.length === 1) return { op: "NOT", arg: args[0] };
      if (op === "EXCEPT" && args.length === 2) return { op: "EXCEPT", main: args[0], unless: args[1] };
      throw new Error("Invalid operation or argument count in compiled rule");
    } finally {
      route.delete(id);
    }
  }
  const byTrial = new Map<string, CompiledRule[]>();
  for (const { root, criterion, trial } of roots) {
    const rule = ruleMetadata.parse({
      trial,
      id: criterion.id,
      kind: criterion.kind,
      text: criterion.text,
      compiler: criterion.compiler,
      provenance: {
        validator: criterion.validator,
        model: criterion.model ?? undefined,
        promptHash: criterion.promptHash ?? undefined,
        date: criterion.date ?? undefined,
      },
    });
    const list = byTrial.get(trial) ?? [];
    list.push({ ...rule, root: expression(root) });
    byTrial.set(trial, list);
  }
  return { byTrial, targets, guarded };
}

type CompiledPool = ReturnType<typeof decodeRules>;

/** Recover compiled criteria from an existing registry graph. */
export function storedCompiledRules(conn: QueryConnection, pool: readonly string[]): CompiledRule[] {
  return [...decodeRules(conn, [...pool]).byTrial.values()].flat();
}

function readPoolEvidence(
  conn: QueryConnection,
  pid: string,
  pool: readonly string[],
  { targets, guarded }: CompiledPool,
) {
  const patient = rows(conn, "MATCH (p:Patient {id: $pid}) RETURN p.age AS age, p.sex AS sex, p.refDate AS refDate", {
    pid,
  })[0];
  if (!patient) throw new Error("Patient graph is not loaded");
  const context = patientRow.parse({
    age: patient.age ?? undefined,
    sex: patient.sex ?? undefined,
    refDate: patient.refDate,
  });
  const candidates = new Map<string, AtomCandidate[]>();
  if (targets.size) {
    for (const raw of rows(conn, candidateCypher, { pid, targets: [...targets] })) {
      const { target, concept, fact, path, viaClass } = candidateRow.parse(raw);
      const candidate = {
        fact: factSchema.parse({
          concept,
          certainty: fact.certainty,
          span: fact.span,
          when:
            fact.atDays == null && fact.agoDays == null
              ? undefined
              : {
                  at:
                    typeof fact.atDays === "number"
                      ? dateFromEpochDay(fact.atDays).toISOString().slice(0, 10)
                      : undefined,
                  agoDays: fact.agoDays ?? undefined,
                },
          value: fact.v == null ? undefined : { v: fact.v, unit: fact.unit },
        }),
        path,
        viaClass,
      };
      const found = candidates.get(target) ?? [];
      found.push(candidate);
      candidates.set(target, found);
    }
  }
  for (const list of candidates.values())
    list.sort((a, b) => a.path.length - b.path.length || a.path.join().localeCompare(b.path.join()));
  const onStudy = new Map<string, Set<string>>();
  if (guarded.size && candidates.size) {
    for (const raw of rows(conn, studyMatches, { pid, pool: [...pool] })) {
      const { trial, concept } = studyRow.parse(raw);
      const concepts = onStudy.get(trial) ?? new Set<string>();
      concepts.add(concept);
      onStudy.set(trial, concepts);
    }
  }
  return { context, candidates, onStudy };
}

/** Feature restrictions applied to the same graph evidence across ablations. */
export interface EvidenceOptions extends EvaluationOptions {
  exactConcept?: boolean;
  noDrugClasses?: boolean;
}

function verdictsFromEvidence(
  pool: readonly string[],
  { byTrial, guarded }: CompiledPool,
  { context, candidates, onStudy }: ReturnType<typeof readPoolEvidence>,
  options: EvidenceOptions = {},
): Verdict[] {
  return pool.map((trial) =>
    evaluateTrial(
      trial,
      byTrial.get(trial) ?? [],
      context,
      (_, atom) => {
        if (!atom.concept) return [];
        const facts = candidates.get(atom.concept) ?? [];
        const ownConditions = guarded.has(atom) ? onStudy.get(trial) : undefined;
        return facts.filter(
          ({ fact, path, viaClass }) =>
            !(
              ownConditions?.has(fact.concept) ||
              (options.exactConcept && path.length > 1) ||
              (options.noDrugClasses && viaClass)
            ),
        );
      },
      options,
    ),
  );
}

/** Index precompiled registry rules for a pool while sharing the native graph evidence path. */
export function prepareRegistryTrials(
  conn: QueryConnection,
  pool: readonly string[],
  byTrial: ReadonlyMap<string, CompiledRule[]>,
) {
  const targets = new Set<string>();
  const guarded = new Set<Atom>();
  const selected = new Map<string, CompiledRule[]>();
  for (const trial of pool) {
    const rules = byTrial.get(trial) ?? [];
    selected.set(trial, rules);
    for (const rule of rules) {
      for (const { atom } of expressionAtoms(rule.root)) {
        if (atom.concept) targets.add(atom.concept);
        if (isOtherCondition(atom.span)) guarded.add(atom);
      }
    }
  }
  const compiled: CompiledPool = { byTrial: selected, targets, guarded };
  return (pid: string) => {
    const evidence = readPoolEvidence(conn, pid, pool, compiled);
    return (options?: EvidenceOptions) => verdictsFromEvidence(pool, compiled, evidence, options);
  };
}

/** Prepare immutable rule trees once, then read fresh evidence for every patient evaluation. */
export function prepareStoredTrials(
  conn: QueryConnection,
  pool: readonly string[],
): (pid: string, options?: EvidenceOptions) => Verdict[] {
  if (!pool.length) return () => [];
  const ordered = [...pool];
  const compiled = decodeRules(conn, [...new Set(ordered)]);
  return (pid, options) =>
    verdictsFromEvidence(ordered, compiled, readPoolEvidence(conn, pid, ordered, compiled), options);
}

/** Read the current compiled rule paths and evidence from Relate for one patient. */
export function evaluateStoredTrials(conn: QueryConnection, pid: string, pool: readonly string[]): Verdict[] {
  return prepareStoredTrials(conn, pool)(pid);
}
