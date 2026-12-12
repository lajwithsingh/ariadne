/** Rebuild deterministic evidence and browser bundles for creation or independent comparison. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = process.cwd();
const data = resolve(process.env.ARIADNE_DATA ?? "data");
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run this command through npm");
const write = process.argv.includes("--write");
const skipMutation = process.argv.includes("--skip-mutation");
const parent = resolve(tmpdir());
const working = write ? root : await mkdtemp(join(parent, "ariadne-results-"));
const compiledOutput = write
  ? (process.env.ARIADNE_COMPILED_OUTPUT ?? join(root, "build", "compiled-2021.jsonl"))
  : join(working, "compiled-2021.jsonl");
const artifacts = [
  "results/mesh-2021.json",
  "src/core/mesh-supplementary-2021.json",
  "results/compile-report.json",
  "results/chia.json",
  "results/parser-2021.json",
  "results/parser-atoms-2021.json",
  "results/reader-dev-2021.json",
  "results/reader-dev2-2021.json",
  "config/weights.json",
  "results/2021.json",
  "results/2021.md",
  "results/errors-2021.md",
  "results/fixture-2021.json",
  "results/trial-team-fixture.json",
  "results/trial-team-demo-2021.json",
  "results/lockedout-2021.json",
  "results/agent-dry-run-2021.json",
  "results/agent-mock.json",
  "results/claims-dry-run-2021.json",
  "results/claims-mock.json",
  "web/data/demo.json",
  "results/judge-2021.json",
  "web/data/registry-2021.json",
  "web/data/registry-sw.js",
  "web/app.js",
  "web/ariadne.worker.js",
  "web/relate_bg.wasm",
  "web/sw.js",
  "web/index.html",
  "web/licenses/Apache-2.0.txt",
  "web/licenses/Zod.txt",
  "README.md",
  "JUDGE.md",
  "docs/devpost.md",
];
const tasks = [
  ["mesh:audit"],
  ["compile"],
  ["chia"],
  ["parser:2021", "--", "--diagnostics"],
  ["parser:2021"],
  ["reader:2021", "--", "--split", "dev"],
  ["reader:2021", "--", "--split", "dev2"],
  ["bench", "--", "--split", "2021", "--tune"],
  ["bench", "--", "--fixtures"],
  ["export-demo", "--", "--fixtures"],
  ["agent", "--", "--dry-run"],
  ["agent", "--", "--mock"],
  ["claims", "--", "--dry-run"],
  ["claims", "--", "--mock"],
  [
    "trial-team",
    "--",
    "--fixtures",
    "--report",
    "--trial",
    "NCT00000001",
    "--rule",
    "NCT00000001#2",
    "--narrower",
    "D006331",
  ],
  ["lockedout"],
  ["export-demo", "--", "--registry"],
  ["trial-team", "--", "--synthetic", "--report", "--trial", "NCT00161291"],
  ["judge", "--", "--write"],
  ["web"],
  ...(write && !skipMutation ? [["test:mutation"], ["mutation:report"]] : []),
  ["docs:results"],
];
const normal = (path, bytes) => {
  const text = bytes.replace(/\r\n/g, "\n");
  if (path !== "results/mesh-2021.json") return text;
  return text.replace(/(?<prefix>^\s*"dictionaryBuildMs": )\d+(?:\.\d+)?(?:e[+-]?\d+)?/m, "$<prefix>0");
};
try {
  await mkdir(dirname(resolve(compiledOutput)), { recursive: true });
  if (!write) {
    const git = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
    });
    if (git.status !== 0) throw new Error("Could not enumerate the files for a clean result replay");
    const files = [...new Set(git.stdout.split("\0").filter(Boolean))].filter((name) =>
      /^(?:src|tools|schema|config|tests|labels|prompts|web|store)\/|^(?:package(?:-lock)?\.json|tsconfig\.json|vitest\.config\.ts|stryker\.config\.mjs|README\.md|JUDGE\.md|docs\/devpost\.md)$/.test(
        name,
      ),
    );
    files.push(...artifacts.filter((name) => name.startsWith("results/")));
    files.push("results/reader-2021.json", "results/registry-demo-2021.json");
    if (existsSync(join(root, "results/compiler-v2-2021.json"))) files.push("results/compiler-v2-2021.json");
    for (const file of new Set(files)) {
      const dest = join(working, file);
      await mkdir(dirname(dest), { recursive: true });
      await cp(join(root, file), dest);
    }
    await symlink(join(root, "node_modules"), join(working, "node_modules"), "junction");
  }
  for (const args of tasks) {
    console.log(`npm run ${args.join(" ")}`);
    const isGate = args.includes("--tune");
    const result = spawnSync(process.execPath, [npm, "run", ...args], {
      cwd: working,
      env: {
        ...process.env,
        ARIADNE_DATA: data,
        ...((args[0] === "agent" || args[0] === "claims") && {
          ARIADNE_AGENT_PROVIDER: undefined,
          ARIADNE_LLM_MODEL: undefined,
          ARIADNE_AGENT_RESPONSE_MODEL_ALIASES: undefined,
          ARIADNE_LLM_BASE_URL: "https://openrouter.ai/api/v1",
          ARIADNE_AGENT_MAX_REQUEST_USD: "0.002",
        }),
        ARIADNE_COMPILED_OUTPUT: compiledOutput,
      },
      encoding: "utf8",
      stdio: isGate ? "pipe" : "inherit",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (isGate) {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      if (result.status === 1 && result.stdout?.includes("Gate B **failed**.")) continue;
    }
    if (result.status !== 0) throw new Error(`Result command failed at ${args[0]}`);
  }
  if (!write) {
    const changed = [];
    for (const path of artifacts) {
      const [actual, expected] = await Promise.all([readFile(join(working, path)), readFile(join(root, path))]);
      const equal = path.endsWith(".wasm")
        ? actual.equals(expected)
        : normal(path, actual.toString("utf8")) === normal(path, expected.toString("utf8"));
      if (!equal) changed.push(path);
    }
    if (changed.length) throw new Error(`Generated artifacts differ in ${changed.join(", ")}`);
    console.log("Deterministic reports and browser bundles reproduced.");
  }
} finally {
  if (!write && dirname(working) === parent) await rm(working, { recursive: true, force: true });
}
