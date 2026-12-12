import { describe, expect, test } from "vitest";
import { loadMeshDescriptors } from "../../src/bench/data.js";
import { buildMeshGraph, DEFAULT_BRANCHES, parseAsciiMesh } from "../../src/core/mesh.js";
import { applySchema, loadConcepts } from "../../src/store/load.js";
import { openNodeConnection } from "../../src/store/node.js";

const fixture = `*NEWRECORD
MH = Anthracyclines
UI = D018943
MN = D04.615.562.050

*NEWRECORD
MH = Doxorubicin
UI = D004317
MN = D04.615.562.050.200.175
PA = Antineoplastic Agents

*NEWRECORD
MH = Antineoplastic Agents
UI = D000970
MN = D27.505.954.248

*NEWRECORD
RECTYPE = C
NM = pembrolizumab
SY = Keytruda|T121|TRD
PA = D000970-Antineoplastic Agents
HM = *D000970-Antineoplastic Agents
ST = T121
UI = C582435

*NEWRECORD
RECTYPE = C
NM = a supplementary disease
ST = T047
UI = C000111
`;

test("reads both published PA references and form-specific supplementary drug aliases", () => {
  const records = parseAsciiMesh(fixture.replaceAll("\n", "\r\n"));
  expect(records.map(({ ui }) => ui)).toEqual(["D018943", "D004317", "D000970", "C582435"]);
  expect(records.find(({ ui }) => ui === "C582435")?.mappedHeadings).toEqual(["*D000970-Antineoplastic Agents"]);
  expect(parseAsciiMesh(fixture, new Set()).map(({ ui }) => ui)).not.toContain("C582435");
  const mesh = buildMeshGraph(records);
  expect(mesh.dict.match("Keytruda")[0]?.ids).toEqual(["C582435"]);
  expect(mesh.drugClasses).toEqual([
    { from: "D004317", to: "D000970", source: "PA" },
    { from: "D004317", to: "D018943", source: "tree" },
    { from: "C582435", to: "D000970", source: "PA" },
  ]);
});

test("rejects a cycle projected from otherwise legal-looking tree positions", () => {
  const descriptors = [
    { ui: "D01", name: "First structure", entries: [], trees: ["A01", "A02.100"] },
    { ui: "D02", name: "Second structure", entries: [], trees: ["A02", "A01.100"] },
  ];
  expect(() => buildMeshGraph(descriptors)).toThrow("Cycle in the MeSH BROADER hierarchy");
});

test("drops a noisy alias across inflections and retains the specific phrase", () => {
  const descriptors = [{ ui: "D01", name: "Diagnostic imaging", entries: ["test", "imaging test"], trees: ["E01"] }];
  const mesh = buildMeshGraph(descriptors, DEFAULT_BRANCHES, ["tests"]);
  expect(mesh.dict.match("tests")).toEqual([]);
  expect(mesh.dict.match("imaging tests")[0]?.ids).toEqual(["D01"]);
  expect(mesh.terms).toContainEqual(["imaging test", "D01"]);
});

test("loads IS_A_CLASS into Relate with the source on the relationship", () => {
  const conn = openNodeConnection();
  try {
    applySchema(conn);
    loadConcepts(conn, buildMeshGraph(parseAsciiMesh(fixture)));
    const rows = conn.query(
      "MATCH (:Concept {id:'D004317'})-[r:IS_A_CLASS]->(target:Concept) RETURN target.name AS name, r.source AS source ORDER BY name",
    ).rows;
    expect(rows).toEqual([
      { name: "Anthracyclines", source: "tree" },
      { name: "Antineoplastic Agents", source: "PA" },
    ]);
  } finally {
    conn.close();
  }
});

// Expected UIs transcribed from the 2025 NLM descriptors or supplementary records.
const golden = [
  ["heart attack", "D009203"],
  ["myocardial infarction", "D009203"],
  ["heart disease", "D006331"],
  ["cardiovascular disease", "D002318"],
  ["essential hypertension", "D000075222"],
  ["high blood pressure", "D006973"],
  ["diabetes", "D003920"],
  ["type 2 diabetes mellitus", "D003924"],
  ["type 1 diabetes mellitus", "D003922"],
  ["asthma", "D001249"],
  ["lung disease", "D008171"],
  ["chronic obstructive pulmonary disease", "D029424"],
  ["pneumonia", "D011014"],
  ["epilepsy", "D004827"],
  ["seizures", "D012640"],
  ["renal disease", "D007674"],
  ["hepatic disease", "D008107"],
  ["HIV infections", "D015658"],
  ["malignancy", "D009369"],
  ["metastases", "D009362"],
  ["rheumatoid arthritis", "D001172"],
  ["heart", "D006321"],
  ["lung", "D008168"],
  ["kidney", "D007668"],
  ["brain", "D001921"],
  ["liver", "D008099"],
  ["pancreas", "D010179"],
  ["spleen", "D013154"],
  ["retina", "D012160"],
  ["colon", "D003106"],
  ["breast", "D001940"],
  ["thyroid gland", "D013961"],
  ["coronary vessels", "D003331"],
  ["spinal cord", "D013116"],
  ["hematologic tests", "D006403"],
  ["glomerular filtration rate", "D005919"],
  ["echocardiography", "D004452"],
  ["magnetic resonance imaging", "D008279"],
  ["biopsy", "D001706"],
  ["colonoscopy", "D003113"],
  ["mammography", "D008327"],
  ["radiation therapy", "D011878"],
  ["coronary artery bypass", "D001026"],
  ["chemotherapy", "D004358"],
  ["doxorubicin", "D004317"],
  ["paclitaxel", "D017239"],
  ["methotrexate", "D008727"],
  ["cisplatin", "D002945"],
  ["trastuzumab", "D000068878"],
  ["anthracyclines", "D018943"],
  ["antineoplastic agents", "D000970"],
  ["pregnant", "D011247"],
] as const;

describe.runIf(process.env.ARIADNE_REAL_MESH === "1")("MeSH 2025 development data", () => {
  test("matches the golden phrases and builds an acyclic dictionary within the time budget", () => {
    const records = loadMeshDescriptors();
    const start = performance.now();
    const mesh = buildMeshGraph(records);
    expect(performance.now() - start).toBeLessThanOrEqual(10_000);
    for (const [phrase, ui] of golden) {
      expect(
        mesh.dict.match(phrase).flatMap(({ ids }) => ids),
        phrase,
      ).toContain(ui);
    }
    expect(mesh.drugClasses).toContainEqual({ from: "D004317", to: "D018943", source: "tree" });
    expect(mesh.dict.match("pembrolizumab")[0]?.ids).toContain("C582435");
  }, 25_000);
});

test("the registry verb affect does not map to the standalone affect descriptor", () => {
  const mesh = buildMeshGraph([{ ui: "D000339", name: "Affect", entries: [], trees: ["F01.470"] }]);
  expect(mesh.dict.match("Medication may affect the result.")).toEqual([]);
});
