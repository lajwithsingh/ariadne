import { expect, test } from "vitest";
import type { Atom, CompiledRule, Expr, PatientGraph } from "../src/core/contracts.js";
import type { MeshGraph } from "../src/core/mesh.js";
import { routesToTrials } from "../src/core/route.js";
import {
  applySchema,
  loadCompiledRules,
  loadConcepts,
  loadPatient,
  loadTrials,
  type TrialRow,
} from "../src/store/load.js";
import { openNodeConnection } from "../src/store/node.js";
import { evaluateStoredTrials, prepareRegistryTrials, prepareStoredTrials } from "../src/store/queries.js";

const registry = ["NCT00000001", "NCT00000002", "NCT00000003", "NCT00000004"];
const catalog: Pick<MeshGraph, "concepts" | "broader" | "drugClasses"> = {
  concepts: [
    ["mi", "Myocardial infarction"],
    ["cardiac", "Heart disease"],
    ["stent", "Stent"],
    ["compound", "Synthetic medicine"],
    ["class", "Synthetic therapeutic class"],
    ["lab", "Synthetic lab result"],
  ].map(([ui, name]) => ({ ui, name, trees: [] })),
  broader: [{ from: "mi", to: "cardiac" }],
  drugClasses: [{ from: "compound", to: "class", source: "PA" }],
};
const patient: PatientGraph = {
  id: "synthetic",
  age: 48,
  sex: "female",
  refDate: "2021-04-27",
  facts: [
    { concept: "mi", certainty: "past", span: "Synthetic past infarction", when: { at: "2019-04-27" } },
    { concept: "compound", certainty: "present", span: "Synthetic medication" },
    {
      concept: "lab",
      certainty: "present",
      span: "Synthetic assay",
      value: { v: 85, unit: "mg/L" },
      when: { agoDays: 2 },
    },
  ],
};
const atom = (kind: Atom["kind"], span: string, concept?: string, props?: Partial<Atom>): Expr => ({
  op: "ATOM",
  atom: { kind, span, concept, ...props },
});
const compile = (trial: string, index: number, kind: "inc" | "exc", root: Expr): CompiledRule => ({
  id: `${trial}#${index}`,
  trial,
  kind,
  root,
  text: "Synthetic registry criterion",
  compiler: "deterministic",
  provenance: { validator: "pass" },
});
const rules: CompiledRule[] = [
  compile(registry[0], 1, "inc", {
    op: "AND",
    args: [
      atom("condition", "Heart disease", "cardiac"),
      atom("age", "Age at least 21 years", undefined, { value: { cmp: ">=", v: 21, unit: "year" } }),
    ],
  }),
  compile(registry[0], 2, "exc", {
    op: "EXCEPT",
    main: atom("condition", "Infarction within six months", "mi", { window: { within: { n: 6, unit: "month" } } }),
    unless: atom("procedure", "Stent", "stent"),
  }),
  compile(registry[1], 1, "exc", atom("condition", "Other heart disease", "cardiac")),
  compile(registry[2], 1, "exc", atom("drug", "Synthetic therapeutic class", "class")),
  compile(
    registry[3],
    1,
    "inc",
    atom("measurement", "At most 9 mg/dL", "lab", {
      value: { cmp: "<=", v: 9, unit: "mg/dL" },
      window: { within: { n: 7, unit: "day" }, since: { n: 1, unit: "day" } },
    }),
  ),
];

