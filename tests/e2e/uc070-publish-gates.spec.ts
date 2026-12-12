/** Issue #155 - Marshall M1 publish gates, rendered proofs. Tests carry [#155 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";
import { phoneConfirm } from "./phone-confirm";

async function newDraft(page: Page) {
  await page.getByTestId("f-restaurant").fill("Fuzzy's Taco Shop");
  await page.getByTestId("f-dish").fill("Taco Box");
  await page.getByTestId("f-description").fill("Tacos");
  await page.getByTestId("f-portion").fill("12 tacos");
  await page.getByTestId("f-serves").selectOption("4");
  await page.getByTestId("f-price").fill("24.00");
  await page.getByTestId("f-regular").fill("30.00");
  await page.getByTestId("f-qty").fill("20");
  await page.getByTestId("f-pickup-date").fill("2026-12-17");
  await page.getByTestId("f-pickup-start").fill("17:00");
  await page.getByTestId("f-pickup-end").fill("19:00");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-review")).toBeVisible();
}
const stored = async (page: Page) => (await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1") ?? "[]"))) as Array<Record<string, any>>;
async function submit(page: Page) {
  await page.getByTestId("submit-review").click();
  await expect(page.getByTestId("submitted-state")).toHaveText(/^Submitted/);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/studio/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await newDraft(page);
});

test("[#155 RD-06] a confirmed draft shows Confirmed — awaiting operator authorization", async ({ page }) => {
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
});

test("[#155 RD-09] publish before confirmation is blocked with the reason shown", async ({ page }) => {
  await submit(page);
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: awaiting restaurant confirmation.");
});

test("[#155 RD-10] publish before authorization is blocked with its own reason", async ({ page }) => {
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: awaiting operator authorization.");
});

test("[#155 RD-16] a rejected draft shows rejected and cannot publish", async ({ page }) => {
  await page.getByTestId("phone-caller").fill("Fuzzy Owner");
  await page.getByTestId("decline-reason").fill("Wrong price");
  await page.getByTestId("log-phone-decline").click();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Rejected — returned for correction");
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-status")).toHaveText("Cannot publish: this Drop was rejected.");
});

test("[#155 RD-33] no Studio control records a restaurant-actor confirmation", async ({ page }) => {
  await expect(page.getByRole("button", { name: /restaurant confirmed|accept/i })).toHaveCount(0);
  await expect(page.getByTestId("confirm")).toHaveCount(0);
  // the only control that records a confirmation is the phone log, and it records the operator
  await expect(page.getByRole("button", { name: /confirmation/i })).toHaveText(["Log phone confirmation"]);
  await phoneConfirm(page);
  await expect.poll(async () => (await stored(page))[0].confirmation?.actor).toBe("Operator");
  const c = (await stored(page))[0].confirmation;
  expect(c.role).toBe("operator");
  expect(c.channel).toBe("phone");
});

test("[#155 RD-34] no Studio control records a restaurant-actor decline", async ({ page }) => {
  await expect(page.getByRole("button", { name: /decline/i })).toHaveText(["Log phone decline"]);
  await expect(page.getByTestId("decline")).toHaveCount(0);
  await page.getByTestId("phone-caller").fill("Fuzzy Owner");
  await page.getByTestId("decline-reason").fill("No");
  await page.getByTestId("log-phone-decline").click();
  await expect.poll(async () => (await stored(page))[0].rejection?.actor).toBe("Operator");
  const r = (await stored(page))[0].rejection;
  expect(r.role).toBe("operator");
});

test("[#155 RD-35] a phone-logged confirmation in Studio is recorded correctly", async ({ page }) => {
  await phoneConfirm(page, "Rosa Fuzzy");
  await expect(page.getByTestId("gate-record")).toHaveText(/^Confirmed via phone — recorded by Operator \(operator\), caller Rosa Fuzzy at \d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
  const c = (await stored(page))[0].confirmation;
  expect(c.actor).toBe("Operator");
  expect(c.callerName).toBe("Rosa Fuzzy");
  expect(c.channel).toBe("phone");
  expect(Number.isNaN(Date.parse(c.at))).toBe(false);
  expect(c.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  await expect(page.getByTestId("phone-caller")).toHaveValue(""); // a stale name cannot be reused by accident
});

test("[#155 RD-36] a phone-logged decline in Studio is recorded correctly", async ({ page }) => {
  await page.getByTestId("phone-caller").fill("Rosa Fuzzy");
  await page.getByTestId("decline-reason").fill("Out of limes");
  await page.getByTestId("log-phone-decline").click();
  await expect(page.getByTestId("gate-record")).toHaveText(/^Declined via phone — recorded by Operator \(operator\), caller Rosa Fuzzy, reason: Out of limes at \d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
  await expect.poll(async () => (await stored(page))[0].rejection?.actor).toBe("Operator");
  const r = (await stored(page))[0].rejection;
  expect([r.actor, r.callerName, r.reason, r.channel]).toEqual(["Operator", "Rosa Fuzzy", "Out of limes", "phone"]);
  expect(Number.isNaN(Date.parse(r.at))).toBe(false);
  await expect(page.getByTestId("phone-caller")).toHaveValue("");
});

test("[#155 RD-37] a phone log without a caller name is refused in the UI", async ({ page }) => {
  await submit(page);
  await page.getByTestId("log-phone").click();
  await expect(page.getByTestId("phone-log-error")).toHaveText("Enter the name of the person who confirmed or declined.");
  expect((await stored(page))[0].confirmation).toBeUndefined();
  await page.getByTestId("log-phone-decline").click();
  await expect(page.getByTestId("phone-log-error")).toHaveText("Enter the name of the person who confirmed or declined.");
  expect((await stored(page))[0].rejection).toBeUndefined();
});

/** The offer confirm page, opened from the link Studio shows for the draft. */
async function openConfirmPage(page: Page, mutate?: (d: Record<string, any>) => void) {
  const path = (await page.getByTestId("confirm-link").textContent())!.replace("Same-browser preview: ", "").trim();
  if (mutate) {
    await page.evaluate((m) => { const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!); all[0] = { ...all[0], ...m }; localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all)); }, (() => { const o: Record<string, any> = {}; mutate(o); return o; })());
  }
  await page.goto(path);
  await expect(page.getByTestId("confirm-page")).toBeVisible();
}

