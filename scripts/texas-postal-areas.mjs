// Regenerate from the Census Bureau 2025 national ZCTA Gazetteer.
// unzip -p 2025_Gaz_zcta_national.zip | node --import tsx scripts/texas-postal-areas.mjs
// https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip
// ZIP tabulation areas are approximate. Use representative points only for discovery.
import {readFileSync,writeFileSync} from "node:fs";
import {closest} from "../lib/feed/locations.ts";
const lines=readFileSync(0,"utf8").trim().split(/\r?\n/);
if(!lines.shift().endsWith("INTPTLAT|INTPTLONG"))throw Error("Unexpected Gazetteer columns");
const rows=[];
for(const line of lines){
  const [zip,,,,,,lat,lng]=line.split("|");
  if(!/^7[5-8]\d{3}$/.test(zip)||!closest({lat:Number(lat),lng:Number(lng)}))continue;
  rows.push('  "' + zip + '": ['+Number(lat).toFixed(3)+', '+Number(lng).toFixed(3)+']');
}
if(!rows.some(r=>r.includes('"75078"')))throw Error("Missing Prosper");
writeFileSync("lib/feed/postal-areas.json","{\n"+rows.join(",\n")+"\n}\n");
