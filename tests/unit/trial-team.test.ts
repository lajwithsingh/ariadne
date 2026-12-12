import { expect, test } from "vitest";
import { trialPeers } from "../../src/core/peers.js";
import type { CompiledRule, Fact } from "../../src/core/contracts.js";
import { scoreTrialCohort } from "../../src/store/cohort.js";
import { openNodeConnection } from "../../src/store/node.js";
import { loadRegistry, type RegistryRows } from "../../src/store/registry.js";

const trial = {
  id: "NCT00000001",
  title: "Fixture",
  studies: ["base"],
  interventionClasses: ["drug"],
  conditionsText: "",
  summary: "",
  eligibilityText: "",
  minAge: null,
  maxAge: null,
  sex: "all",
  phase: "",
  status: "",
};
const rule = (concept: string, kind: "inc" | "exc", id = trial.id): CompiledRule => ({
  id: id + "#" + concept,
  trial: id,
  text: concept,
  kind,
  compiler: "deterministic",
  provenance: { validator: "pass" },
  root: { op: "ATOM", atom: { kind: "condition", concept, span: concept } },
});
const rows: RegistryRows = {
  concepts: ["base", "eligible", "wide", "child", "other", "drug"].map((id) => [id, id, []]),
  trials: [trial],
  rules: [rule("eligible", "inc"), rule("wide", "exc"), rule("other", "exc")],
  broader: [["child", "wide"]],
  drugClasses: [],
};

test("counts only otherwise eligible patients and rolls back the narrower comparison", () => {
  const caseOf = (facts: [string, Fact["certainty"]][]) => () => ({
    id: "fixture-note",
    refDate: "2021-04-27",
    facts: facts.map(([concept, certainty]) => ({ concept, certainty, span: concept })),
  });
  const conn = openNodeConnection();
  try {
    loadRegistry(conn, conn, rows);
    const counts = () => conn.query("MATCH (n) RETURN count(n) AS count").rows;
    const before = counts();
    const result = scoreTrialCohort(
      conn,
      conn,
      trial,
      rows.rules,
      [
        caseOf([
          ["eligible", "present"],
          ["wide", "present"],
          ["child", "absent"],
          ["other", "absent"],
        ]),
        caseOf([
          ["eligible", "present"],
          ["child", "present"],
          ["other", "absent"],
        ]),
        caseOf([
          ["eligible", "present"],
          ["wide", "present"],
          ["other", "present"],
        ]),
      ],
      [{ from: "child", to: "wide" }],
      { rule: trial.id + "#wide", child: "child" },
    );
    expect(result.before).toBe(0);
    expect(result.comparison).toBe(1);
    expect(result.costs.map(({ cost }) => cost)).toEqual([2, 0]);
    expect(result.costs.map(({ matched }) => matched)).toEqual([3, 1]);
    expect(result.narrowedMatches).toBe(1);
    expect(result.outcomes.map(({ state, narrowedState }) => [state, narrowedState])).toEqual([
      ["ruled_out", "eligible"],
      ["ruled_out", "ruled_out"],
      ["ruled_out", "ruled_out"],
    ]);
    const restricted = scoreTrialCohort(
      conn,
      conn,
      { ...trial, minAge: 18, sex: "female" },
      rows.rules,
      [
        caseOf([
          ["eligible", "present"],
          ["wide", "absent"],
          ["other", "absent"],
        ]),
        () => ({ ...caseOf([["eligible", "present"]])(), age: 12 }),
      ],
      [],
    );
    expect(restricted.before).toBe(0);
    expect(restricted.outcomes).toMatchObject([
      { state: "needs_checking", demographic: { constraint: "minimum_age", value: "unknown" } },
      { state: "ruled_out", demographic: { constraint: "minimum_age", value: "false", required: 18 } },
    ]);
    expect(counts()).toEqual(before);
    expect(conn.query("MATCH ()-[edge:HAS]->() RETURN count(edge) AS count").rows[0]?.count).toBe(0);
    expect(() =>
      scoreTrialCohort(conn, conn, trial, rows.rules, [], [], { rule: trial.id + "#wide", child: "unrelated" }),
    ).toThrow("direct MeSH child");
  } finally {
    conn.close();
  }
});

test("peers share a class and condition ancestry in both directions", () => {
  const peer = { ...trial, id: "NCT00000002", studies: ["child"] };
  const unrelated = { ...peer, id: "NCT00000003", interventionClasses: ["different"] };
  const differentStudy = { ...trial, id: "NCT00000004", studies: ["unknown"] };
  const graph = [
    { from: "base", to: "wide" },
    { from: "child", to: "wide" },
  ];
  const rules = [...rows.rules, rule("eligible", "inc", peer.id)];
  const candidates = [trial, peer, unrelated, differentStudy];
  expect(trialPeers(trial, candidates, graph, rules)).toEqual([
    { id: peer.id, title: peer.title, sharedClasses: ["drug"], shared: 1, onlySelected: 2, onlyPeer: 0 },
  ]);
  expect(trialPeers(peer, candidates, graph, rules)).toEqual([
    { id: trial.id, title: trial.title, sharedClasses: ["drug"], shared: 1, onlySelected: 0, onlyPeer: 2 },
  ]);
});
