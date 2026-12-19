// Independent oracle for the legacy offer. Do not import product metadata.
export const UPCOMING = "2026-12-13T15:00:00.000Z";
export const END = Date.parse("2026-12-18T02:00:00.000Z");
export const port = Number(process.env.PORT || 3000);
export const origin = (offset: number) => "http://127.0.0.1:" + (port + offset);
export const paths = ["/", "/d/fuzzys-taco-shop-drop-1", "/r/fuzzys-taco-shop"];
