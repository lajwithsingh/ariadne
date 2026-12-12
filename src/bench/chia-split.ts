/** Select and fingerprint Chia trial-level partitions before scoring. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import registration from "../../config/chia-split.json" with { type: "json" };
import { readZip } from "../../tools/zip.mjs";

/** Assign all criterion documents for a trial to one deterministic partition. */
export function isChiaDevelopment(seed: string, id: string): boolean {
  return (
    createHash("sha256")
      .update(seed + id, "utf8")
      .digest()[0] < 204
  );
}

/** Fingerprint the sorted trial identifiers without inspecting label content. */
export function registerChiaSplit(path: string, seed: string) {
  const ids = new Set<string>();
  for (const { name } of readZip(readFileSync(path), (name) => /NCT\d{8}_(?:inc|exc)\.ann$/.test(name))) {
    const id = /NCT\d{8}/.exec(name)?.[0];
    if (id) ids.add(id);
  }
  if (!ids.size) throw new Error("The Chia archive has no trial IDs to partition");
  const split = (development: boolean) => {
    const selected = [...ids].filter((id) => isChiaDevelopment(seed, id) === development).sort();
    return {
      trials: selected.length,
      sha256: createHash("sha256")
        .update(selected.join("\n") + "\n", "utf8")
        .digest("hex"),
    };
  };
  return { seed, development: split(true), heldOut: split(false) };
}

/** Check the local archive against the committed split before selecting a trial. */
export function verifyChiaSplit(path: string) {
  const observed = registerChiaSplit(path, registration.seed);
  for (const partition of ["development", "heldOut"] as const) {
    if (
      observed[partition].sha256 !== registration[partition].sha256 ||
      observed[partition].trials !== registration[partition].trials
    ) {
      throw new Error("Chia trial identifiers differ from the registered partition");
    }
  }
  return registration;
}
