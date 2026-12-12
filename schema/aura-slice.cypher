MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..]->(:Concept {name: $condition})
WITH DISTINCT t
OPTIONAL MATCH study = (t)-[:STUDIES]->(:Concept)
OPTIONAL MATCH rule = (t)-[:REQUIRES|EXCLUDES]->(:Criterion)-[:ROOT]->(:Expr)-[:ARG*0..]->(leaf)
OPTIONAL MATCH mapping = (leaf:Atom)-[:CONCEPT]->(:Concept)
RETURN t, study, rule, mapping;

MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..]->(:Concept {name: $condition})
WITH DISTINCT t
MATCH (t)-[:STUDIES|REQUIRES|EXCLUDES]->(start)
MATCH (start)-[:ROOT|ARG|CONCEPT*0..]->(c:Concept)
OPTIONAL MATCH up = (c)-[:BROADER*0..3]->(:Concept)
OPTIONAL MATCH down = (:Concept)-[:BROADER*0..3]->(c)
RETURN c, up, down;

MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..]->(:Concept {name: $condition})
WITH DISTINCT t
MATCH (t)-[:REQUIRES|EXCLUDES]->(:Criterion)-[:ROOT]->(:Expr)-[:ARG*0..]->(:Atom)-[:CONCEPT]->(c:Concept)
MATCH path = (:Concept)-[:IS_A_CLASS]->(:Concept)-[:BROADER*0..3]->(c)
RETURN path
