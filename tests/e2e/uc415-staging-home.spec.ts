import { expect, test } from "@playwright/test";

const customerSite = "https://staging-site.hellodrop.ai";
const stagingHost = { Host: "staging.hellodrop.ai" };

test("[#415 RD-01] D-1 D-22 S-3 T-3 staging homepage opens the existing private feed", async ({request}) => {
  const response = await request.get("/", {headers: stagingHost, maxRedirects: 0});
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe(customerSite + "/prosper");
});

test("[#415 RD-02] A-2 A-8 T-42 T-63 each creator and exact dish keep their destinations and query", async ({request}) => {
  for (const path of ["/from/maya", "/from/leo", "/prosper/saffron-table/biryani"]) {
    const response = await request.get(path + "?utm_source=creator%20link", {headers: stagingHost, maxRedirects: 0});
    expect(response.status()).toBe(307);
    const next = new URL(response.headers().location);
    expect(next.origin).toBe(customerSite);
    expect(next.pathname).toBe(path);
    expect(next.searchParams.get("utm_source")).toBe("creator link");
  }
});

test("[#415 RD-03] S-3 X-7 T-3 T-8 only the marketing staging host forwards customer routes", async ({request}) => {
  for (const host of ["www.hellodrop.ai", "studio.hellodrop.ai", "stagingXhellodropYai"]) {
    const response = await request.get("/", {headers:{Host:host}, maxRedirects:0});
    expect(response.status()).toBe(503);
    expect(await response.text()).toBe("");
    expect(response.headers().location).toBeUndefined();
  }
  const customer = await request.get("/", {headers:{Host:"staging-site.hellodrop.ai"}, maxRedirects:0});
  expect(customer.headers().location ?? "").not.toContain(customerSite);
  const fixture = await request.get("/?p1a=taco", {headers:stagingHost, maxRedirects:0});
  expect(fixture.status()).toBe(503);
  expect(await fixture.text()).not.toContain('data-testid="p1a-slide"');
  const namedFixture = await request.get("/prosper/saffron-table/thali", {headers:stagingHost, maxRedirects:0});
  expect(namedFixture.status()).toBe(503);
  expect(namedFixture.headers().location).toBeUndefined();
  expect(await namedFixture.text()).not.toContain("Thali for Two");
  for (const path of ["/from/unassigned", "/studio", "/r/fuzzys-taco-shop"]) {
    const response = await request.get(path, {headers:stagingHost, maxRedirects:0});
    expect(response.headers().location ?? "").not.toContain(customerSite);
  }
});

// Resolve only the marketing hostname to the actual local Next server. Capture
// the receiving navigation so CI never needs credentials or an external site.
test("[#415 RD-03] [#415 RD-02] S-3 X-7 A-8 T-3 T-8 T-42 phone and tablet follow the staging entrance and creator link", async ({playwright, request, baseURL}) => {
  const browser = await playwright.chromium.launch();
  try {
    const port = new URL(baseURL!).port;
    for (const viewport of [{width:390,height:844}, {width:820,height:1180}]) {
      const context = await browser.newContext({viewport, hasTouch:true, isMobile:true});
      const page = await context.newPage();
      // Intercept both navigation hops, including the browser-followed redirect.
      const session = await context.newCDPSession(page);
      const entrance = "http://staging.hellodrop.ai:" + port;
      await session.send("Fetch.enable", {patterns: [
        {urlPattern: entrance + "/*"}, {urlPattern: customerSite + "/*"},
      ]});
      session.on("Fetch.requestPaused", async ({requestId, request: navigation}) => {
        const url = new URL(navigation.url);
        if (url.origin === entrance) {
          const response = await request.get(url.pathname + url.search, {
            headers: stagingHost, maxRedirects: 0,
          });
          await session.send("Fetch.fulfillRequest", {
            requestId, responseCode: response.status(), responseHeaders: response.headersArray(),
            body: (await response.body()).toString("base64"),
          });
          return;
        }
        await session.send("Fetch.fulfillRequest", {
          requestId, responseCode: 200, responseHeaders: [{name: "Content-Type", value: "text/plain"}],
          body: Buffer.from("Customer destination").toString("base64"),
        });
      });
      for (const [entry, destination] of [["/", "/prosper"], ["/from/maya?utm_source=test", "/from/maya?utm_source=test"]]) {
        await page.goto("http://staging.hellodrop.ai:" + port + entry);
        await expect(page).toHaveURL(customerSite + destination);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
