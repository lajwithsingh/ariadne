/**
 * Plain BM25 over trial text: the keyword-search baseline. Parameters follow
 * the common Anserini defaults (k1 = 0.9, b = 0.4). Stop words are removed
 * because patient notes are long and chatty.
 */
import { tokens } from "./text.js";

const STOP = new Set(
  "a an and are as at be been being but by for from had has have he her hers him his i in into is it its of on or she that the their them they this to was were which who with year years old patient patients presents presented history".split(
    " ",
  ),
);

export function terms(s: string): string[] {
  return tokens(s)
    .map((t) => t.text)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

export class BM25 {
  private df = new Map<string, number>();
  private docs = new Map<string, { tf: Map<string, number>; len: number }>();
  private avgLen = 0;
  constructor(
    private k1 = 0.9,
    private b = 0.4,
  ) {}

  add(id: string, text: string): void {
    const tf = new Map<string, number>();
    const ts = terms(text);
    for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.docs.set(id, { tf, len: ts.length });
  }

  finish(): void {
    let total = 0;
    for (const d of this.docs.values()) total += d.len;
    this.avgLen = total / Math.max(1, this.docs.size);
  }

  score(query: string, ids: Iterable<string>): Map<string, number> {
    const N = this.docs.size;
    const q = new Map<string, number>();
    for (const t of terms(query)) q.set(t, (q.get(t) ?? 0) + 1);
    const out = new Map<string, number>();
    for (const id of ids) {
      const d = this.docs.get(id);
      if (!d) {
        out.set(id, 0);
        continue;
      }
      let s = 0;
      for (const [t, qf] of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const n = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += qf * idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
      }
      out.set(id, s);
    }
    return out;
  }
}
