#!/usr/bin/env node
/**
 * Ariadne data fetcher. Runs on your own computer with Node.js 22 and no
 * npm packages.
 *
 *   node fetch-data.mjs [outDir]
 *
 * Downloads, from their official hosts:
 *   - TREC Clinical Trials 2021 and 2022 topics and judgments (trec.nist.gov)
 *   - the April 27, 2021 ClinicalTrials.gov snapshot used by both tracks,
 *     5 zip parts, about 1.7 GB (www.trec-cds.org)
 *   - the MeSH descriptor file (nlmpubs.nlm.nih.gov). NLM stopped publishing
 *     MeSH in ASCII after the 2025 edition, so this is d2025.bin from the 2025
 *     archive folder.
 * and writes two gzipped JSON-lines files: the full XML of every trial NIST judged
 * (trials-judged.jsonl.gz) and a compact record of every trial in the snapshot
 * (trials-all-compact.jsonl.gz: ids, titles, conditions, MeSH terms, sex, ages,
 * status and eligibility text) for the catalog-wide "locked out" analysis.
 * The zips are deleted after use unless you pass --keep.
 *
 *   --keep        keep the five snapshot zips, so a rerun downloads nothing twice
 *   --mesh-only   only (re)fetch the MeSH file; leave everything else as it is
 *   --chia-only   only fetch the pinned figshare Chia annotation archives
 *
 * Every download is checked: an HTML page served in place of a data file, or a
 * file shorter than the server said, is rejected rather than saved.
 */
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createGzip, gunzipSync, gzipSync } from "node:zlib";
import sources from "./data-sources.json" with { type: "json" };
import { readZip } from "./zip.mjs";

export { readZip } from "./zip.mjs";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const meshOnly = args.includes("--mesh-only");
const chiaOnly = args.includes("--chia-only");
const outDir = resolve(args.find((a) => !a.startsWith("--")) ?? "data");
mkdirSync(outDir, { recursive: true });

const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;

async function download(url, dest, expected, algorithm = "md5") {
  const checksum = (file) => createHash(algorithm).update(readFileSync(file)).digest("hex");
  if (existsSync(dest) && statSync(dest).size > 0 && (!expected || checksum(dest) === expected)) {
    console.log(`  have ${dest}`);
    return true;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    console.log(`  ${res.status} ${url}`);
    return false;
  }
  if ((res.headers.get("content-type") ?? "").includes("text/html")) {
    await res.body.cancel();
    console.log(`  not a data file (the server sent a web page): ${url}`);
    return false;
  }
  const total = Number(res.headers.get("content-length") ?? 0);
  let got = 0;
  let last = 0;
  const body = Readable.fromWeb(res.body);
  body.on("data", (c) => {
    got += c.length;
    if (total && got - last > 25 * 1048576) {
      last = got;
      process.stdout.write(`  ${mb(got)} / ${mb(total)}\r`);
    }
  });
  await pipeline(body, createWriteStream(dest + ".part"));
  const size = statSync(dest + ".part").size;
  const encoded = !["", "identity"].includes(res.headers.get("content-encoding") ?? "");
  if (total && !encoded && size !== total)
    throw new Error(`${url} stopped early (${size} of ${total} bytes); run the command again`);
  if (expected && checksum(dest + ".part") !== expected) {
    throw new Error(`publisher checksum mismatch for ${url}`);
  }
  renameSync(dest + ".part", dest);
  console.log(`  saved ${dest} (${mb(statSync(dest).size)})`);
  return true;
}

const one = (xml, tag) => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
};
const all = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1].trim());
const block = (xml, tag) => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1] : "";
};
/** A compact record of one trial for catalog-wide analysis. */
export function compact(xml) {
  const elig = block(xml, "eligibility");
  return {
    id: one(xml, "nct_id"),
    title: one(xml, "brief_title"),
    conditions: all(xml, "condition"),
    conditionMesh: all(block(xml, "condition_browse"), "mesh_term"),
    interventionMesh: all(block(xml, "intervention_browse"), "mesh_term"),
    sex: one(elig, "gender"),
    minAge: one(elig, "minimum_age"),
    maxAge: one(elig, "maximum_age"),
    status: one(xml, "overall_status"),
    phase: one(xml, "phase"),
    eligibility: block(block(elig, "criteria"), "textblock").trim(),
  };
}

async function main() {
  console.log(`Output folder: ${outDir}`);
  if (chiaOnly && meshOnly) throw new Error("choose one of --chia-only and --mesh-only");
  if (chiaOnly) await fetchChia();
  else {
    if (!meshOnly) await fetchTrec();
    await fetchMesh();
    const { name, url, sha256 } = sources.meshSupplementary;
    if (!(await download(url, join(outDir, name), sha256, "sha256"))) throw new Error(`could not download ${name}`);
  }
  console.log("\nDownload complete.");
}

