import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { cardVerdicts, openTrial, showStep } from "./tabs.js";
import { SNAPSHOT_REFERENCE_DATE } from "../src/core/patient.js";
import { openNodeConnection } from "../src/store/node.js";
import { createDemoEngine, type DemoSeed } from "../src/web/engine.js";

test("shows the real registry proof and holds a partially represented exclusion at desktop and phone widths", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const measurements = [];
  mkdirSync("build/screenshots", { recursive: true });
  for (const [layout, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["phone", { width: 390, height: 844 }],
  ] as const) {
    const context = await browser.newContext({
      viewport,
      reducedMotion: layout === "phone" ? "reduce" : "no-preference",
    });
    try {
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on("pageerror", ({ name }) => pageErrors.push(name));
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const shown = [...document.querySelectorAll("#ranked .trial-card")].some(
            (card) => card.getBoundingClientRect().height,
          );
          if (shown) {
            performance.mark("ariadne:first-trial");
            observer.disconnect();
          }
        });
        observer.observe(document, { subtree: true, childList: true });
      });
      await page.goto("/#patient");
      const cards = page.locator("#verdict-panel-all .trial-card");
      await page.getByRole("button", { name: /Recent heart attack/ }).click();
      await page.getByRole("button", { name: "Find trials" }).click();
      await expect(page.locator("#ranked .trial-card:visible").first()).toBeVisible({ timeout: 10_000 });
      const firstResultMs = await page.evaluate(() =>
        Math.round(performance.getEntriesByName("ariadne:first-trial", "mark")[0].startTime),
      );
      const trials = await cards.count();
      expect(trials).toBeGreaterThan(8);
      await expect(page.locator("#offline")).toHaveText("Works offline");
      await openTrial(page, "NCT03940625");
      const proof = page.locator("#detail .proof").filter({ hasText: "prior cardiovascular disease" }).first();
      await expect(proof).toHaveAttribute("data-value", "true");
      const graph = proof.locator("details.proof-graph");
      if (!(await graph.evaluate((element: HTMLDetailsElement) => element.open)))
        await proof.getByText("Graph path", { exact: true }).click();
      await expect(proof.locator("svg")).toBeVisible();
      await expect(proof).toContainText("Myocardial Infarction");
      await expect(proof).toContainText("Cardiovascular Diseases");
      await proof.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `build/screenshots/${layout}-registry-proof.png` });
      await page.getByRole("link", { name: "Check an AI" }).click();
      await page.getByLabel("AI answer").fill("The patient is eligible for NCT03940625.");
      await page.getByRole("button", { name: "Check claims" }).click();
      await expect(page.locator("#claim-results")).toContainText("Contradicted");
      await page.getByRole("link", { name: "Patient", exact: true }).click();
      await openTrial(page, "NCT00161291");
      const datedRule = page
        .locator("#detail .proof")
        .filter({ hasText: "History of myocardial infarction within 6 months" })
        .first();
      await expect(datedRule).toHaveAttribute("data-value", "true");
      await page.getByRole("tab", { name: "Rehearse" }).click();
      await page.locator("#date-slider").fill("150");
      await expect(page.locator("#screening-date")).toHaveText("2021-09-24");
      await expect(page.locator("#ref-date")).toHaveValue("2021-04-27");
      await expect(datedRule).toHaveAttribute("data-value", "false");
      await showStep(page, "note");
      await page.getByRole("button", { name: "Screening follow-up" }).click();
      const reproductive = page.locator("#detail .proof").filter({ hasText: "Pregnant breast-feeding premenopausal" });
      await expect(reproductive).toHaveAttribute("data-value", "unknown");
      await expect(page.locator("#route-results")).not.toContainText("Verified hypothetical route");
      await expect(cards.filter({ hasText: "One fact away" })).toHaveCount(0);
      await showStep(page, "note");
      await page.getByRole("button", { name: "Diagnosis review" }).click();
      await expect(page.locator("#detail .proof").filter({ hasText: "Patients with breast cancer" })).toHaveAttribute(
        "data-value",
        "unknown",
      );
      await expect(page.locator("#route-results")).toContainText("Verified hypothetical route");
      await expect(cards.filter({ hasText: "One fact away" })).toHaveCount(1);
      await showStep(page, "trials");
      const focus = await page.locator("#verdict-panel-all .trial-card[aria-current]").getAttribute("data-trial");
      await openTrial(page, focus ?? "");
      await page.locator("#route-results").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `build/screenshots/${layout}-registry-route.png` });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      await page.getByRole("link", { name: "Trial team" }).click();
      await page.locator("#trial-select").selectOption("NCT00372424");
      await page.getByRole("tab", { name: "Peers" }).click();
      const realPeer = page.locator(".peer-row").filter({ hasText: "NCT00393939" });
      await expect(realPeer).toBeVisible();
      await realPeer.getByRole("button", { name: "View peer trial" }).click();
      await expect(page.locator("#trial-select")).toHaveValue("NCT00393939");
      const accessibility = [];
      for (const screen of ["Patient", "Check an AI", "Trial team", "Evidence"]) {
        await page.getByRole("link", { name: screen, exact: true }).click();
        await expect(page.getByRole("link", { name: screen, exact: true })).toHaveAttribute("aria-current", "page");
        const scan = await new AxeBuilder({ page }).analyze();
        const overflow = (await page.evaluate(() => document.documentElement.scrollWidth)) > viewport.width;
        accessibility.push({ screen, violations: scan.violations.length, overflow });
        expect
          .soft(
            scan.violations.map(({ id }) => id),
            `${layout} ${screen}`,
          )
          .toEqual([]);
        expect.soft(overflow, `${layout} ${screen} overflow`).toBe(false);
      }
      await page.getByRole("link", { name: "Patient", exact: true }).click();
      const print = await page.pdf({ format: "A4" });
      const printPages = [...print.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length;
      expect.soft(printPages).toBe(1);
      expect.soft(pageErrors).toEqual([]);
      measurements.push({
        layout,
        trials,
        firstResultMs,
        accessibility,
        printPages,
        pageErrors: pageErrors.length,
        proofVerified: true,
        oneFactRouteVerified: true,
        partialExclusionUnresolved: true,
      });
    } finally {
      await context.close();
    }
  }
  const seedGzipBytes = gzipSync(readFileSync("web/data/registry-2021.json")).length;
  expect(seedGzipBytes).toBeLessThanOrEqual(15 * 1024 * 1024);
  writeFileSync(
    "results/registry-demo-2021.json",
    JSON.stringify(
      {
        split: 2021,
        protocol:
          "Serial local Chromium, fresh context per viewport, no throttling. Navigation start to first rendered trial card.",
        seedGzipBytes,
        measurements,
      },
      null,
      2,
    ) + "\n",
  );
  for (const { layout, firstResultMs } of measurements) expect.soft(firstResultMs, layout).toBeLessThanOrEqual(10000);
});

