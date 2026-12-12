import type { Page } from "@playwright/test";

/** Go to a step of the patient screen with the step indicator. */
export async function showStep(page: Page, step: "note" | "trials" | "trial") {
  await page.locator(`#step-${step}-button`).click();
}

/** Open a trial from the All trials table, which lists every trial. */
export async function openTrial(page: Page, id: string) {
  if (await page.locator("#results").isHidden()) await showStep(page, "trials");
  await page.locator("#verdict-tab-all").click();
  await page.locator("#trial-filter").fill(id);
  await page.locator(`#verdict-panel-all [data-trial="${id}"]`).click();
  await page.locator("#trial-filter").evaluate((input: HTMLInputElement) => {
    input.value = "";
    input.dispatchEvent(new Event("input"));
  });
  await page.locator("#tab-why").click();
}

/** The verdict tab each trial is listed under, in list order. */
export function cardVerdicts(page: Page) {
  return page.locator("#ranked [role=tabpanel]:not(#verdict-panel-all) .trial-card").evaluateAll((cards) =>
    cards.map((card) => ({
      trial: card.getAttribute("data-trial"),
      state: card.closest("[role=tabpanel]")?.id.replace("verdict-panel-", ""),
    })),
  );
}
