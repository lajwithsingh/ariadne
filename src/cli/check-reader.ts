/** Score reader development labels or run the separately frozen, one-time WP4 gate. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { dataDir, loadMeshDescriptors, loadQrels, loadTopics } from "../bench/data.js";
import { scoreReaderNotes } from "../bench/reader.js";
import { buildMeshGraph } from "../core/mesh.js";

const root = resolve(import.meta.dirname, "../..");
const labelDir = join(root, "labels");
const developmentFiles = { dev: "reader-dev-2021.json", dev2: "reader-test-2021.json" } as const;
const labelSchema = z.strictObject({
  topic: z.string(),
  refDate: z.iso.date(),
  asserted: z.array(z.string().regex(/^[DC]\d+$/)),
});
const freezeSchema = z.strictObject({
  commit: z.string(),
  testHash: z.string().regex(/^[a-f0-9]{64}$/),
  inputs: z.string(),
});
const provenance = "AI-drafted reference labels, not clinician-reviewed";

function validateLabels(bytes: Buffer, known: ReadonlySet<string>) {
  const labels = z
    .array(labelSchema)
    .length(15)
    .parse(JSON.parse(bytes.toString("utf8")));
  if (
    new Set(labels.map(({ topic }) => topic)).size !== labels.length ||
    labels.some(({ topic }) => !known.has(topic))
  ) {
    throw new Error("Each reader split must contain 15 distinct topics from 2021");
  }
  return labels;
}

function fingerprint(dir: string, testHash: string): z.infer<typeof freezeSchema> {
  const dirty = execFileSync(
    "git",
    [
      "status",
      "--porcelain",
      "--untracked-files=all",
      "--",
      "src",
      "tools",
      "labels",
      "package.json",
      "package-lock.json",
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (dirty.trim()) throw new Error("Commit the reader source and dependency changes before freezing or testing");
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const inputs = createHash("sha256");
  const files = readdirSync(dir)
    .filter((name) => /^(?:d2025\.bin(?:\.gz)?|c2025\.bin|topics2021\.xml|qrels2021\.txt)$/.test(name))
    .sort();
  for (const [base, name] of [
    ...files.map((name) => [dir, name]),
    ...Object.values(developmentFiles).map((name) => [labelDir, name]),
  ]) {
    const content = createHash("sha256")
      .update(readFileSync(join(base, name)))
      .digest("hex");
    inputs.update(JSON.stringify([name, content]));
  }
  return { commit, testHash, inputs: inputs.digest("hex") };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      split: { type: "string", default: "dev" },
      "gate-file": { type: "string" },
      "freeze-test": { type: "boolean" },
    },
  });
  const mode = values.split;
  if (mode !== "dev" && mode !== "dev2" && mode !== "test") throw new Error("--split must be dev, dev2 or test");
  const gateFile = values["gate-file"];
  if (mode !== "test" && (values["freeze-test"] || gateFile)) throw new Error("Gate options require --split test");
  if (mode === "test" && (!gateFile || !/^reader-gate-2021(?:-[a-z0-9]+)*\.json$/.test(gateFile))) {
    throw new Error("--split test requires --gate-file reader-gate-2021.json or a versioned fresh name");
  }
  const dir = dataDir();
  const known = new Set(loadQrels("2021").keys());
  const dev = validateLabels(readFileSync(join(labelDir, developmentFiles.dev)), known);
  const dev2 = validateLabels(readFileSync(join(labelDir, developmentFiles.dev2)), known);
  const developmentTopics = new Set([...dev, ...dev2].map(({ topic }) => topic));
  if (developmentTopics.size !== dev.length + dev2.length) throw new Error("Reader development splits overlap");
  const output = join(root, "results", gateFile ?? `reader-${mode}-2021.json`);
  let labels = mode === "dev2" ? dev2 : dev;
  let frozen: z.infer<typeof freezeSchema> | undefined;

  if (gateFile) {
    const gateStem = gateFile.slice(0, -".json".length);
    const seal = join(dir, `${gateStem}.RUN.json`);
    if (existsSync(seal) || existsSync(output)) throw new Error("The WP4 test run has already been reserved or scored");
    const expected = /Frozen file SHA-256:\s*`([a-f0-9]{64})`/i.exec(
      readFileSync(join(dir, `${gateStem}.GUIDE.md`), "utf8"),
    )?.[1];
    if (!expected) throw new Error("The test guide must supply the frozen label SHA-256");
    const current = fingerprint(dir, expected.toLowerCase());
    const lock = join(dir, `${gateStem}.FROZEN.json`);
    if (values["freeze-test"]) {
      writeFileSync(lock, JSON.stringify(current, null, 2) + "\n", { flag: "wx" });
      console.log("Froze the WP4 reader and input fingerprints");
      return;
    }
    frozen = freezeSchema.parse(JSON.parse(readFileSync(lock, "utf8")));
    if (current.commit !== frozen.commit || current.inputs !== frozen.inputs || current.testHash !== frozen.testHash) {
      throw new Error("The reader or its inputs changed after the WP4 freeze");
    }
    const bytes = readFileSync(join(dir, gateFile));
    if (createHash("sha256").update(bytes).digest("hex") !== frozen.testHash)
      throw new Error("The WP4 test labels do not match the guide checksum");
    labels = validateLabels(bytes, known);
    if (labels.some(({ topic }) => developmentTopics.has(topic)))
      throw new Error("WP4 development and test topics overlap");
    writeFileSync(seal, JSON.stringify(frozen, null, 2) + "\n", { flag: "wx" });
  }

  const ids = new Set(labels.map(({ topic }) => topic));
  const topics = new Map(
    loadTopics("2021")
      .filter(({ id }) => ids.has(id))
      .map(({ id, text }) => [id, text]),
  );
  const mesh = buildMeshGraph(loadMeshDescriptors(dir));
  const score = scoreReaderNotes(topics, labels, mesh);
  const gatePassed = score.strict.precision >= 0.85 && score.strict.recall >= 0.85;
  const report = {
    split: 2021,
    sample: mode,
    labelProvenance: provenance,
    ...score,
    ...(frozen && { frozen, gate: { threshold: 0.85, passed: gatePassed } }),
  };
  mkdirSync(join(root, "results"), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: mode === "test" ? "wx" : "w" });
  console.log(
    `WP4 ${mode} strict precision ${score.strict.precision}, recall ${score.strict.recall}; lenient precision ${score.lenient.precision}, recall ${score.lenient.recall}. Wrote ${output}.`,
  );
  if (mode === "test" && !gatePassed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(
    error instanceof z.ZodError
      ? "Invalid local reader annotations or freeze record"
      : error instanceof Error
        ? error.message
        : "Reader validation failed",
  );
  process.exitCode = 1;
}