test("verifies a wait and two shared measurement routes in rolled-back Relate transactions", () => {
  const conn = seededStore();
  try {
    const waitRule = compile(
      registry[0],
      4,
      "inc",
      atom("condition", "At least three years since infarction", "mi", {
        window: { since: { n: 3, unit: "year" } },
      }),
    );
    const testRule = (trial: string) =>
      compile(
        trial,
        4,
        "inc",
        atom("measurement", "Assay above 3 mg/L", "lab", {
          value: { cmp: ">", v: 3, unit: "mg/L" },
        }),
      );
    const selected = [waitRule, testRule(registry[1]), testRule(registry[2])];
    const plan = prepareRegistryTrials(
      conn,
      registry.slice(0, 3),
      new Map(selected.map((rule) => [rule.trial, [rule]])),
    );
    const record = { ...patient, facts: patient.facts.filter(({ concept }) => concept !== "lab") };
    const evaluate = (proposed: PatientGraph) => {
      conn.begin();
      try {
        loadPatient(conn, proposed);
        return plan(proposed.id)();
      } finally {
        conn.rollback();
      }
    };
    const cases = new Map<string, PatientGraph>();
    const initial = evaluate(record);
    const kinds = new Map(selected.map(({ id, kind }) => [id, kind]));
    expect(
      routesToTrials(
        record,
        initial,
        (id) => {
          const unchanged = initial.find(({ trial }) => trial === id);
          if (!unchanged) throw new Error("Missing fixture verdict");
          return unchanged;
        },
        kinds,
      ),
    ).toEqual([]);
    const routes = routesToTrials(
      record,
      initial,
      (id, proposed) => {
        const verdict = evaluate(proposed).find(({ trial }) => trial === id);
        if (!verdict) throw new Error("Missing fixture verdict");
        if (verdict.state === "eligible") cases.set(id, proposed);
        return verdict;
      },
      kinds,
    );
    expect(routes.map(({ steps, opens }) => ({ kinds: steps.map(({ kind }) => kind), opens }))).toEqual([
      { kinds: ["wait"], opens: [registry[0]] },
      { kinds: ["test"], opens: [registry[1], registry[2]] },
    ]);
    expect(routes[0].steps[0].until).toBe("2022-04-27");
    for (const { opens } of routes) {
      for (const id of opens) {
        const proposed = cases.get(id);
        if (!proposed) throw new Error("Unverified fixture route");
        expect(proposed.facts.slice(0, record.facts.length)).toEqual(record.facts);
        expect(evaluate(proposed).find(({ trial }) => trial === id)?.state).toBe("eligible");
      }
    }
    expect(Number(conn.query("MATCH (p:Patient) RETURN count(p) AS total").rows[0]?.total)).toBe(0);
  } finally {
    conn.close();
  }
});

test("searches past the displayed proof to find a safe alternative in the stored rule", () => {
  const conn = seededStore();
  try {
    const alternative = compile(registry[0], 4, "inc", {
      op: "OR",
      args: [
        atom("age", "Age at least 21 years", undefined, { value: { cmp: ">=", v: 21, unit: "year" } }),
        atom("procedure", "Stent", "stent"),
      ],
    });
    const prepare = prepareRegistryTrials(conn, [registry[0]], new Map([[registry[0], [alternative]]]));
    const record = { ...patient, age: undefined, facts: [] };
    const evaluate = (proposed: PatientGraph, routeEvidence: boolean) => {
      conn.begin();
      try {
        loadPatient(conn, proposed);
        return prepare(proposed.id)({ routeEvidence })[0];
      } finally {
        conn.rollback();
      }
    };
    const display = evaluate(record, false);
    expect(display.rules[0].proof.atom.kind).toBe("age");
    expect(display.rules[0]).not.toHaveProperty("alternatives");
    const kinds = new Map([[alternative.id, alternative.kind]]);
    const search = (proposed: PatientGraph) =>
      routesToTrials(proposed, [evaluate(proposed, true)], (_, hypothetical) => evaluate(hypothetical, true), kinds);
    expect(search(record)).toMatchObject([
      { opens: [registry[0]], steps: [{ kind: "question", atom: { concept: "stent" } }] },
    ]);
    expect(search({ ...record, facts: [{ concept: "stent", certainty: "absent", span: "No stent" }] })).toEqual([]);
    expect(Number(conn.query("MATCH (p:Patient) RETURN count(p) AS total").rows[0]?.total)).toBe(0);
  } finally {
    conn.close();
  }
});

function seededStore() {
  const conn = openNodeConnection();
  applySchema(conn);
  applySchema(conn);
  loadConcepts(conn, catalog);
  const makeTrial = (id: string): TrialRow => ({
    id,
    title: "Synthetic registry entry",
    summary: "",
    conditionsText: "",
    eligibilityText: "",
    minAge: null,
    maxAge: null,
    sex: "all",
    phase: "",
    status: "",
    studies: id === registry[1] ? ["mi"] : [],
  });
  loadTrials(conn, registry.map(makeTrial));
  conn.begin();
  try {
    loadCompiledRules(conn, rules);
    conn.commit();
  } catch (error) {
    conn.rollback();
    conn.close();
    throw error;
  }
  return conn;
}