test("checks the complete historical registry route and rolls back competing evidence", () => {
  const seed = JSON.parse(readFileSync("web/data/registry-2021.json", "utf8")) as DemoSeed;
  const trial = "NCT01619514";
  const caseNote = seed.cases.find(({ focusTrial }) => focusTrial === trial)?.text;
  if (!caseNote) throw new Error("Missing labelled route case");
  expect(seed.rules.filter((rule) => rule.trial === trial)).toMatchObject([
    { kind: "inc", text: "Patients with breast cancer", root: { op: "ATOM", atom: { concept: "D001943" } } },
  ]);
  const db = openNodeConnection();
  try {
    const engine = createDemoEngine(seed, db, db);
    const counts = () => [
      db.query("MATCH (n) RETURN count(n) AS count").rows,
      db.query("MATCH ()-[r]->() RETURN count(r) AS count").rows,
    ];
    const before = counts();
    const diagnose = (text: string) => engine.match(text, "2021-04-27", [trial]).verdicts[0].state;
    expect(diagnose(caseNote)).toBe("needs_checking");
    expect(engine.routes(trial)).toMatchObject([{ opens: [trial], steps: [{ kind: "question" }] }]);
    expect(diagnose("A 61-year-old woman has breast cancer.")).toBe("eligible");
    expect(diagnose("A 61-year-old woman denies breast cancer.")).toBe("needs_checking");
    expect(engine.routes(trial)).toEqual([]);
    expect(diagnose("A 61-year-old man has breast cancer.")).toBe("ruled_out");
    expect(engine.routes(trial)).toEqual([]);
    expect(diagnose("Breast cancer.")).toBe("needs_checking");
    expect(engine.routes(trial)).toEqual([]);
    expect(counts()).toEqual(before);
  } finally {
    db.close();
  }
});

test("matches Node and WASM rankings and verdicts for every shipped historical case", async ({ page }) => {
  const seed = JSON.parse(readFileSync("web/data/registry-2021.json", "utf8")) as DemoSeed;
  const db = openNodeConnection();
  try {
    const engine = createDemoEngine(seed, db, db);
    await page.goto("/#patient");
    for (const sample of seed.cases) {
      if (!sample.label) throw new Error("Historical cases need a synthetic label");
      const { ranking, verdicts } = engine.match(sample.text, SNAPSHOT_REFERENCE_DATE, sample.pool, sample.keyword);
      const states = new Map(verdicts.map(({ trial, state }) => [trial, state]));
      const expected = ranking.map(({ trial }) => ({ trial, state: states.get(trial) }));
      await showStep(page, "note");
      await page.getByRole("button", { name: sample.label.replace(/^Synthetic case · /, ""), exact: true }).click();
      await page.getByRole("button", { name: "Find trials" }).click();
      await expect.poll(() => cardVerdicts(page)).toEqual(expected);
    }
  } finally {
    db.close();
  }
});
