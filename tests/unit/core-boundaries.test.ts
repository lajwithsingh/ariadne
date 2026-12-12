import { expect, test } from "vitest";
import { demographicMismatch, studyScore } from "../../src/core/rank.js";
import { mentionTime, parseDuration, shiftCalendarDate } from "../../src/core/temporal.js";
import { isNegated, PhraseDict, stem } from "../../src/core/text.js";
import { parseTrialXml, splitCriteria, trialSearchText } from "../../src/core/trials.js";

test("ignores invalid calendar expressions and prefers the closest supported date", () => {
  const ref = new Date("2021-04-27T00:00:00Z");
  expect(parseDuration("-2", "months")).toBeUndefined();
  expect(parseDuration("one", "quarter")).toBeUndefined();
  expect(shiftCalendarDate(ref, { n: 1.5, unit: "week" }, 1).toISOString()).toBe("2021-05-08T00:00:00.000Z");
  const note = "2 years ago in 2019 then 1 day ago fever after an invalid date 2021-02-31.";
  const start = note.indexOf("fever");
  expect(mentionTime(note, { start, end: start + 5 }, ref)).toEqual({ at: "2021-04-26", agoDays: 1 });
  expect(mentionTime("5000 years ago", { start: 0, end: 14 }, ref)).toBeUndefined();
});

test("converts hierarchy steps and checks only known demographic limits", () => {
  expect([studyScore(0), studyScore(2), studyScore(6), studyScore(-1), studyScore(-5)]).toEqual([
    1, 0.6, 0, 0.44999999999999996, 0,
  ]);
  const trial = { minAge: 18, maxAge: 65, sex: "female" };
  expect(demographicMismatch({ age: 17, sex: "female" }, trial)).toBe(true);
  expect(demographicMismatch({ age: 66 }, trial)).toBe(true);
  expect(demographicMismatch({ age: 65, sex: "female" }, trial)).toBe(false);
  expect(demographicMismatch({ sex: "male" }, trial)).toBe(true);
  expect(demographicMismatch({}, trial)).toBe(false);
  expect(demographicMismatch({ age: 80, sex: "male" }, { minAge: null, maxAge: null, sex: "all" })).toBe(false);
});

test("reads legacy XML sections, arrays and demographics with missing-field defaults", () => {
  expect(parseTrialXml("<unrelated/>")).toBeNull();
  expect(splitCriteria("   ")).toEqual([]);
  const trial = parseTrialXml(`<clinical_study>
    <id_info><nct_id>NCT00000001</nct_id></id_info><brief_title>Study title</brief_title>
    <brief_summary><textblock>Summary</textblock></brief_summary>
    <condition>First condition</condition><condition>Second condition</condition>
    <keyword>Term</keyword><intervention><intervention_name>Treatment</intervention_name></intervention>
    <intervention><intervention_type>Drug</intervention_type></intervention>
    <condition_browse><mesh_term>First descriptor</mesh_term></condition_browse>
    <intervention_browse><mesh_term>Drug descriptor</mesh_term></intervention_browse>
    <eligibility><gender>Female</gender><minimum_age>18 Years</minimum_age>
      <healthy_volunteers>Accepts Healthy Volunteers</healthy_volunteers>
      <criteria><textblock>Inclusion criteria: Current diagnosis&#x0D;
      * Confirmed by a specialist\n\nExclusion criteria:\n 1. Prior treatment</textblock></criteria>
    </eligibility>
  </clinical_study>`);
  if (!trial) throw new Error("The legacy trial fixture did not parse");
  expect(trial).toMatchObject({
    id: "NCT00000001",
    sex: "female",
    minAge: 18,
    maxAge: null,
    healthyVolunteers: true,
    interventions: ["Treatment"],
    conditionMesh: ["First descriptor"],
    interventionMesh: ["Drug descriptor"],
    criteria: [
      { kind: "inc", text: "Current diagnosis" },
      { kind: "inc", text: "Confirmed by a specialist" },
      { kind: "exc", text: "Prior treatment" },
    ],
  });
  expect(trialSearchText(trial)).toContain("First condition. Second condition");
  expect(parseTrialXml("<clinical_study><eligibility><gender>Male</gender></eligibility></clinical_study>")?.sex).toBe(
    "male",
  );
});

test("the dictionary falls back to an allowed shorter match and keeps source offsets", () => {
  const dictionary = new PhraseDict();
  dictionary.add("??", "invalid");
  dictionary.add("stroke", "short");
  dictionary.add("stroke unit", "long");
  expect(dictionary.match(" Stroke unit", new Set(["short"]))).toEqual([
    { term: "stroke", ids: ["short"], start: 1, end: 7, tokenIndex: 0, tokenEnd: 0 },
  ]);
  expect(stem("abscesses")).toBe("abscess");
  expect(isNegated("", 0, 0)).toBe(false);
  expect(isNegated("No seizures; fever reported", 2, 2)).toBe(false);
  expect(isNegated("Fever was ruled out", 0, 0)).toBe(true);
  expect(isNegated("Fever, rash was ruled out", 0, 0)).toBe(false);
});
