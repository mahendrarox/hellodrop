import { expect, type Locator } from "@playwright/test";
import { createHash } from "node:crypto";

export const officialSrc = "/hellodrop.svg";

export async function expectOfficialLogo(surface: Locator, compact=false) {
  const image = surface.locator("image");
  await expect(image).toHaveAttribute("href", compact?"/icon.svg":officialSrc);
  await expect(image).toHaveAttribute("preserveAspectRatio","xMidYMid meet");
  await expect(image).toBeVisible();
  await expect(image).toHaveCSS("clip-path","none");
  await expect(image).toHaveCSS("filter","none");
  const pixels=await image.evaluate(async (el,small)=>{
    const source=new Image();
    source.src=el.getAttribute("href")!;
    await source.decode();
    const canvas=document.createElement("canvas");
    // Both kit SVGs have a viewBox and no fixed intrinsic width.
    canvas.width=small?1144:854;
    canvas.height=small?1274:736;
    const ctx=canvas.getContext("2d")!;
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    const at=(x:number,y:number)=>Array.from(ctx.getImageData(x,y,1,1).data);
    return {edge:at(0,0),white:small?[at(571,650)]:[at(178,209),at(152,475),at(434,435)],
      red:small?[at(200,500),at(910,1140)]:[at(307,121),at(507,436),at(634,629)]};
  },compact);
  expect(pixels.edge[3]).toBe(0);
  for(const point of pixels.white)expect(point).toEqual([255,255,255,255]);
  for(const point of pixels.red)expect(point).toEqual([229,9,20,255]);
}

export function expectOfficialFavicon(svg:string) {
  expect(svg).toContain('viewBox="9.0 268.6 1143.9 1273.9"');
  expect(createHash("sha256").update(svg).digest("hex")).toBe(
    "ca74593aac9958a17b5cca0a070e6f4f3f5e89bf897922f576116b4f285a9edc"
  );
}
