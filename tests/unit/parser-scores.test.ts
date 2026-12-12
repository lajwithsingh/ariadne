import { expect, test } from "vitest";
import { parseFieldScores } from "../../src/bench/parser.js";

test("canonicalizes values and windows independently of object order and matches overlap once", () => {
  const result = parseFieldScores([
    {
      text: "Documented glucose >= 10 mg/dL within 6 months.",
      expected: [
        {
          span: "glucose >= 10 mg/dL within 6 months",
          concept: "D123",
          value: { cmp: ">=", v: 10, unit: "mg/dL" },
          window: { within: { n: 6, unit: "month" } },
        },
      ],
      predicted: [
        { span: "glucose >= 10 mg/dL", concept: "D123", value: { unit: "mg/dl", v: 10, cmp: ">=" } },
        { span: "glucose >= 10 mg/dL within 6 months", concept: "D123", window: { within: { unit: "month", n: 6 } } },
      ],
    },
  ]);
  expect(result.concept.strict).toMatchObject({ correct: 1, expected: 1, predicted: 2 });
  expect(result.concept.overlap).toMatchObject({ correct: 1, expected: 1, predicted: 2 });
  expect(result.value.strict.correct).toBe(0);
  expect(result.value.overlap.correct).toBe(1);
  expect(result.window).toEqual({
    strict: { correct: 1, expected: 1, predicted: 1 },
    overlap: { correct: 1, expected: 1, predicted: 1 },
  });
});

test("overlap does not match adjacent spans or unequal fields", () => {
  const result = parseFieldScores([
    {
      text: "painfever",
      expected: [{ span: "pain", concept: "one" }],
      predicted: [
        { span: "fever", concept: "one" },
        { span: "pain", concept: "two" },
      ],
    },
  ]);
  expect(result.concept.overlap.correct).toBe(0);
});