test("[#155 RD-43] the view-only confirm page shows the exact price", async ({ page }) => {
  await openConfirmPage(page);
  await expect(page.getByTestId("price-selling")).toHaveText("Drop price $24.00");
});

test("[#155 RD-44] the view-only confirm page shows the exact quantity", async ({ page }) => {
  await openConfirmPage(page);
  await expect(page.getByTestId("max-qty")).toHaveText("Limited to 20");
});

test("[#155 RD-45] the view-only confirm page shows the pickup window", async ({ page }) => {
  await openConfirmPage(page);
  await expect(page.getByTestId("timing-window")).toHaveText(/^Pickup 2026-12-17 17:00–19:00 \(.+\)$/);
});

test("[#155 RD-46] the view-only confirm page shows serves", async ({ page }) => {
  await openConfirmPage(page);
  await expect(page.getByTestId("serves-pill")).toHaveText("Bundle · Serves 4");
});

test("[#155 RD-47] the view-only confirm page shows the video when the offer has one", async ({ page }) => {
  await openConfirmPage(page, (o) => { o.mediaKind = "video"; o.mediaUrl = "data:video/mp4;base64,AAAA"; });
  await expect(page.getByTestId("hero-media")).toHaveJSProperty("tagName", "VIDEO");
  await expect(page.getByTestId("hero-media")).toHaveAttribute("src", "data:video/mp4;base64,AAAA");
});

test("[#155 RD-73] the confirm link page shows no Accept or Decline control", async ({ page }) => {
  await submit(page);
  await openConfirmPage(page);
  await expect(page.getByTestId("accept")).toHaveCount(0);
  await expect(page.getByTestId("decline-link")).toHaveCount(0);
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /accept|decline/i })).toHaveCount(0);
});

