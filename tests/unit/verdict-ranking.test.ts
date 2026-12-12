import { expect, test } from "vitest";
import type { Verdict } from "../../src/core/contracts.js";
import { registryDemographics, withRegistryDemographics } from "../../src/core/demographics.js";
import { demographicMismatch, rank } from "../../src/core/rank.js";

test("accepts inclusive registry age endpoints and rejects age or sex conflicts", () => {
  const trial = { minAge: 18, maxAge: 65, sex: "female" };
  expect(demographicMismatch({ age: 18, sex: "female" }, trial)).toBe(false);
  expect(demographicMismatch({ age: 65, sex: "female" }, trial)).toBe(false);
  expect(demographicMismatch({ age: 17, sex: "female" }, trial)).toBe(true);
  expect(demographicMismatch({ age: 66, sex: "female" }, trial)).toBe(true);
  expect(demographicMismatch({ age: 40, sex: "male" }, trial)).toBe(true);
  expect(demographicMismatch({ age: 40, sex: "female" }, { ...trial, sex: "male" })).toBe(true);
  expect(demographicMismatch({}, trial)).toBe(false);
});

test("keeps each missing registry requirement unknown and each age bound inclusive", () => {
  const trial = { minAge: 18, maxAge: 65, sex: "female" };
  const eligible: Verdict = { trial: "NCT00000001", state: "eligible", rules: [] };
  const checks = registryDemographics({}, trial);
  expect(checks).toMatchObject([
    { constraint: "minimum_age", required: 18, value: "unknown" },
    { constraint: "maximum_age", required: 65, value: "unknown" },
    { constraint: "sex", required: "female", value: "unknown" },
  ]);
  expect(withRegistryDemographics(eligible, checks).state).toBe("needs_checking");
  for (const age of [18, 65]) {
    expect(withRegistryDemographics(eligible, registryDemographics({ age, sex: "female" }, trial)).state).toBe(
      "eligible",
    );
    expect(withRegistryDemographics(eligible, registryDemographics({ age }, trial)).state).toBe("needs_checking");
  }
  expect(withRegistryDemographics(eligible, registryDemographics({ age: 66 }, trial))).toMatchObject({
    state: "ruled_out",
    demographics: expect.arrayContaining([
      {
        constraint: "maximum_age",
        value: "false",
        required: 65,
        reason: expect.stringContaining("maximum age of 65 years"),
      },
    ]),
  });
  expect(withRegistryDemographics({ ...eligible, state: "ruled_out" }, checks).state).toBe("ruled_out");
  expect(withRegistryDemographics(eligible, registryDemographics({}, { minAge: null, maxAge: null, sex: "all" }))).toBe(
    eligible,
  );
});

test("tolerates open-ended bounds and explicitly demotes a demographic mismatch", () => {
  const general = { minAge: null, maxAge: null, sex: "all" };
  expect(demographicMismatch({ age: 70, sex: "male" }, general)).toBe(false);
  expect(demographicMismatch({ age: 17 }, { ...general, minAge: 18 })).toBe(true);
  expect(demographicMismatch({ age: 66 }, { ...general, maxAge: 65 })).toBe(true);
  const ordered = rank(
    ["conflict", "eligible", "possible"],
    new Map([
      ["conflict", 12],
      ["possible", 6],
    ]),
    {
      demographicMismatches: new Set(["conflict"]),
      verdicts: new Map([
        ["conflict", verdict("eligible")],
        ["eligible", verdict("eligible")],
      ]),
      study: new Map([["possible", 0.25]]),
      studyWeight: 2,
    },
  );
  expect(ordered).toEqual([
    { trial: "eligible", score: 0, keyword: 0, state: "eligible", unknowns: 0 },
    { trial: "possible", score: 1, keyword: 0.5, state: undefined, unknowns: 0 },
    { trial: "conflict", score: 1, keyword: 1, state: "ruled_out", unknowns: 0 },
  ]);
});

function verdict(state: Verdict["state"], unknowns = 0) {
  return { state, unknowns };
}

test("eligibility precedes topical relevance, which precedes the unknown count", () => {
  const pool = ["excluded", "eligible", "a-many", "z-few", "topical"];
  const keyword = new Map([
    ["excluded", 100],
    ["eligible", 1],
    ["z-few", 10],
    ["a-many", 10],
    ["topical", 20],
  ]);
  const verdicts = new Map([
    ["excluded", verdict("ruled_out")],
    ["eligible", verdict("eligible")],
    ["z-few", verdict("needs_checking", 1)],
    ["a-many", verdict("needs_checking", 2)],
    ["topical", verdict("needs_checking", 3)],
  ]);
  expect(rank(pool, keyword, { verdicts }).map(({ trial }) => trial)).toEqual([
    "eligible",
    "topical",
    "z-few",
    "a-many",
    "excluded",
  ]);
});

test("uses deterministic order for ties and supports a keyword baseline", () => {
  expect(rank(["z", "b", "a"], new Map([["z", 1]])).map(({ trial }) => trial)).toEqual(["z", "a", "b"]);
});
