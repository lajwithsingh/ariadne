/** Map Chia brat annotations to the measurable subset of Ariadne's rule model. */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { readZip } from "../../tools/zip.mjs";
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import { findMeasurement } from "../core/compiler/patterns.js";
import type { Atom, Expr } from "../core/contracts.js";
import type { MeshGraph } from "../core/mesh.js";
import { matchScores } from "../core/metrics.js";

type Span = [start: number, end: number];
type Connective = "AND" | "OR";
type Modifier = "value" | "window" | "qualifier" | "negation";
type Tree = string | { op: Connective | "NOT"; args: Tree[] };

interface Entity {
  label: string;
  spans: Span[];
}

interface Relation {
  label: string;
  args: string[];
}

interface Projection {
  entities: Set<string>;
  relations: Set<string>;
  tree: Tree | null;
}

const kinds = new Map<string, Atom["kind"]>([
  ["Condition", "condition"],
  ["Drug", "drug"],
  ["Procedure", "procedure"],
  ["Measurement", "measurement"],
  ["Observation", "observation"],
  ["Device", "observation"],
]);
const modifiers = new Map<string, Modifier>([
  ["Has_value", "value"],
  ["Has_temporal", "window"],
  ["Has_qualifier", "qualifier"],
  ["Has_negation", "negation"],
]);

const key = (kind: Atom["kind"], spans: Span[]) =>
  `${kind}:${spans.map(([start, end]) => `${start}-${end}`).join(";")}`;
const serialize = (tree: Tree) => JSON.stringify(tree);
const termTree = (entity: string, properties: Iterable<Modifier>) => {
  const flags = new Set(properties);
  const negative = flags.delete("negation");
  const leaf = `${entity}/${[...flags].sort().join(",")}`;
  return negative ? { op: "NOT" as const, args: [leaf] } : leaf;
};

function combine(op: Connective, args: Tree[]): Tree {
  return {
    op,
    args: args
      .flatMap((arg) => (typeof arg !== "string" && arg.op === op ? arg.args : [arg]))
      .sort((a, b) => (serialize(a) < serialize(b) ? -1 : Number(serialize(a) > serialize(b)))),
  };
}

function edge(op: Connective, a: string, b: string): string {
  return `${op}:${a < b ? `${a}>${b}` : `${b}>${a}`}`;
}

function parseBrat(text: string, annotations: string) {
  const entities = new Map<string, Entity>();
  const relations: Relation[] = [];
  let dropped = 0;
  for (const line of annotations.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [id, spec, surface] = line.split("\t");
    const label = spec?.match(/^\S+/)?.[0];
    if (!id || !label) continue;
    if (id.startsWith("T")) {
      const spans = spec
        .slice(label.length)
        .trim()
        .split(";")
        .map((pair): Span => {
          const bounds = /^(\d+)\s+(\d+)$/.exec(pair);
          if (!bounds) return [-1, -1];
          const start = Number(bounds[1]);
          const end = Number(bounds[2]);
          return [start, end - (text[end - 1] === "\r" ? 1 : 0)];
        });
      if (
        spans.some(([a, b]) => a < 0 || b <= a || b > text.length) ||
        spans.map(([a, b]) => text.slice(a, b)).join(" ") !== surface
      ) {
        dropped++;
      } else entities.set(id, { label, spans });
    } else if (id.startsWith("R") || id === "*") {
      const args = spec
        .slice(label.length)
        .trim()
        .split(/\s+/)
        .map((ref) => ref.split(":").at(-1) ?? "");
      if (args.length >= 2) relations.push({ label, args });
    }
  }
  return { entities, relations, dropped };
}

