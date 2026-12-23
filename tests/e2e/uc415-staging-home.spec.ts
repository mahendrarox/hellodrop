import { expect, test } from "@playwright/test";

const customerSite = "https://staging-site.hellodrop.ai";
const stagingHost = { Host: "staging.hellodrop.ai" };

test("[#415 RD-01] D-1 D-22 S-3 T-3 staging homepage opens the existing private feed", async ({request}) => {
  const response = await request.get("/", {headers: stagingHost, maxRedirects: 0});
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe(customerSite + "/prosper");
});

test("[#415 RD-02] A-2 A-8 T-42 T-63 each creator and exact dish keep their destinations and query", async ({request}) => {
  for (const path of ["/from/maya", "/from/leo", "/prosper/saffron-table/biryani", "/prosper/saffron-table/thali"]) {
    const response = await request.get(path + "?utm_source=creator%20link", {headers: stagingHost, maxRedirects: 0});
    expect(response.status()).toBe(307);
    const next = new URL(response.headers().location);
    expect(next.origin).toBe(customerSite);
    expect(next.pathname).toBe(path);
    expect(next.searchParams.get("utm_source")).toBe("creator link");
  }
});

test("[#415 RD-03] S-3 X-7 T-3 T-8 only the marketing staging host forwards customer routes", async ({request}) => {
  for (const host of ["www.hellodrop.ai", "staging-site.hellodrop.ai", "stagingXhellodropYai"]) {
    const response = await request.get("/", {headers:{Host:host}, maxRedirects:0});
    expect(response.status()).toBe(200);
    expect(response.headers().location).toBeUndefined();
  }
  for (const path of ["/from/unassigned", "/studio", "/r/fuzzys-taco-shop"]) {
    const response = await request.get(path, {headers:stagingHost, maxRedirects:0});
    expect(response.headers().location ?? "").not.toContain(customerSite);
  }
});
