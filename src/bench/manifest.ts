/** Fingerprint local data artifacts and detect changes against the recorded manifest. */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";

const entry = z.strictObject({
  name: z.string(),
  url: z.url({ protocol: /^https$/ }),
  bytes: z.int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  date: z.iso.datetime(),
});
const manifest = z.strictObject({ files: z.array(entry).nonempty() });
const filename = "MANIFEST.json";

/** Fingerprint a file with a streaming SHA-256 hash and detect concurrent changes. */
export async function fileFingerprint(path: string): Promise<{ bytes: number; sha256: string; date: string }> {
  const before = await stat(path);
  const digest = createHash("sha256");
  const stream = createReadStream(path);
  for await (const chunk of stream as AsyncIterable<Buffer>) digest.update(chunk);
  const after = await stat(path);
  if (after.size !== stream.bytesRead || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
    throw new Error(`${basename(path)} changed while hashing`);
  }
  return { bytes: after.size, sha256: digest.digest("hex"), date: after.mtime.toISOString() };
}

/** Record the initial file fingerprints without overwriting an existing manifest. */
export async function writeManifest(dir: string, sources: ReadonlyMap<string, string>): Promise<void> {
  const files = [];
  for (const [name, url] of sources) files.push({ name, url, ...(await fileFingerprint(join(dir, name))) });
  const document = manifest.parse({ files });
  await writeFile(join(dir, filename), JSON.stringify(document, null, 2) + "\n", { flag: "wx" });
}

/** Verify the source inventory, sizes and SHA-256 fingerprints without decoding file contents. */
export async function verifyManifest(dir: string, sources: ReadonlyMap<string, string>): Promise<number> {
  const path = join(dir, filename);
  const document = manifest.parse(JSON.parse(await readFile(path, "utf8")));
  const files = new Map(document.files.map((file) => [file.name, file]));
  if (files.size !== document.files.length || files.size !== sources.size) {
    throw new Error(`${filename} has an unexpected or duplicate file inventory`);
  }
  for (const [name, url] of sources) {
    const expected = files.get(name);
    if (expected?.url !== url) throw new Error(`${name} is missing from ${filename} or has the wrong source URL`);
    const actual = await fileFingerprint(join(dir, name));
    if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
      throw new Error(`${name} does not match ${filename} (size or SHA-256)`);
    }
  }
  return files.size;
}