function projectGold(
  entities: ReadonlyMap<string, Entity>,
  relations: readonly Relation[],
  offset: number,
): Projection {
  const mapped = new Map<string, string>();
  for (const [id, entity] of entities) {
    const kind = kinds.get(entity.label);
    if (kind)
      mapped.set(
        id,
        key(
          kind,
          entity.spans.map(([a, b]) => [a - offset, b - offset]),
        ),
      );
  }
  const features = new Map<string, Set<Modifier>>();
  const links: [Connective, string, string][] = [];
  const projected = new Set<string>();
  let unsupported = false;
  for (const { label, args } of relations) {
    const from = mapped.get(args[0]);
    if (label === "AND" || label === "OR") {
      const nodes = args.flatMap((id) => {
        const entity = mapped.get(id);
        return entity ? [entity] : [];
      });
      for (let a = 0; a < nodes.length; a++)
        for (let b = a + 1; b < nodes.length; b++) {
          if (nodes[a] === nodes[b]) continue;
          links.push([label, nodes[a], nodes[b]]);
          projected.add(edge(label, nodes[a], nodes[b]));
        }
      if (nodes.length && nodes.length !== args.length) unsupported = true;
    } else if (from) {
      const flag = modifiers.get(label);
      if (flag && entities.has(args[1])) {
        const attached = features.get(from) ?? new Set<Modifier>();
        attached.add(flag);
        features.set(from, attached);
        projected.add(`${flag}:${from}`);
      } else unsupported = true;
    }
  }

  const anchors = new Set(mapped.values());
  const leaves = [...anchors].map((entity) => termTree(entity, features.get(entity) ?? []));
  let tree: Tree | null = null;
  if (!unsupported && leaves.length === 1) tree = leaves[0];
  if (!unsupported && leaves.length > 1 && new Set(links.map(([op]) => op)).size === 1) {
    const visited = new Set([links[0][1]]);
    let previousSize = 0;
    while (previousSize !== visited.size) {
      previousSize = visited.size;
      for (const [, a, b] of links) {
        if (visited.has(a)) visited.add(b);
        if (visited.has(b)) visited.add(a);
      }
    }
    if (visited.size === anchors.size) tree = combine(links[0][0], leaves);
  }
  return { entities: anchors, relations: projected, tree };
}

/** Parse the source and project supported Chia labels criterion by criterion. */
export function parseChiaDocument(
  text: string,
  annotations: string,
): {
  rows: { text: string; gold: Projection }[];
  dropped: number;
} {
  const { entities, relations, dropped } = parseBrat(text, annotations);
  const rows = [...text.matchAll(/[^\r\n]+/g)]
    .filter(([line]) => line.trim())
    .map((line) => {
      const start = line.index;
      const end = start + line[0].length;
      const inside = new Map([...entities].filter(([, { spans }]) => spans.every(([a, b]) => a >= start && b <= end)));
      return { text: line[0], gold: projectGold(inside, relations, start) };
    });
  return { rows, dropped };
}

/** Project an Ariadne rule onto the same entity, relation and tree signatures. */
export function projectCompiledRule(text: string, root: Expr, dict: MeshGraph["dict"]): Projection {
  const entities = new Set<string>();
  const relations = new Set<string>();
  let cursor = 0;
  const walk = (expr: Expr, negate: boolean): { tree: Tree; anchors: string[] } => {
    if (expr.op === "ATOM") {
      const { atom } = expr;
      const next = text.indexOf(atom.span, cursor);
      const start = next === -1 ? text.indexOf(atom.span) : next;
      if (start < 0) throw new Error("Cannot align a compiled Chia span with its criterion");
      cursor = start + atom.span.length;
      const mention = atom.kind === "measurement" ? findMeasurement(atom.span) : undefined;
      const hit = atom.concept && dict.match(atom.span).find(({ ids }) => ids.includes(atom.concept ?? ""));
      const span: Span = mention
        ? [start + mention.end - mention.mention.length, start + mention.end]
        : hit
          ? [start + hit.start, start + hit.end]
          : [start, cursor];
      const anchor = key(atom.kind, [span]);
      const flags: Modifier[] = [];
      if (atom.value) flags.push("value");
      if (atom.window) flags.push("window");
      if (atom.qualifier?.length) flags.push("qualifier");
      for (const flag of flags) relations.add(`${flag}:${anchor}`);
      if (negate) relations.add(`negation:${anchor}`);
      entities.add(anchor);
      return { tree: termTree(anchor, flags), anchors: [anchor] };
    }
    if (expr.op === "NOT") {
      const child = walk(expr.arg, !negate);
      return { tree: { op: "NOT", args: [child.tree] }, anchors: child.anchors };
    }
    const op = expr.op === "EXCEPT" ? "AND" : expr.op;
    const children =
      expr.op === "EXCEPT"
        ? [walk(expr.main, negate), walk({ op: "NOT", arg: expr.unless }, negate)]
        : expr.args.map((arg) => walk(arg, negate));
    for (let a = 0; a < children.length; a++)
      for (let b = a + 1; b < children.length; b++) {
        for (const left of children[a].anchors)
          for (const right of children[b].anchors) relations.add(edge(op, left, right));
      }
    return {
      tree: combine(
        op,
        children.map((child) => child.tree),
      ),
      anchors: children.flatMap((child) => child.anchors),
    };
  };
  return { entities, relations, tree: walk(root, false).tree };
}