test("stored expression order, windows, values, drug classes and study guards drive decisions with proofs", () => {
  const conn = seededStore();
  const counts = () => ({
    nodes: conn.query("MATCH (n) RETURN count(n) AS n").rows[0]?.n,
    edges: conn.query("MATCH ()-[r]->() RETURN count(r) AS n").rows[0]?.n,
  });
  const before = counts();
  try {
    conn.begin();
    try {
      loadPatient(conn, patient);
      const result = evaluateStoredTrials(conn, patient.id, registry);
      expect(result.map(({ state }) => state)).toEqual(["eligible", "needs_checking", "ruled_out", "eligible"]);
      expect(result[0].rules.find(({ rule }) => rule.endsWith("#2"))).toMatchObject({
        value: "false",
        proof: { fact: { when: { at: "2019-04-27" } }, path: ["Myocardial infarction"] },
      });
      expect(result[0].rules.find(({ rule }) => rule.endsWith("#1"))?.proof.path).toEqual([
        "Myocardial infarction",
        "Heart disease",
      ]);
      expect(result[2].rules[0].proof.path).toEqual(["Synthetic medicine", "Synthetic therapeutic class"]);
      expect(result[3].rules[0].proof.fact).toMatchObject({
        value: { v: 85, unit: "mg/L" },
        when: { agoDays: 2 },
      });
      expect(evaluateStoredTrials(conn, patient.id, [])).toEqual([]);
      expect(counts().nodes).not.toBe(before.nodes);
    } finally {
      conn.rollback();
    }
    expect(counts()).toEqual(before);
    expect(() => evaluateStoredTrials(conn, patient.id, registry)).toThrow("not loaded");
  } finally {
    conn.close();
  }
});

test("compiled rule writes reject duplicates and missing foreign identities as an atomic transaction", () => {
  const conn = seededStore();
  try {
    const count = () => conn.query("MATCH (e:Expr) RETURN count(e) AS n").rows[0]?.n;
    const before = count();
    for (const [batch, message] of [
      [[rules[0], rules[0]], "Duplicate"],
      [[rules[0]], "already exist"],
      [[compile("NCT99999999", 1, "inc", atom("condition", "Missing", "missing"))], "missing trials"],
      [[compile(registry[0], 999, "inc", atom("condition", "Missing", "missing"))], "missing MeSH"],
    ] as const) {
      conn.begin();
      try {
        expect(() => loadCompiledRules(conn, batch)).toThrow(message);
      } finally {
        conn.rollback();
      }
      expect(count()).toBe(before);
    }
  } finally {
    conn.close();
  }
});

test("reads an atom concept from its graph edge and observes transactional changes", () => {
  const conn = seededStore();
  try {
    conn.begin();
    try {
      loadPatient(conn, patient);
      const id = rules[3].id + "/root/atom";
      expect(evaluateStoredTrials(conn, patient.id, [registry[2]])[0].state).toBe("ruled_out");
      conn.query(
        `MATCH (a:Atom {id: $id})-[edge:CONCEPT]->(:Concept)
         DELETE edge WITH a MATCH (other:Concept {id: 'stent'}) CREATE (a)-[:CONCEPT]->(other)`,
        { id },
      );
      const result = evaluateStoredTrials(conn, patient.id, [registry[2], registry[2]]);
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        state: "needs_checking",
        rules: [{ proof: { atom: { concept: "stent" } } }],
      });
      expect(result[0]).toEqual(result[1]);
    } finally {
      conn.rollback();
    }
    expect(
      conn.query("MATCH (a:Atom {id:$id})-[:CONCEPT]->(c) RETURN c.id AS concept", { id: rules[3].id + "/root/atom" })
        .rows,
    ).toEqual([{ concept: "class" }]);
  } finally {
    conn.close();
  }
});

test("a prepared pool keeps only its rules and reads fresh evidence after rollback", () => {
  const conn = seededStore();
  try {
    const evaluate = prepareStoredTrials(conn, [registry[2]]);
    for (const facts of [patient.facts, []]) {
      conn.begin();
      try {
        loadPatient(conn, { ...patient, facts });
        expect(evaluate(patient.id)[0].state).toBe(facts.length ? "ruled_out" : "needs_checking");
      } finally {
        conn.rollback();
      }
      expect(() => evaluate(patient.id)).toThrow("not loaded");
    }
  } finally {
    conn.close();
  }
});

test("uses the stored candidate paths unchanged across benchmark ablations", () => {
  const conn = seededStore();
  const catalog = new Map(registry.map((trial) => [trial, rules.filter((rule) => rule.trial === trial)]));
  const read = prepareRegistryTrials(conn, registry, catalog);
  try {
    conn.begin();
    try {
      loadPatient(conn, patient);
      const evaluate = read(patient.id);
      expect(evaluate()).toEqual(evaluateStoredTrials(conn, patient.id, registry));
      expect(evaluate({ exactConcept: true }).map(({ state }) => state)).toEqual([
        "needs_checking",
        "needs_checking",
        "needs_checking",
        "eligible",
      ]);
      expect(evaluate({ noDrugClasses: true })[2].state).toBe("needs_checking");
      expect(evaluate({ ignoreWindows: true })[0].rules[1].value).toBe("unknown");
      expect(evaluate({ unknownAsTrue: true })[1].state).toBe("ruled_out");
    } finally {
      conn.rollback();
    }
  } finally {
    conn.close();
  }
});
