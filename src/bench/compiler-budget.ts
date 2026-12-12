/** Persist model usage and reserve the cost of every attempt before sending it. */
import { randomUUID } from "node:crypto";
import { access, mkdir, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { ModelUsage } from "./model-http.js";

const usd = z.number().finite().nonnegative();
const tokens = z.number().int().nonnegative();
const usageSchema = z.object({ inputTokens: tokens, outputTokens: tokens, reasoningTokens: tokens, usd });
const entries = z.discriminatedUnion("type", [
  z.object({ type: z.literal("reserve"), id: z.string(), run: z.string(), usd }),
  z.object({ type: z.literal("settle"), id: z.string(), usage: usageSchema }),
]);

/** The next attempt cannot be reserved within the configured project budget. */
export class CompilerBudgetExceeded extends Error {
  constructor() {
    super("Compiler budget reached before issuing the next request");
  }
}

function usageLedger(stored: string, run: string) {
  const reservations = new Map<string, { run: string; usd: number; usage?: ModelUsage }>();
  let committedUsd = 0;
  const record = (event: z.infer<typeof entries>) => {
    if (event.type === "reserve") {
      if (reservations.has(event.id)) throw new Error("Duplicate compiler usage reservation");
      reservations.set(event.id, event);
      committedUsd += event.usd;
    } else {
      const item = reservations.get(event.id);
      if (!item || item.usage) throw new Error("Invalid compiler usage settlement");
      committedUsd += event.usage.usd - item.usd;
      item.usage = event.usage;
    }
  };
  for (const line of stored.split("\n")) if (line) record(entries.parse(JSON.parse(line)));
  return {
    record,
    summary() {
      const summary = { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, usd: 0, unsettledUsd: 0, requests: 0 };
      for (const item of reservations.values()) {
        if (item.run !== run) continue;
        summary.requests++;
        if (item.usage) {
          for (const field of ["inputTokens", "outputTokens", "reasoningTokens", "usd"] as const)
            summary[field] += item.usage[field];
        } else summary.unsettledUsd += item.usd;
      }
      return { ...summary, projectReservedAndBilledUsd: committedUsd };
    },
    get committedUsd() {
      return committedUsd;
    },
  };
}

/** Read billed usage for cache-only scoring without changing the journal or its live lock. */
export async function readCompilerUsage(dir: string, run: string) {
  const assertIdle = async () => {
    try {
      await access(join(dir, "compiler-usage.lock"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    throw new Error("Wait for the live compiler to finish before scoring the cache");
  };
  await assertIdle();
  const stored = await readFile(join(dir, "compiler-usage.jsonl"), "utf8");
  await assertIdle();
  return usageLedger(stored, run).summary();
}

/** Open the shared exclusive ledger for model compiler and benchmark calls. */
export async function openCompilerBudget(dir: string, cap: number, run: string) {
  usd.positive().parse(cap);
  await mkdir(dir, { recursive: true });
  const lockPath = join(dir, "compiler-usage.lock");
  const lock = await open(lockPath, "wx").catch(() => {
    throw new Error("Compiler usage ledger is locked or unavailable");
  });
  const closeLock = async () => {
    await lock.close();
    await rm(lockPath);
  };
  const path = join(dir, "compiler-usage.jsonl");
  const file = await open(path, "a").catch(async () => {
    await closeLock();
    throw new Error("Cannot open compiler usage journal");
  });
  let ledger: ReturnType<typeof usageLedger>;
  try {
    ledger = usageLedger(await readFile(path, "utf8"), run);
  } catch {
    await file.close();
    await closeLock();
    throw new Error("Compiler usage journal could not be replayed");
  }
  let queue = Promise.resolve();
  const persist = (event: z.infer<typeof entries>) => {
    queue = queue.then(async () => {
      await file.appendFile(JSON.stringify(event) + "\n");
      await file.sync();
    });
    return queue;
  };
  return {
    async reserve(cost: number) {
      usd.parse(cost);
      if (ledger.committedUsd + cost > cap) throw new CompilerBudgetExceeded();
      const id = randomUUID();
      const reservation = { type: "reserve", id, run, usd: cost } as const;
      ledger.record(reservation);
      await persist(reservation);
      return async (usage: ModelUsage) => {
        const settlement = { type: "settle", id, usage } as const;
        ledger.record(settlement);
        await persist(settlement);
        if (usage.usd > cost) throw new Error("Reported charge exceeded the endpoint cost reservation");
      };
    },
    summary() {
      return { ...ledger.summary(), capUsd: cap };
    },
    async close() {
      try {
        await queue;
      } finally {
        await file.close();
        await closeLock();
      }
    },
  };
}
