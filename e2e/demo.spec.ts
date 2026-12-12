import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { SNAPSHOT_REFERENCE_DATE } from "../src/core/patient.js";
import { openNodeConnection } from "../src/store/node.js";
import { createDemoEngine, type DemoSeed } from "../src/web/engine.js";
import { gzipSync } from "node:zlib";
import { openTrial, showStep } from "./tabs.js";

test("the demo matches Node, opens evidence, protects notes and works offline", async ({ page, context }) => {
  const started = Date.now();
  await page.goto("/#patient");
  await expect(page.locator("#run")).toBeEnabled({ timeout: 5000 });
  expect(Date.now() - started).toBeLessThanOrEqual(5000);
  await expect(page.locator("#offline")).toHaveText("Works offline");
  await expect(page.locator("#note")).toHaveValue("");
  await page.getByRole("button", { name: "Sample case 1" }).click();
  await expect(page.locator("#facts")).toContainText("Breast Neoplasms");
  await expect(page.locator("#results")).toBeHidden();
  await page.getByRole("button", { name: "Find trials" }).click();
  await expect(page.locator("#results")).toBeVisible();
  await expect(page.getByRole("tab", { name: /All trials/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#count-all")).toHaveText("4");
  const excluded = page.locator('#verdict-panel-all tr:has([data-trial="NCT00000001"])');
  await expect(excluded).toContainText("History of cardiovascular disease");
  await page.locator('#verdict-panel-all [data-trial="NCT00000001"]').click();
  await expect(page.locator("#summary .verdict-word")).toHaveText("Ruled out");
  await expect(page.locator("#trial-nav [aria-current]")).toContainText("NCT00000001");
  await openTrial(page, "NCT00000001");
  const decisiveProof = page.locator("#detail .proof").first();
  await expect(decisiveProof).toContainText("Decisive exclusion");
  await expect(decisiveProof).toContainText("History of cardiovascular disease");
  await expect(decisiveProof).toContainText("Your note");
  await expect(page.locator("#detail .decision-graph svg")).toBeVisible();
  await page.locator("#detail .relate-query summary").click();
  await expect(page.locator("#detail .relate-query pre")).toContainText("BROADER*0..3");
  await expect(page.locator("#detail .relate-query")).toContainText("rolled back");
  await page.getByRole("tab", { name: "Rehearse" }).click();
  await expect(page.locator("#trial-head h2")).toContainText("Exercise after breast cancer");
  await page.getByRole("button", { name: "Cardiovascular Diseases: Denies" }).click();
  await expect(page.locator("#rehearse-results")).toContainText("Exercise after breast cancer");
  await expect(page.locator("#rehearse-results")).toContainText("Needs checking");
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("#rehearse-results")).toBeEmpty();
  await page.getByRole("button", { name: "Ask Ariadne" }).click();
  await page.getByRole("button", { name: "Which trials need more information?" }).click();
  await expect(page.locator("#ask-answer")).toContainText("2 trials need more information");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Why" }).click();
  await showStep(page, "trials");
  await page.getByRole("button", { name: "Clinical terms" }).click();
  await expect(decisiveProof).toContainText("The record");
  await page.getByRole("tab", { name: /Needs checking/ }).click();
  await expect(page.locator("#verdict-panel-needs_checking .trial-card")).toHaveCount(2);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#print-shortlist")).toBeVisible();
  await expect(page.locator("#print-shortlist")).toContainText("Trial shortlist");
  await expect(page.locator("#note")).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  const bytes = readFileSync("web/data/demo.json");
  expect(gzipSync(bytes).length).toBeLessThanOrEqual(15 * 1024 * 1024);
  const seed = JSON.parse(bytes.toString("utf8")) as DemoSeed;
  const conn = openNodeConnection();
  try {
    const node = createDemoEngine(seed, conn, conn);
    const sample = seed.cases[0];
    const expected = node.match(sample.text, SNAPSHOT_REFERENCE_DATE, sample.pool, sample.keyword).ranking;
    const ranked = await page
      .locator("#ranked [role=tabpanel]:not(#verdict-panel-all) button")
      .evaluateAll((all) => all.map((row) => row.getAttribute("data-trial")));
    expect(ranked).toEqual(expected.map(({ trial }) => trial));
  } finally {
    conn.close();
  }
  await page.locator("#ranked .trial-card:visible").first().click();
  await expect(page.locator("#proof-title")).toBeVisible();
  await expect(page.locator("#summary .verdict-word")).toBeVisible();
  const observed: string[] = [];
  const marker = "privacy-fixture-token-238b25";
  context.on("request", (request) => observed.push([request.url(), request.postData() ?? ""].join("\n")));
  page.on("console", (entry) => observed.push(entry.text()));
  await showStep(page, "note");
  await page.locator("#note").fill("A 52-year-old woman with breast cancer and " + marker + ".");
  await expect(page.locator("#facts")).toContainText("Breast Neoplasms");
  await page.getByRole("button", { name: "Find trials" }).click();
  await expect(page.locator("#network")).toHaveText("Private: nothing leaves this device");
  expect(observed.join("\n")).not.toContain(marker);
  const persisted = await page.evaluate(async () => ({
    local: { ...localStorage },
    session: { ...sessionStorage },
    db: await indexedDB.databases(),
    assets: await Promise.all(
      (await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((entry) => entry.url)),
    ),
  }));
  expect(JSON.stringify(persisted)).not.toContain(marker);
  expect(persisted.db).toHaveLength(0);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#offline")).toHaveText("You are offline");
  await page.getByRole("button", { name: "Sample case 1" }).click();
  await page.getByRole("button", { name: "Find trials" }).click();
  await page.locator("#ranked .trial-card:visible").first().click();
  await expect(page.locator("#summary .verdict-word")).toBeVisible();
  await page.getByRole("link", { name: "Trial team" }).click();
  const option = page.locator("#trial-select");
  await option.selectOption("NCT00000001");
  await expect(page.locator("#team-results")).toContainText("History of cardiovascular disease");
  await expect(page.locator("#team-results > p").first()).toContainText("Eligible in the synthetic cohort 1 of");
  await expect(page.locator(".clinic-board")).toContainText("Case 1");
  await expect(page.locator(".exclusion-table tbody tr").first()).toContainText("History of cardiovascular disease");
  const whatIf = page.locator("#team-results [data-child]").first();
  await whatIf.click();
  await expect(page.locator("#what-if")).toHaveText("Eligible with the temporary narrowed rule 2");
  await option.selectOption("NCT00000002");
  await option.selectOption("NCT00000001");
  await expect(page.locator("#what-if")).toHaveCount(0);
  await expect(page.locator("#team-results")).toContainText("History of cardiovascular disease");
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  await page.getByRole("link", { name: "Evidence" }).click();
  await page.getByRole("tab", { name: "Locked out" }).click();
  const lockout = JSON.parse(readFileSync("results/lockedout-2021.json", "utf8")) as { conditionPairs: number };
  await expect(page.getByRole("heading", { name: "Locked out in the historical snapshot" })).toBeVisible();
  await expect(page.locator(".evidence-counts")).toContainText(lockout.conditionPairs.toLocaleString("en-US"));
  await page.getByRole("tab", { name: "What’s new" }).click();
  await expect(page.getByRole("heading", { name: "What’s new from Aura" })).toBeVisible();
});
