/** Verify the frozen 2021 compiler reference before using its development labels. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { atomSchema } from "../core/contracts.js";
import { loadQrels, loadTrials } from "./data.js";

/** The registry identity used by both labelled compiler diagnostics. */
export const parserCriterionIdentity = z.strictObject({
  trial: z.string().regex(/^NCT\d{8}$/),
  text: z.string().min(1),
});
const reference = parserCriterionIdentity.extend({
  atoms: z.array(atomSchema.pick({ span: true, concept: true, value: true, window: true })),
});

/** Read and verify the immutable 50-criterion parser development set. */
export function readParserReference(root: string) {
  const bytes = readFileSync(join(root, "labels/parser-reference-2021.json"));
  const labelHash = createHash("sha256").update(bytes).digest("hex");
  const guide = readFileSync(join(root, "labels/parser-reference-2021.GUIDE.md"), "utf8");
  const expected = /Frozen file SHA-256:\s*`([a-f0-9]{64})`/i.exec(guide)?.[1];
  if (labelHash !== expected?.toLowerCase())
    throw new Error("Independent parser label hash differs from the frozen guide");
  const labels = z
    .array(reference)
    .length(50)
    .parse(JSON.parse(bytes.toString("utf8")));
  if (
    new Set(labels.map(({ trial, text }) => JSON.stringify([trial, text]))).size !== labels.length ||
    labels.some(({ text, atoms }) => atoms.some(({ span }) => !text.includes(span)))
  )
    throw new Error("Independent compiler labels must identify 50 distinct criteria with verbatim leaf spans");
  return { labels, labelHash };
}

/** Load only the labelled trial IDs after verifying they are in the 2021 judgments. */
export async function readLabelledTrials(labels: readonly { trial: string }[]) {
  const ids = new Set(labels.map(({ trial }) => trial));
  const judged = new Set<string>();
  for (const pool of loadQrels("2021").values()) for (const id of pool.keys()) judged.add(id);
  for (const id of ids)
    if (!judged.has(id)) throw new Error(`Annotation refers to a trial outside the 2021 judged set: ${id}`);
  return loadTrials(undefined, ids);
}