test("[#155 RD-74] loading the confirm link page leaves storage unchanged", async ({ page }) => {
  await submit(page);
  const before = await page.evaluate(() => localStorage.getItem("hellodrop.drops.v1"));
  await openConfirmPage(page);
  await expect(page.getByTestId("confirm-view-only")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hellodrop.drops.v1"))).toBe(before);
});

test("[#155 RD-75] the confirm link page shows the description and offer copy exactly", async ({ page }) => {
  await submit(page);
  await openConfirmPage(page, (o) => { o.description = "Smoky tacos, fresh tortillas"; o.offerCopy = "Taco Thursday: 12 for $24"; });
  await expect(page.getByTestId("offer-description")).toHaveText("Smoky tacos, fresh tortillas");
  await expect(page.getByTestId("offer-copy")).toHaveText("Taco Thursday: 12 for $24");
});

/** Bumps the stored revision (and the offer) behind the page's back, as another tab would. */
const changeBehindTheScenes = (page: Page) => page.evaluate(() => {
  const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
  all[0] = { ...all[0], priceCents: 2500, rev: all[0].rev + 1 };
  localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
});

test("[#155 RD-63] a phone decline is recorded against the displayed revision", async ({ page }) => {
  await submit(page);
  await page.getByTestId("phone-caller").fill("Rosa Fuzzy");
  await page.getByTestId("decline-reason").fill("Wrong price");
  await changeBehindTheScenes(page);
  await page.getByTestId("log-phone-decline").click();
  await expect(page.getByTestId("conflict-notice")).toHaveText("Cannot record the decline: this offer changed since it was displayed.");
  expect((await stored(page))[0].rejection).toBeUndefined();
});

test("[#155 RD-64] authorization is recorded against the displayed revision", async ({ page }) => {
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await changeBehindTheScenes(page);
  await page.getByTestId("authorize").click();
  await expect(page.getByTestId("conflict-notice")).toHaveText("Cannot authorize: this offer changed since it was displayed.");
  expect((await stored(page))[0].authorization).toBeUndefined();
});

/** Issue #160: operator copy, store-read checks and form behaviour. */
test("[#160 RD-01] the board labels the link a same-browser preview and no longer claims the restaurant confirms through it", async ({ page }) => {
  await expect(page.getByTestId("confirm-link")).toContainText("Same-browser preview: /studio/confirm?drop=");
  await expect(page.getByTestId("preview-note")).toHaveText("This preview opens only in this browser; it does not work on another device.");
  const text = (await page.locator("body").innerText()).toLowerCase();
  expect(text).not.toContain("confirms in the app through the offer link");
  expect(text).not.toContain("offer confirm link");
});

test("[#160 RD-02] the board states that restaurant confirmation is logged from a phone call, naming the caller", async ({ page }) => {
  await expect(page.getByTestId("phone-log-note")).toHaveText("Restaurant confirmation is logged from the restaurant's phone call: enter the caller's name and log the call here. The restaurant cannot confirm through the preview link.");
});

test("[#160 RD-04] a stored confirmation with no role on the board channel does not show Confirmed", async ({ page }) => {
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    const { role: _r, callerName: _n, ...c } = all[0].confirmation;
    all[0] = { ...all[0], confirmation: { ...c, channel: "board" } };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  });
  await page.reload();
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
});

test("[#160 RD-08] caller name and reason stay in the form until the phone-log save resolves", async ({ page }) => {
  await submit(page);
  await page.evaluate(() => new Promise<void>((granted) => {
    void navigator.locks.request("hellodrop.drops.lock", () => new Promise<void>((release) => {
      (window as unknown as { __release: () => void }).__release = release;
      granted();
    }));
  }));
  await page.getByTestId("phone-caller").fill("Rosa Fuzzy");
  await page.getByTestId("log-phone").click();
  await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "1");
  await expect(page.getByTestId("phone-caller")).toHaveValue("Rosa Fuzzy");
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  await expect(page.getByTestId("phone-caller")).toHaveValue("");
  expect((await stored(page))[0].confirmation.callerName).toBe("Rosa Fuzzy");
});

test("[#160 RD-08] the decline reason also stays until the decline save resolves", async ({ page }) => {
  await submit(page);
  await page.evaluate(() => new Promise<void>((granted) => {
    void navigator.locks.request("hellodrop.drops.lock", () => new Promise<void>((release) => {
      (window as unknown as { __release: () => void }).__release = release;
      granted();
    }));
  }));
  await page.getByTestId("phone-caller").fill("Rosa Fuzzy");
  await page.getByTestId("decline-reason").fill("Out of limes");
  await page.getByTestId("log-phone-decline").click();
  await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "1");
  await expect(page.getByTestId("decline-reason")).toHaveValue("Out of limes");
  await expect(page.getByTestId("phone-caller")).toHaveValue("Rosa Fuzzy");
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  await expect(page.getByTestId("decline-reason")).toHaveValue("");
  await expect(page.getByTestId("phone-caller")).toHaveValue("");
});

test("[#160 RD-09] the preview page flags a stale v parameter, and not a current one", async ({ page }) => {
  await openConfirmPage(page);
  await expect(page.getByTestId("confirm-stale")).toHaveCount(0);
  await page.evaluate(() => { const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!); all[0] = { ...all[0], priceCents: 2500 }; localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all)); });
  await page.reload();
  await expect(page.getByTestId("confirm-page")).toBeVisible();
  await expect(page.getByTestId("confirm-stale")).toContainText("out of date");
});
