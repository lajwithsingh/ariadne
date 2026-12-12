import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Database } from "@relate/relate";
import { describe, expect, it } from "vitest";
import {
  applySchema,
  loadConcepts,
  loadPatient,
  loadTrials,
  trialMetadata,
  loadCompiledRules,
} from "../src/store/load.js";
import { evaluateStoredTrials, studyRelevance } from "../src/store/queries.js";
import { buildMeshGraph, parseAsciiMesh } from "../src/core/mesh.js";
import { parseTopics, readPatientGraph } from "../src/core/patient.js";
import { demographicMismatch, rank } from "../src/core/rank.js";
import { createDeterministicCompiler } from "../src/core/compiler/deterministic.js";
import { parseTrialXml } from "../src/core/trials.js";

const dir = join(import.meta.dirname, "fixtures");
const descriptors = parseAsciiMesh(readFileSync(join(dir, "mesh-mini.bin"), "latin1"));
const mesh = buildMeshGraph(descriptors);
const nameToUi = new Map(descriptors.map((d) => [d.name, d.ui]));
const known = new Set(mesh.concepts.map((c) => c.ui));
const trials = readdirSync(dir)
  .filter((f) => f.endsWith(".xml") && f.startsWith("NCT"))
  .map((f) => {
    const trial = parseTrialXml(readFileSync(join(dir, f), "utf8"));
    assert(trial, `Invalid XML fixture: ${f}`);
    return trial;
  });
const [topic] = parseTopics(readFileSync(join(dir, "topics.xml"), "utf8"));
assert(topic, "Missing topic fixture");
const patient = readPatientGraph("P1", topic.text, "2021-04-27", mesh);

function store() {
  const conn = Database.open(":memory:").connect();
  applySchema(conn);
  loadConcepts(conn, mesh);
  loadTrials(
    conn,
    trials.map((t) => trialMetadata(t, mesh.dict, nameToUi, known)),
  );
  conn.begin();
  loadCompiledRules(conn, trials.flatMap(createDeterministicCompiler(mesh)));
  conn.commit();
  loadPatient(conn, patient);
  return conn;
}

describe("reading", () => {
  it("keeps only patient-describing MeSH branches", () => {
    expect(known.has("D014930")).toBe(false); // Women (M branch)
    expect(known.has("D009203")).toBe(true);
  });

  it("reads age, sex, asserted, denied and family facts from a note", () => {
    expect(patient.age).toBe(62);
    expect(patient.sex).toBe("female");
    const by = new Map(patient.facts.map((m) => [m.concept, m]));
    expect(by.get("D009203")?.certainty).toBe("present"); // heart attack / MI
    expect(by.get("D001943")?.certainty).toBe("present"); // breast cancer
    expect(by.get("D003920")?.certainty).toBe("absent"); // denies diabetes
  });

  it("splits eligibility text into inclusion and exclusion lines", () => {
    const t = trials.find((x) => x.id === "NCT00000001");
    assert(t);
    expect(t.criteria.map((c) => c.kind)).toEqual(["inc", "exc", "exc"]);
    expect(t.minAge).toBe(18);
    expect(t.maxAge).toBe(75);
    expect(t.sex).toBe("female");
  });
});

describe("graph evidence", () => {
  const conn = store();
  const pool = trials.map((trial) => trial.id);
  const verdicts = evaluateStoredTrials(conn, patient.id, pool);

  it("finds an exclusion through the MeSH hierarchy with the named path", () => {
    const hit = verdicts
      .find((v) => v.trial === "NCT00000001")
      ?.rules.find((r) => r.proof.path?.includes("Cardiovascular Diseases"));
    expect(hit?.proof.path).toEqual([
      "Myocardial Infarction",
      "Myocardial Ischemia",
      "Heart Diseases",
      "Cardiovascular Diseases",
    ]);
  });

  it("uses study relevance and relegates known demographic mismatches", () => {
    const study = studyRelevance(conn, patient.id, pool);
    expect(study.get("NCT00000001")).toBeGreaterThan(0);
    const demographicMismatches = new Set(
      trials.filter((trial) => demographicMismatch(patient, trial)).map(({ id }) => id),
    );
    const baseline = new Map(pool.map((id) => [id, 1]));
    const ranked = rank(pool, baseline, { study, studyWeight: 1, demographicMismatches });
    expect(ranked.at(-1)?.trial).toBe("NCT00000003");
  });
});
