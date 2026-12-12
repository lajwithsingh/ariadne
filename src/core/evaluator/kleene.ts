/** Strong Kleene logic for partially observed eligibility rules. */
import type { Tri } from "../contracts.js";

/** Negate an observed truth value while preserving uncertainty. */
export function kleeneNot(value: Tri): Tri {
  return value === "unknown" ? value : value === "true" ? "false" : "true";
}

/** Combine two truth values with a false result decisive. */
export function kleeneAnd(left: Tri, right: Tri): Tri {
  if (left === "false" || right === "false") return "false";
  return left === "true" && right === "true" ? "true" : "unknown";
}

/** Combine two truth values with a true result decisive. */
export function kleeneOr(left: Tri, right: Tri): Tri {
  if (left === "true" || right === "true") return "true";
  return left === "false" && right === "false" ? "false" : "unknown";
}
