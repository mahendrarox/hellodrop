// Single approved synthetic Saffron Table release. No publish path or client keys.
import type {EnvLike} from "../env/guards";
import {simulation} from "../simulation/config";
import {hostedStudio} from "../simulation/setup-access";
import {openStagingConnection} from "../drops/staging-db";
import {retryable,uuid,type DraftConnection} from "../drops/studio-db";
import {closeTime,instant,issues,isDraft,localTime,type Draft} from "../drops/setup";
import {previewSlide} from "../drops/preview-slide";
import {customerRehearsal} from "./customer-rehearsal";
import {initial,type Batch,type Store} from "./run";

export function runPin(env:EnvLike,host:string){
  if(!customerRehearsal(env,host)||env.LIVE_PAYMENTS!=="off"||env.HD_STUDIO_SETUP!=="1")return;
  const mode=simulation(env);
  if(mode==="pilot"){
    if(host!=="staging-site.hellodrop.ai"||!hostedStudio(env,"staging-studio.hellodrop.ai"))return;
  }else if(mode!=="loopback"||!/^hd-test-[a-zA-Z0-9]{6}$/.test(env.HD_TEST_DIRECTORY??""))return;
  const pin=env.HD_STUDIO_RUN;
  const [id,v]=pin?.split(":")??[];
  if(id&&uuid.test(id)&&v&&/^[1-9]\d{0,8}$/.test(v)&&pin===id+":"+v)return {id,revision:Number(v)};
}
type Pin=NonNullable<ReturnType<typeof runPin>>;
type Row={terms:Draft;approved_at:Date;is_current:boolean;generation:number;state:Partial<Batch>};
const server=globalThis as typeof globalThis & {hdConnected?:()=>Promise<DraftConnection>};
async function start():Promise<DraftConnection>{
  if(simulation(process.env)==="loopback"){
    const name=process.env.HD_TEST_DIRECTORY!;
    if(!/^hd-test-[a-zA-Z0-9]{6}$/.test(name))throw Error("Test store unavailable");
    const [{PGlite},{tmpdir},{join}]=await Promise.all([
      import("@electric-sql/pglite"),import("node:os"),import("node:path")
    ]);
    const db=new PGlite(join(tmpdir(),name));
    await db.exec("SET ROLE hd_studio_app");
    return db;
  }
  return openStagingConnection();
}
export async function connected(host:string){
  const pin=runPin(process.env,host);
  if(!pin)throw Error("Inactive");
  return studioRun(await (server.hdConnected??=retryable(start))(),pin);
}

export function studioRun(db:DraftConnection,{id,revision}:Pin){
  const args=[id,revision];
  async function read(){
    const row=(await db.query<Row>("SELECT * FROM hd_studio.test_snapshot($1,$2)",args)).rows[0];
    if(!row)throw Error("Unapproved");
    const d=row.terms;
    // Explicitly reject anything outside this one tax-inclusive test contract.
    if(!isDraft(d)||issues(d,0).some(Boolean)||d.restaurant!=="Saffron Table"||d.city!=="Prosper"||
      d.name!=="Biryani Test Tray"||d.price!=="32"||d.mode!=="included"||d.limit!=="2"||d.stock!=="20")
      throw Error("Unsupported offer");
    return row;
  }
  const store=(purchase:boolean):Store=>({
    async load(){
      const row=await read(),d=row.terms;
      const start=instant(d.date,d.start)!,end=instant(d.date,d.end)!;
      const batch:Batch={...initial(),...row.state,version:id+":"+revision,quantity:+d.stock,
        confirmed:new Date(row.approved_at).getTime(),opened:localTime(d.opens)!,pickupSlot:{start,end},
        leadMinutes:(start-closeTime(d)!)/60000,paused:!row.is_current};
      return {batch,revision:row.generation};
    },
    async save(batch,expected){
      const {orders,misses,audit,rehearsalReset}=batch;
      const state=JSON.stringify({orders,misses,audit,rehearsalReset});
      const sql="SELECT hd_studio.save_test($1,$2,$3,$4::text::jsonb,$5::text::boolean) AS ok";
      return (await db.query<{ok:boolean}>(sql,[...args,expected,state,String(purchase)])).rows[0].ok;
    }
  });
  return {read,store,
    async media(which:string){
      const row=await read();
      if(!["poster","video"].includes(which))return;
      const key=which==="poster"?row.terms.poster:row.terms.video;
      if(!key)return;
      return (await db.query<{mime:string;bytes:Uint8Array}>("SELECT mime,bytes FROM hd_studio.media WHERE id=$1",[key])).rows[0];
    },
    async card(direct:boolean,now=Date.now()){
      const r=await read(),draft=r.terms;
      // Keep the approved card and its original media through pickup, even
      // after edits. The sale window and current revision gate purchases only.
      if(!direct&&(now<localTime(draft.opens)!||now>=instant(draft.date,draft.end)!))return;
      const {drop,run}=previewSlide({id,revision,draft}).drops[0];
      const media="/api/simulation?run=studio&media=";
      delete run.studioPreview;
      return {drop:{...drop,id:"biryani-test-tray",slug:"biryani-test-tray",restaurant_id:"saffron-table",status:"active" as const},
        run:{...run,id:"studio-"+id+"-"+revision,short_name:"Test Tray",drop_id:"biryani-test-tray",
          poster_url:media+"poster",video_url:draft.video?media+"video":null,
          approved_at:new Date(r.approved_at).toISOString(),approved_by:"staging"}};
    }
  };
}
