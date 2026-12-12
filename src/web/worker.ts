/** Run Relate WASM and all note analysis in the browser's dedicated worker. */
import { SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { openWasmStore } from "../store/wasm.js";
import { createDemoEngine, type DemoSeed } from "./engine.js";

/** UI-to-worker actions. The patient note is passed only in memory. */
export type DemoRequest =
  | { type: "boot" }
  | { type: "case"; id: string; asOf?: string }
  | { type: "match"; text: string; date: string; asOf?: string }
  | { type: "rehearse"; id?: string; text: string; extra: string; date: string; asOf?: string }
  | { type: "routes"; trial: string }
  | { type: "claims"; text: string; note: string; date: string }
  | { type: "team"; trial: string; rule?: string; narrower?: string };

let seed: DemoSeed | undefined;
let engine: ReturnType<typeof createDemoEngine> | undefined;

globalThis.onmessage = async ({ data: request }: MessageEvent<DemoRequest>) => {
  try {
    if (request.type === "boot") {
      const { db, conn } = await openWasmStore();
      const response = await fetch("data/demo.json");
      if (!response.ok) throw new Error("The fixture dataset is unavailable");
      seed = (await response.json()) as DemoSeed;
      engine = createDemoEngine(seed, conn, db);
      globalThis.postMessage({ type: "ready", seed });
      return;
    }
    if (!engine || !seed) throw new Error("The browser graph has not started");
    switch (request.type) {
      case "case": {
        const sample = seed.cases.find(({ id }) => id === request.id);
        if (!sample) throw new Error("Unknown fixture case");
        globalThis.postMessage({
          type: "result",
          result: engine.match(sample.text, SNAPSHOT_REFERENCE_DATE, sample.pool, sample.keyword, request.asOf),
        });
        break;
      }
      case "match":
        globalThis.postMessage({
          type: "result",
          result: engine.match(request.text, request.date, undefined, undefined, request.asOf),
        });
        break;
      case "rehearse": {
        // A rehearsal rechecks the trials with one added sentence, then evaluates the note again as written,
        // so the engine's current patient and its routes still belong to the note on screen.
        const sample = seed.cases.find(({ id }) => id === request.id);
        const active = engine;
        const evaluate = (text: string) =>
          active.match(text, request.date, sample?.pool, sample?.keyword, request.asOf);
        const result = evaluate(request.text + request.extra);
        evaluate(request.text);
        globalThis.postMessage({ type: "rehearsal", result });
        break;
      }
      case "routes":
        globalThis.postMessage({ type: "routes", trial: request.trial, routes: engine.routes(request.trial) });
        break;
      case "claims":
        globalThis.postMessage({ type: "claims", checks: engine.claims(request.text, request.note, request.date) });
        break;
      case "team":
        globalThis.postMessage({
          type: "team",
          trial: request.trial,
          result: engine.team(request.trial, request.rule, request.narrower),
        });
        break;
    }
  } catch {
    globalThis.postMessage({ type: "error", message: "Ariadne could not complete this local graph operation." });
  }
};
