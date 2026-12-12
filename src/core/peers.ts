/** Compare trial peers through study ancestry and known pharmacologic classes. */
import { expressionAtoms } from "./compiler/deterministic.js";
import type { CompiledRule } from "./contracts.js";

/** A trial's study targets and resolved intervention classes. */
export interface PeerTrial {
  id: string;
  title: string;
  studies: readonly string[];
  interventionClasses?: readonly string[];
}

/** Find symmetric peers and count rule atoms with shared and distinct clinical signatures. */
export function trialPeers(
  trial: PeerTrial,
  candidates: readonly PeerTrial[],
  broader: readonly { from: string; to: string }[],
  rules: readonly CompiledRule[],
) {
  const parents = new Map<string, string[]>();
  for (const { from, to } of broader) parents.set(from, [...(parents.get(from) ?? []), to]);
  const ancestry = (studies: readonly string[]) => {
    const found = new Set(studies);
    const pending = [...studies];
    for (const id of pending)
      for (const parent of parents.get(id) ?? []) {
        if (found.has(parent)) continue;
        found.add(parent);
        pending.push(parent);
      }
    return found;
  };
  const signatures = (id: string) =>
    new Set(
      rules
        .filter((rule) => rule.trial === id)
        .flatMap(({ kind, root }) =>
          [...expressionAtoms(root)]
            .filter(({ atom }) => atom.concept || atom.value)
            .map(({ atom, negated }) =>
              JSON.stringify([
                kind,
                negated,
                atom.kind,
                atom.concept,
                atom.value ?? null,
                atom.window ?? null,
                [...(atom.qualifier ?? [])].sort(),
              ]),
            ),
        ),
    );
  const condition = ancestry(trial.studies);
  const classes = new Set(trial.interventionClasses);
  const source = signatures(trial.id);
  return candidates.flatMap((candidate) => {
    const sharedClasses = candidate.interventionClasses?.filter((id) => classes.has(id)) ?? [];
    if (candidate.id === trial.id || !sharedClasses.length) return [];
    if (![...ancestry(candidate.studies)].some((id) => condition.has(id))) return [];
    const target = signatures(candidate.id);
    const shared = [...source].filter((key) => target.has(key)).length;
    return [
      {
        id: candidate.id,
        title: candidate.title,
        sharedClasses,
        shared,
        onlySelected: source.size - shared,
        onlyPeer: target.size - shared,
      },
    ];
  });
}
