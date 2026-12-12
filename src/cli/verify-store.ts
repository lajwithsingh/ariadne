/** Open a Relate store read-only and confirm that its graph matches the registry data the app ships. */
import { existsSync, readFileSync } from "node:fs";
import type { RegistryRows } from "../store/registry.js";
import { openVerifiedStore } from "../store/verify.js";

const path = process.argv[2] ?? "store/ariadne-registry-2021.rl";
const seedPath = "web/data/registry-2021.json";
if (!existsSync(path)) throw new Error(`No Relate store at ${path}`);

const store = openVerifiedStore(path, JSON.parse(readFileSync(seedPath, "utf8")) as RegistryRows);
store.close();
console.log(`${path}: ${JSON.stringify(store.counts)}`);
console.log(`The store holds the same trials, criteria and MeSH links as ${seedPath}. It contains no patient data.`);
