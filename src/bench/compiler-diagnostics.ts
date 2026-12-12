/** Count observable compiler omissions across the judged registry without inferring ground truth. */
import { expressionAtoms } from "../core/compiler/deterministic.js";
import { hasUnreadNumericLimit } from "../core/compiler/patterns.js";
import type { CompiledRule } from "../core/contracts.js";
import type { PhraseDict } from "../core/text.js";

/** Accumulate source-based diagnostic signals and count affected criteria by signal. */
export function createCompilerDiagnostics(dict: PhraseDict) {
  const counts = new Map<string, { atoms: number; criteria: number }>();
  return {
    observe(rule: CompiledRule) {
      const seen = new Set<string>();
      for (const { atom } of expressionAtoms(rule.root)) {
        if (atom.kind === "age" || atom.kind === "sex") continue;
        const hits = dict.match(atom.span);
        let signal: string | undefined;
        if (hasUnreadNumericLimit(atom)) signal = "unread numeric limit";
        else if (atom.concept && hits.some(({ ids }) => ids.every((id) => id !== atom.concept))) {
          signal = "other dictionary hit in resolved span";
        } else if (!atom.concept) {
          if (hits.some(({ ids }) => ids.length > 1)) signal = "unresolved ambiguous alias";
          else if (hits.length) signal = "unresolved despite dictionary hit";
          else
            signal = /\b[A-Z]{2,5}\b/.test(atom.span) ? "unresolved abbreviation" : "unresolved without dictionary hit";
        }
        if (!signal) continue;
        const count = counts.get(signal) ?? { atoms: 0, criteria: 0 };
        count.atoms++;
        if (!seen.has(signal)) {
          count.criteria++;
          seen.add(signal);
        }
        counts.set(signal, count);
      }
    },
    report() {
      return Object.fromEntries([...counts].sort((a, b) => b[1].atoms - a[1].atoms || a[0].localeCompare(b[0])));
    },
  };
}