function missingEntityCause(signature: string, text: string, dict: MeshGraph["dict"]): string {
  const intervals = signature.slice(signature.indexOf(":") + 1).split(";");
  if (intervals.length > 1) return "discontinuous span";
  const [start, end] = intervals[0].split("-").map(Number);
  const span = text.slice(start, end);
  const hits = dict.match(span);
  if (findMeasurement(span)) return "named measurement omitted or misanchored";
  if (hits.some(({ ids }) => ids.length > 1)) return "ambiguous dictionary alias";
  if (hits.length) return "dictionary hit omitted or misanchored";
  return /\b[A-Z]{2,5}\b/.test(span) ? "abbreviation without dictionary hit" : "no dictionary hit";
}

/** Score deterministic rules against the Chia Without Scope ZIP without unpacking it to disk. */
export function scoreChiaArchive(
  path: string,
  mesh: MeshGraph,
  compile = createDeterministicCompiler(mesh),
  includeTrial: (id: string) => boolean = () => true,
) {
  const entries = new Map(
    [...readZip(readFileSync(path), (name) => /NCT\d{8}_(?:inc|exc)\.(?:txt|ann)$/.test(name))].map(
      ({ name, data }) => [basename(name), data.toString("utf8")],
    ),
  );
  if (entries.size === 0) throw new Error("The Chia archive has no registry annotation files");
  const counts = {
    entities: { correct: 0, predicted: 0, expected: 0 },
    relations: { correct: 0, predicted: 0, expected: 0 },
  };
  const misses = new Map<string, number>();
  const miss = (cause: string) => misses.set(cause, (misses.get(cause) ?? 0) + 1);
  let criteria = 0;
  let documents = 0;
  let droppedAnnotations = 0;
  let comparableTrees = 0;
  let exactTrees = 0;
  for (const [name, annotations] of entries) {
    const parts = /^(NCT\d{8})_(inc|exc)\.ann$/.exec(name);
    if (!parts || !includeTrial(parts[1])) continue;
    const raw = entries.get(name.replace(/\.ann$/, ".txt"));
    if (raw === undefined) throw new Error(`Missing Chia text paired with ${name}`);
    const kind = parts[2] === "inc" ? "inc" : "exc";
    const parsed = parseChiaDocument(raw, annotations);
    const rules = compile({ id: parts[1], criteria: parsed.rows.map(({ text }) => ({ kind, text })) });
    documents++;
    droppedAnnotations += parsed.dropped;
    for (const [i, rule] of rules.entries()) {
      criteria++;
      const { gold } = parsed.rows[i];
      const predicted = projectCompiledRule(rule.text, rule.root, mesh.dict);
      for (const dimension of ["entities", "relations"] as const) {
        counts[dimension].expected += gold[dimension].size;
        counts[dimension].predicted += predicted[dimension].size;
        for (const signature of predicted[dimension]) if (gold[dimension].has(signature)) counts[dimension].correct++;
      }
      for (const signature of gold.entities)
        if (!predicted.entities.has(signature)) miss(missingEntityCause(signature, rule.text, mesh.dict));
      for (const signature of gold.relations) {
        if (predicted.relations.has(signature)) continue;
        const type = signature.split(":")[0];
        miss(
          type === "AND" || type === "OR"
            ? "Boolean edge omitted or misanchored"
            : `${type} relation omitted or misanchored`,
        );
      }
      if (gold.tree !== null && predicted.tree !== null) {
        comparableTrees++;
        if (serialize(gold.tree) === serialize(predicted.tree)) exactTrees++;
      }
    }
  }
  if (!criteria || !comparableTrees) throw new Error("The Chia archive has no comparable rules");
  const score = ({ correct, predicted, expected }: typeof counts.entities) => ({
    correct,
    predicted,
    expected,
    ...matchScores(correct, predicted, expected),
  });
  return {
    documents,
    criteria,
    droppedAnnotations,
    entities: score(counts.entities),
    relations: score(counts.relations),
    comparableTrees,
    exactTrees,
    exactTreeMatch: exactTrees / comparableTrees,
    exactTreeMatchOverAll: exactTrees / criteria,
    missesBySignal: Object.fromEntries([...misses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  };
}
