/** The Cypher that finds the evidence paths from a patient's facts to the concepts in trial rules. */
const returnCandidate = `
  WHERE x.id IN $targets
  RETURN x.id AS target, c.id AS concept, properties(h) AS fact, [n IN nodes(path) | n.name] AS path`;

/** Follow BROADER (and drug-class) edges from each patient fact to every concept a rule mentions. */
export const candidateCypher = `
  MATCH (:Patient {id: $pid})-[h:HAS]->(c:Concept)
  MATCH path = (c)-[:BROADER*0..3]->(x:Concept)
  ${returnCandidate}, false AS viaClass
  UNION ALL
  MATCH (:Patient {id: $pid})-[h:HAS]->(c:Concept)
  MATCH path = (c)-[:IS_A_CLASS]->(:Concept)-[:BROADER*0..3]->(x:Concept)
  ${returnCandidate}, true AS viaClass`;
