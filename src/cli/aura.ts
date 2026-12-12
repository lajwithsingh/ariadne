/** Transfer and compare registry-only Relate slices using the installed Aura CLI. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { Database } from "@relate/relate";
import { z } from "zod";
import { diffRegistryTrials, readRegistry, registryCaptureSchema, type RegistryRows } from "../store/registry.js";
import { assertRegistryOnly, registryLabels, writeRegistryDatabase } from "../store/node.js";
import type { DemoSeed } from "../web/engine.js";

const {
  positionals: [command],
  values,
} = parseArgs({
  allowPositionals: true,
  options: {
    condition: { type: "string" },
    "dry-run": { type: "boolean" },
    baseline: { type: "string" },
    current: { type: "string" },
  },
});
if (command !== "seed" && command !== "pull" && command !== "diff") throw new Error("Choose seed, pull or diff");

const credentialsFile = resolve(".env");
const credentials =
  command !== "diff" && existsSync(credentialsFile) ? parseEnv(readFileSync(credentialsFile, "utf8")) : {};
const required = ["NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD"];
function relate(args: string[]): void {
  const result = spawnSync("relate", args, {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    env: { ...process.env, RELATE_TELEMETRY: "off" },
  });
  if (result.error) throw new Error("Run the installed Relate CLI from PATH");
  if (result.status !== 0) throw new Error("Relate transfer failed. Check the Aura connection and .env values.");
  if (result.stdout) process.stdout.write(result.stdout);
}

const identityQuery = [
  "MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..]->(:Concept {name: $condition})",
  "WITH DISTINCT t",
  "OPTIONAL MATCH (t)-[edge:REQUIRES|EXCLUDES]->(criterion:Criterion)",
  "RETURN t.id AS trial, t.title AS title, t.status AS status, t.eligibilityText AS eligibility,",
  "criterion.id AS rule, type(edge) AS kind, criterion.text AS text ORDER BY trial, rule",
].join(" ");
const expectedFields = ["trial", "title", "status", "eligibility", "rule", "kind", "text"];
const identityResponse = z.object({
  errors: z.array(z.unknown()).length(0).optional(),
  data: z.object({
    fields: z.array(z.string()),
    values: z.array(
      z.union([
        z.tuple([z.string(), z.string(), z.string(), z.string(), z.null(), z.null(), z.null()]),
        z.tuple([
          z.string(),
          z.string(),
          z.string(),
          z.string(),
          z.string(),
          z.enum(["REQUIRES", "EXCLUDES"]),
          z.string(),
        ]),
      ]),
    ),
  }),
});

async function authoritativeCapture(condition: string) {
  const database = credentials.NEO4J_DATABASE || "neo4j";
  const url = new URL("/db/" + encodeURIComponent(database) + "/query/v2", credentials.NEO4J_URI);
  const auth = Buffer.from(credentials.NEO4J_USERNAME + ":" + credentials.NEO4J_PASSWORD, "utf8").toString("base64");
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Basic " + auth, "Content-Type": "application/json" },
      body: JSON.stringify({ statement: identityQuery, parameters: { condition } }),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error("Aura Query API request failed");
    const { data } = identityResponse.parse(await response.json());
    if (JSON.stringify(data.fields) !== JSON.stringify(expectedFields)) throw new Error("Unexpected result fields");
    const trials = new Map<string, { id: string; title: string; status: string; eligibilityText: string }>();
    const rules = [];
    for (const [trial, title, status, eligibilityText, id, kind, text] of data.values) {
      trials.set(trial, { id: trial, title, status, eligibilityText });
      if (id !== null) rules.push({ id, trial, kind: kind === "REQUIRES" ? "inc" : "exc", text });
    }
    if (!trials.size) throw new Error("Empty source condition");
    return registryCaptureSchema.parse({ version: 1, condition, trials: [...trials.values()], rules });
  } catch {
    throw new Error(
      "Aura did not return authoritative registry evidence for this condition. Check the source and credentials.",
    );
  }
}

function capture(condition: string, graph: RegistryRows) {
  return registryCaptureSchema.parse({ version: 1, condition, trials: graph.trials, rules: graph.rules });
}

function verifyCapture(
  expected: z.infer<typeof registryCaptureSchema>,
  actual: z.infer<typeof registryCaptureSchema>,
  failure: string,
) {
  const difference = diffRegistryTrials(expected, actual);
  if (Object.values(difference).some((ids) => ids.length)) throw new Error(failure);
}

async function run() {
  const source = "web/data/registry-2021.json";
  const browserSeedPath = "web/data/registry-aura.json";
  const registrySeed = (path: string) => JSON.parse(readFileSync(path, "utf8")) as DemoSeed;
  if (command === "seed" || command === "pull") {
    if (!existsSync(source)) throw new Error("Run npm run export-demo -- --registry to generate the registry graph");
  }
  mkdirSync("build", { recursive: true });
  if (command === "seed") {
    const folder = mkdtempSync(resolve("build/aura-seed-"));
    const path = join(folder, "registry.rl");
    writeRegistryDatabase(path, registrySeed(source));
    relate([
      "push",
      "--to",
      credentialsFile,
      "--database",
      path,
      "--labels",
      registryLabels.join(","),
      "--nodes-update",
      "replace",
      "--rels-update",
      "replace",
      "--json",
      ...(values["dry-run"] ? ["--dry-run"] : []),
    ]);
    return;
  }
  if (command === "pull") {
    const condition = values.condition?.trim();
    if (!condition) throw new Error("Pass --condition with a MeSH heading");
    const local = registrySeed(source);
    const before = await authoritativeCapture(condition);
    const folder = mkdtempSync(resolve("build/aura-pull-"));
    const slice = join(folder, "registry.rl");
    relate([
      "pull",
      "--from",
      credentialsFile,
      "--query",
      resolve("schema/aura-slice.cypher"),
      "--param",
      "condition=" + JSON.stringify(condition),
      "--database",
      slice,
    ]);
    const db = Database.open(slice, { readOnly: true });
    const conn = db.connect();
    try {
      assertRegistryOnly(conn);
      const graph = readRegistry(conn);
      const pulled = capture(condition, graph);
      const after = await authoritativeCapture(condition);
      verifyCapture(before, after, "Aura registry changed during the pull. Retry against a stable source.");
      verifyCapture(after, pulled, "Pulled trial or criterion evidence differs from its Aura source.");
      const known = new Set(graph.concepts.map(([id]) => id));
      const trialIds = new Set(graph.trials.map(({ id }) => id));
      const cases = local.cases
        .map((sample) => ({
          ...sample,
          pool: sample.pool.filter((id) => trialIds.has(id)),
        }))
        .filter((sample) => sample.pool.length);
      const output: DemoSeed = {
        ...graph,
        cases,
        weights: local.weights,
        snapshotDate: local.snapshotDate,
        source:
          "Aura slice of ClinicalTrials.gov snapshot dated April 27, 2021 · Synthetic sample patients · MeSH 2025 (NLM)",
        dict: local.dict.filter(([, id]) => known.has(id)),
      };
      const snapshot = join(folder, "snapshot.json");
      const ready = JSON.stringify(output);
      writeFileSync(snapshot, JSON.stringify(pulled) + "\n", { flag: "wx" });
      writeFileSync(join(folder, "demo.json"), ready, { flag: "wx" });
      writeFileSync(browserSeedPath, ready);
      console.log("Verified Aura trial and criterion evidence. Saved capture to " + snapshot);
    } finally {
      conn.close();
      db.close();
    }
    return;
  }
  if (!values.baseline || !values.current) throw new Error("Pass --baseline and --current with two verified captures");
  const readCapture = (path: string) => registryCaptureSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  const current = readCapture(values.current);
  const auraDiff = diffRegistryTrials(readCapture(values.baseline), current);
  const browserSeed = registrySeed(join(dirname(values.current), "demo.json"));
  verifyCapture(current, capture(current.condition, browserSeed), "The current capture does not match its demo seed.");
  writeFileSync(browserSeedPath, JSON.stringify({ ...browserSeed, auraDiff }));
  console.log(JSON.stringify(auraDiff, null, 2));
}

if (command === "diff") {
  await run();
} else if (!required.some((key) => credentials[key])) {
  console.log("Aura credentials are absent. The bundled slice is available with npm run demo.");
} else {
  if (required.some((key) => !credentials[key]))
    throw new Error("Set NEO4J_URI, NEO4J_USERNAME and NEO4J_PASSWORD in .env");
  if (!/^https:\/\/[\w.-]+(?:\/)?$/.test(credentials.NEO4J_URI ?? ""))
    throw new Error("Set NEO4J_URI to the HTTPS Aura Query API host");
  await run();
}