async function fetchChia() {
  mkdirSync(join(outDir, "chia"), { recursive: true });
  for (const [name, { url, md5 }] of Object.entries(sources.chia)) {
    if (!(await download(url, join(outDir, name), md5))) throw new Error(`could not download ${name}`);
  }
}

async function fetchTrec() {
  console.log(`\n1/3 Topics and judgments`);
  for (const [file, url] of Object.entries(sources.trec)) {
    if (!(await download(url, join(outDir, file)))) throw new Error(`could not download ${url}`);
  }
  const judged = new Set();
  for (const f of ["qrels2021.txt", "qrels2022.txt"]) {
    for (const line of readFileSync(join(outDir, f), "utf8").split(/\r?\n/)) {
      const id = line.trim().split(/\s+/)[2];
      if (id && /^NCT\d{8}$/.test(id)) judged.add(id);
    }
  }
  console.log(`  ${judged.size} distinct judged trials`);

  console.log("\n2/3 ClinicalTrials.gov snapshot (5 parts, about 1.7 GB in total)");
  const outFile = join(outDir, "trials-judged.jsonl.gz");
  const gz = createGzip({ level: 6 });
  const done = pipeline(gz, createWriteStream(outFile));
  const allFile = join(outDir, "trials-all-compact.jsonl.gz");
  const gzAll = createGzip({ level: 9 });
  const doneAll = pipeline(gzAll, createWriteStream(allFile));
  let total = 0;
  const found = new Set();
  for (const url of sources.snapshot.parts) {
    const zipPath = join(outDir, url.split("/").pop());
    if (!(await download(url, zipPath))) throw new Error(`could not download ${url}`);
    const buf = readFileSync(zipPath);
    let n = 0;
    for (const { name, data } of readZip(buf, (nm) => /(NCT\d{8})\.xml$/.test(nm))) {
      const id = /(NCT\d{8})\.xml$/.exec(name)[1];
      const xml = data.toString("utf8");
      total++;
      if (!gzAll.write(JSON.stringify(compact(xml)) + "\n")) await new Promise((r) => gzAll.once("drain", r));
      if (!judged.has(id) || found.has(id)) continue;
      found.add(id);
      n++;
      if (!gz.write(JSON.stringify({ id, xml }) + "\n")) await new Promise((r) => gz.once("drain", r));
    }
    console.log(`  ${url.split("/").pop()}: kept ${n} judged trials`);
    if (!keep) unlinkSync(zipPath);
  }
  gz.end();
  gzAll.end();
  await done;
  await doneAll;
  console.log(`  wrote ${allFile} (${mb(statSync(allFile).size)}), ${total} trials in the snapshot`);
  console.log(
    `  wrote ${outFile} (${mb(statSync(outFile).size)}), ${found.size} of ${judged.size} judged trials found`,
  );
  const missing = [...judged].filter((id) => !found.has(id));
  writeFileSync(join(outDir, "missing-trials.txt"), missing.join("\n") + (missing.length ? "\n" : ""));
}

/** True if the bytes are an ASCII MeSH file (it starts with a *NEWRECORD line). */
export function isAsciiMesh(buf) {
  return buf.subarray(0, 64).toString("latin1").trimStart().startsWith("*NEWRECORD");
}

async function fetchMesh() {
  console.log("\n3/3 MeSH descriptors");
  for (const url of sources.mesh) {
    const tmp = join(outDir, url.split("/").pop());
    if (existsSync(tmp + ".gz") && isAsciiMesh(gunzipSync(readFileSync(tmp + ".gz")))) {
      console.log(`  have ${tmp}.gz`);
      return;
    }
    if (!(await download(url, tmp))) continue;
    const raw = readFileSync(tmp);
    if (!isAsciiMesh(raw)) {
      renameSync(tmp, tmp + ".not-mesh");
      console.log(`  ${url} is not a MeSH file; set aside as ${tmp}.not-mesh`);
      continue;
    }
    writeFileSync(tmp + ".gz", gzipSync(raw));
    unlinkSync(tmp);
    console.log(`  compressed to ${tmp}.gz (${mb(raw.length)})`);
    return;
  }
  throw new Error("could not download any MeSH descriptor file");
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("fetch-data.mjs")) {
  main().catch((e) => {
    console.error(`\nStopped: ${e.message}`);
    process.exit(1);
  });
}
