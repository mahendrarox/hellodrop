import { notFound } from "next/navigation";
import { stagingPreviewAllowed, previewSettings } from "../../lib/feed/preview";
import { dishFixtures } from "../../lib/feed/dish-fixtures";
import { selectDrop } from "../../lib/feed/dish-selection";
import { FIXTURE_NOW } from "../../lib/feed/fixtures";
import { DishFeed } from "./dish-feed";

export const dynamic = "force-dynamic";
export const metadata = {title:"HelloDrop · Dish preview",robots:{index:false,follow:false}};

export default async function Preview({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  if (!stagingPreviewAllowed(process.env)) notFound();
  const rows = dishFixtures();
  const {area,drop} = await searchParams;
  const target = rows.find(r=>r.entry.drop.id===drop);
  const chosenArea = rows.find(r=>r.slide.area.slug===area)?.slide.area.slug ?? null;
  const initial = selectDrop(rows,undefined,{id:target?.entry.drop.id,
    area:target && target.slide.area.slug!==chosenArea ? null : chosenArea});
  return <DishFeed rows={rows} initial={initial} now={FIXTURE_NOW} settings={previewSettings(process.env)}/>;
}
