import { expect, type Locator } from "@playwright/test";
import { createHash } from "node:crypto";

export const officialSrc = "/feed-preview/hellodrop.jpg";

// Check visible artwork instead of the old SVG's individual letters and paths.
export async function expectOfficialLogo(surface: Locator) {
  const image = surface.locator("image");
  await expect(image).toHaveAttribute("href", officialSrc);
  await expect(image).toBeVisible();
  const pixels = await image.evaluate(async el => {
    const source = new Image();
    source.src = el.getAttribute("href")!;
    await source.decode();
    const canvas = document.createElement("canvas");
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(source, 0, 0);
    const colour = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
    return {
      size: [canvas.width, canvas.height], clip: getComputedStyle(el).clipPath,
      white: [colour(236,255), colour(210,521), colour(492,481)], // h, D and O
      red: [colour(365,167), colour(565,482), colour(692,675)], // bubble, droplet and tail
    };
  });
  expect(pixels.size).toEqual([1057, 803]);
  expect(pixels.clip).toMatch(/^path\(/);
  for (const rgb of pixels.white) expect(Math.min(...rgb)).toBeGreaterThan(220);
  for (const [r, g, b] of pixels.red) {
    expect(r).toBeGreaterThan(200);
    expect(Math.max(g, b)).toBeLessThan(90);
  }
}

export function expectOfficialFavicon(svg: string) {
  expect(svg).toContain('xlink:href="data:image/png;base64,');
  expect(createHash("sha256").update(svg).digest("hex")).toBe(
    "7498bf143d76250fcce9fc6bcd31e4dd11ba0c0557b16fa49c2909031d6c16b1"
  );
}
