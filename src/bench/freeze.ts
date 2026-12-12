/** Hash the evaluated source and guard access to the held-out topics. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");

/** The path to the weights produced by tuning on the development split. */
export const WEIGHTS = join(root, "config/weights.json");

/** The path to the hash recorded before accessing the held-out topics. */
export const FROZEN = join(root, "config/FROZEN.sha256");

function filesToHash(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  return [
    WEIGHTS,
    join(root, "schema/schema.cypher"),
    join(root, "tools/data-sources.json"),
    join(root, "prompts/compile.v1.md"),
    ...walk(join(root, "src")).filter((file) => /\.(?:ts|json)$/.test(file)),
  ].sort();
}

/** Compute the cross-platform fingerprint of weights, source and graph schema. */
export function freezeHash(): string {
  const hash = createHash("sha256");
  for (const file of filesToHash()) {
    hash.update(relative(root, file).replace(/\\/g, "/"));
    hash.update("\0");
    hash.update(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** Reject holdout access unless the current source and weights match the freeze. */
export function assertFrozen(): void {
  if (!existsSync(FROZEN)) throw new Error("the 2022 topics can only be read after --freeze");
  if (readFileSync(FROZEN, "utf8").split(/\s+/)[0] !== freezeHash()) {
    throw new Error("code or weights changed since the freeze; the 2022 test would not be blind");
  }
}
