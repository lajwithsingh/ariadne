// Migration 002: compiled eligibility expression and atom identity.
CREATE CONSTRAINT expr_id      IF NOT EXISTS FOR (n:Expr)      REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT atom_id      IF NOT EXISTS FOR (n:Atom)      REQUIRE n.id IS UNIQUE;
CREATE INDEX expr_trial IF NOT EXISTS FOR (n:Expr) ON (n.trial);
CREATE INDEX atom_trial IF NOT EXISTS FOR (n:Atom) ON (n.trial);
