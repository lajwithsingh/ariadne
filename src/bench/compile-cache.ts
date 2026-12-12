/** Local content-addressed storage for validated offline compiler outputs. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { exprSchema, type CompiledRule } from "../core/contracts.js";
import { rejectionReasons, validateModelRule, type RuleValidation } from "../core/compiler/validator.js";

/** Identity fields that partition the offline cache. */
export interface CompileCacheIdentity {
  model: string;
  promptHash: string;
}

const entry = z.discriminatedUnion("status", [
  z.object({ status: z.literal("accepted"), root: exprSchema, date: z.iso.date().optional() }),
  z.object({ status: z.literal("fallback"), reason: z.enum(rejectionReasons) }),
]);

function entryPath(dir: string, text: string, { model, promptHash }: CompileCacheIdentity): string {
  const key = createHash("sha256")
    .update(JSON.stringify([text, promptHash, model]))
    .digest("hex");
  return join(dir, `${key}.json`);
}

/** Replay a cached expression against its current rule and vocabulary, or report a cache miss. */
export async function readCompileCache(
  dir: string,
  baseline: CompiledRule,
  identity: CompileCacheIdentity,
  concepts: ReadonlySet<string>,
  offeredConcepts?: ReadonlySet<string>,
): Promise<RuleValidation | undefined> {
  const path = entryPath(dir, baseline.text, identity);
  let serialized: string;
  try {
    serialized = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error("Could not read the compiler cache entry", { cause: error });
  }
  let root: unknown;
  try {
    root = JSON.parse(serialized);
  } catch (error) {
    if (error instanceof SyntaxError) return validateModelRule(null, baseline, concepts);
    throw error;
  }
  const cached = entry.safeParse(root);
  if (cached.success && cached.data.status === "fallback") {
    return {
      accepted: false,
      reason: cached.data.reason,
      rule: { ...baseline, provenance: { validator: "fallback" } },
    };
  }
  const accepted = cached.success && cached.data.status === "accepted" ? cached.data : undefined;
  return validateModelRule(
    {
      ...baseline,
      root: accepted?.root ?? root,
      compiler: "model",
      provenance: { ...identity, date: accepted?.date, validator: "pass" },
    },
    baseline,
    concepts,
    offeredConcepts,
  );
}

/** Atomically cache a validated expression or its rejection code without storing rejected output. */
export async function writeCompileCache(
  dir: string,
  result: RuleValidation,
  identity: CompileCacheIdentity,
): Promise<void> {
  const path = entryPath(dir, result.rule.text, identity);
  const temporary = `${path}.${randomUUID()}.tmp`;
  await mkdir(dir, { recursive: true });
  try {
    const data = result.accepted
      ? { status: "accepted", root: result.rule.root, date: result.rule.provenance.date }
      : { status: "fallback", reason: result.reason };
    const serialized = JSON.stringify(entry.parse(data)) + "\n";
    await writeFile(temporary, serialized, { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
