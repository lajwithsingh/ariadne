/** The Ariadne schema. Kept in step with schema/schema.cypher by tests/schema.test.ts. */
export const SCHEMA = `// Ariadne schema. Every statement is idempotent.
// Concept = a MeSH descriptor; Trial = a ClinicalTrials.gov study; Criterion = one
// inclusion or exclusion line; Patient = a note (a TREC topic or a pasted note).
CREATE CONSTRAINT concept_id   IF NOT EXISTS FOR (n:Concept)   REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT trial_id     IF NOT EXISTS FOR (n:Trial)     REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT criterion_id IF NOT EXISTS FOR (n:Criterion) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT patient_id   IF NOT EXISTS FOR (n:Patient)   REQUIRE n.id IS UNIQUE;

// Migration 002: compiled eligibility expression and atom identity.
CREATE CONSTRAINT expr_id      IF NOT EXISTS FOR (n:Expr)      REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT atom_id      IF NOT EXISTS FOR (n:Atom)      REQUIRE n.id IS UNIQUE;
CREATE INDEX expr_trial IF NOT EXISTS FOR (n:Expr) ON (n.trial);
CREATE INDEX atom_trial IF NOT EXISTS FOR (n:Atom) ON (n.trial);

// Keyword search over trials (the baseline a patient would get from a search box).
CREATE FULLTEXT INDEX trial_text IF NOT EXISTS FOR (n:Trial) ON EACH [n.title, n.conditionsText, n.summary, n.eligibilityText];
CREATE FULLTEXT INDEX concept_name IF NOT EXISTS FOR (n:Concept) ON EACH [n.name];
`;

/** Schema statements, without comments. */
export function schemaStatements(text = SCHEMA): string[] {
  return text
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}
