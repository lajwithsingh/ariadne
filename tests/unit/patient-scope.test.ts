import { expect, test } from "vitest";
import {
  assertionFrame,
  concernsRelative,
  isAdministered,
  isLaboratory,
  isPlanned,
  isSusceptibility,
} from "../../src/core/patient-scope.js";

test("keeps the plan header and future predicates apart from past treatment", () => {
  expect(isPlanned(assertionFrame("", "."), true)).toBe(true);
  expect(isPlanned(assertionFrame("She previously received ", "."), false)).toBe(false);
  expect(isPlanned(assertionFrame("It will be started for ", "."), false)).toBe(true);
  expect(isPlanned(assertionFrame("She reports ", " will be administered."), false)).toBe(true);
});

test("keeps susceptibility and lab cues separate from therapy administration", () => {
  const culture = assertionFrame("The isolate was resistant to ", ".");
  expect(isSusceptibility(culture)).toBe(true);
  expect(isAdministered(culture)).toBe(false);
  expect(isSusceptibility(assertionFrame("", " sensitivity testing"))).toBe(true);
  expect(isLaboratory(assertionFrame("A serum ", "."))).toBe(true);
  expect(isLaboratory(assertionFrame("", " concentration was documented."))).toBe(true);
  const administered = assertionFrame("The patient was treated with ", ".");
  expect(isAdministered(administered)).toBe(true);
  expect(isSusceptibility(administered)).toBe(false);
  expect(isLaboratory(administered)).toBe(false);
});

test("recognizes the owner of an event and keeps the patient's fear in scope", () => {
  expect(concernsRelative("Following the ", "hospitalization", " of their partner", false)).toBe(true);
  expect(concernsRelative("Significant ", "fear", " of his father", false)).toBe(false);
  expect(concernsRelative("Her mother improved and the patient reported ", "fear", ".", false)).toBe(false);
});
