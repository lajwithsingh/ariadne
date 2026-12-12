/** Write the deterministic Chia benchmark report without using a model. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { scoreChiaArchive } from "../bench/chia.js";
import { isChiaDevelopment, verifyChiaSplit } from "../bench/chia-split.js";
import { dataDir, loadMeshDescriptors } from "../bench/data.js";
import { schemaVersion } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";

const root = resolve(import.meta.dirname, "../..");
const archive = "chia_without_scope.zip";
const { values } = parseArgs({ options: { baseline: { type: "boolean" }, holdout: { type: "boolean" } } });
if (values.baseline && values.holdout)
  throw new Error("The development baseline and held-out report are distinct commands");
const path = join(dataDir(), "chia", archive);
const registration = verifyChiaSplit(path);
const split = values.holdout ? "heldOut" : "development";
const output = join(
  root,
  "results",
  values.holdout ? "chia-heldout.json" : values.baseline ? "chia-development-before.json" : "chia.json",
);
if (values.holdout) {
  if (existsSync(output)) throw new Error("The Chia held-out partition has already been scored");
  writeFileSync(join(dataDir(), "chia", "HELDOUT.RUN"), registration.heldOut.sha256 + "\n", { flag: "wx" });
}
const deterministic = scoreChiaArchive(
  path,
  buildMeshGraph(loadMeshDescriptors()),
  undefined,
  (id) => isChiaDevelopment(registration.seed, id) === !values.holdout,
);
mkdirSync(join(root, "results"), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    {
      schemaVersion,
      archive,
      split,
      ...registration[split],
      deterministic,
      model: { status: "waiting_for_api_key" },
    },
    null,
    2,
  ) + "\n",
  { flag: values.holdout || values.baseline ? "wx" : "w" },
);
console.log(`Scored ${deterministic.criteria} Chia ${split} criteria. Wrote ${output}.`);
