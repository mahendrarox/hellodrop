// Server-only, disposable single-process PostgreSQL for local Studio rehearsals.
// No driver configuration, remote URL, service key or hosted migration path.
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {practiceRun} from "./practice-run";
import type {StudioListRow} from "./studio-list";
import {closeTime,issues,readyOffer,type Draft} from "./setup";

export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export interface Saved {id:string; revision:number; draft:Draft}
export type Decision="submit"|"confirm"|"publish";
export type Offer=Saved & {sent_at:Date|null;confirmed_at:Date|null;approved_at:Date|null};
export async function openStudio() {
  const {PGlite}=await import("@electric-sql/pglite");
  const db=new PGlite();
  // One synthetic Studio workspace. Restaurant identity is draft content until onboarding.
  const scope=randomUUID();
  // One test principal per separately authenticated role for the life of this DB.
  const actors={submit:randomUUID(),confirm:randomUUID(),publish:randomUUID()};
  try {
    await db.exec("CREATE ROLE service_role");
    await db.exec(await readFile("db/slice1/001_studio.up.sql","utf8"));
    await db.exec(await readFile("db/slice1/003_publication.up.sql","utf8"));
    await db.query("INSERT INTO hd_studio.restaurant(id) VALUES ($1)",[scope]);
    await db.exec(`
      CREATE TABLE hd_studio.media(id uuid PRIMARY KEY, mime text NOT NULL, bytes bytea NOT NULL);
      GRANT SELECT, INSERT ON hd_studio.media TO service_role;
      CREATE TABLE hd_studio.video_prefix(id uuid PRIMARY KEY,bytes bytea NOT NULL CHECK(octet_length(bytes)=4000000),
        expires timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '15 minutes'));
      GRANT SELECT, INSERT, DELETE ON hd_studio.video_prefix TO service_role;
      CREATE VIEW hd_studio.index AS
        SELECT d.restaurant_id, d.id, d.revision, v.terms->>'name' AS name, v.terms->>'restaurant' AS restaurant, v.created_at
        FROM hd_studio.drop_draft d JOIN hd_studio.drop_version v ON v.drop_id=d.id AND v.revision=d.revision;
      GRANT SELECT ON hd_studio.index TO service_role;
      CREATE TABLE hd_studio.practice_runs(
        restaurant_id uuid NOT NULL, drop_id uuid NOT NULL, revision integer NOT NULL,
        approved jsonb NOT NULL, state jsonb NOT NULL,
        PRIMARY KEY (restaurant_id,drop_id,revision),
        FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.publication(drop_id,revision)
      );
      GRANT SELECT, INSERT, UPDATE(state) ON hd_studio.practice_runs TO service_role;
      SET ROLE service_role;
    `);
  }catch(error){await db.close().catch(()=>{});throw error;}
  return {
    practice:(id:string,revision:number)=>practiceRun(db,scope,id,revision),
    async offers(restaurant:string){
      return (await db.query<Offer>("SELECT * FROM hd_studio.current_offer WHERE restaurant_id=$1 AND draft->>'restaurant'=$2 ORDER BY sent_at DESC,id",[scope,restaurant])).rows;
    },
    async audit(id:string){
      return (await db.query<{actor:string;decided_at:Date;channel:string;revision:number}>("SELECT * FROM hd_studio.decision_audit WHERE drop_id=$1 ORDER BY decided_at",[id])).rows;
    },
    async decide(restaurant:string,id:string,revision:number,action:Decision){
      const row=(await db.query<Offer>("SELECT * FROM hd_studio.current_offer WHERE restaurant_id=$1 AND id=$2 AND revision=$3",[scope,id,revision])).rows[0];
      if(!row||row.draft.restaurant!==restaurant)throw Error("This Drop changed. Reload.");
      if(issues(row.draft,Date.now()).some(Boolean))throw Error("Invalid offer");
      await db.query("SELECT hd_studio.decide($1,$2,$3,$4,$5,$6)",[scope,id,revision,action,actors[action],new Date(closeTime(row.draft)!).toISOString()]);
    },
    ...draftStore(db,scope)
  };
}

export type DraftConnection = {
  query<T>(sql:string,params:(string|number|Uint8Array)[]):Promise<{rows:T[]}>;
  close():Promise<void>;
};

export function draftStore(db:DraftConnection,scope:string,singleWindow=false) {
  return {
    close:()=>db.close(),
    async archive(id:string,revision:number){
      const result=await db.query<{archived:boolean}>("SELECT hd_studio.archive_drop($1,$2,$3) AS archived",[scope,id,revision]);
      return result.rows[0]?.archived===true;
    },
    async list(){
      return (await db.query<Record<string,unknown>>("SELECT id,name,restaurant,revision FROM hd_studio.index WHERE restaurant_id=$1 ORDER BY created_at DESC,id",[scope])).rows;
    },
    // #535 RD-05: one statement, one current-revision snapshot. The existing
    // workspace-scoped index and read function exclude archived rows. Never
    // serialize the draft terms, phone, media IDs or money/approval history.
    async listSummary():Promise<StudioListRow[]>{
      const {rows}=await db.query<Omit<StudioListRow,"status"|"remaining">>(`
        SELECT i.id,i.revision,
          coalesce(r.terms->>'name','') AS name,
          coalesce(r.terms->>'restaurant','') AS restaurant,
          coalesce(r.terms->>'address','') AS address,
          coalesce(r.terms->>'city','') AS city,
          coalesce(r.terms->>'date','') AS date,
          coalesce(r.terms->>'start','') AS "start",
          coalesce(r.terms->>'end','') AS "end",
          coalesce(r.terms->>'price','') AS price,
          coalesce(r.terms->>'stock','') AS stock
        FROM hd_studio.index i
        CROSS JOIN LATERAL hd_studio.read_draft($1,i.id) r
        WHERE i.restaurant_id=$1 AND r.revision=i.revision
        ORDER BY i.created_at DESC,i.id
      `,[scope]);
      // Publication/stock is a different authority. Do not call an
      // incomplete or unavailable publication snapshot "Draft" or "0 left".
      return rows.map(row=>({...row,status:"unknown",remaining:null}));
    },
    async read(id:string){
      const row=(await db.query<{revision:number; terms:Draft}>("SELECT * FROM hd_studio.read_draft($1,$2)",[scope,id])).rows[0];
      return row ? {id,revision:row.revision,draft:row.terms}:null;
    },
    async save({id,revision,draft}:Saved) {
      // Only the server chooses this operation, never a request flag.
      const statement=singleWindow&&readyOffer(draft)
        ?"SELECT hd_studio.save_checked_offer($1,$2,$3,$4::text::jsonb) AS revision"
        :"SELECT hd_studio.save_draft($1,$2,$3,$4::text::jsonb) AS revision";
      const row=(await db.query<{revision:number}>(statement,
        [scope,id,revision,JSON.stringify(draft)])).rows[0];
      return {id,revision:row.revision,draft};
    },
    async startVideo(bytes:Uint8Array){
      const id=randomUUID();
      await db.query("DELETE FROM hd_studio.video_prefix WHERE expires<=clock_timestamp()",[]);
      await db.query("INSERT INTO hd_studio.video_prefix(id,bytes) VALUES ($1,$2)",[id,bytes]);
      return id;
    },
    // Consume once, including across function instances. An interrupted
    // upload can be retried from the original file and never becomes media.
    async takeVideo(id:string){
      const result=await db.query<{bytes:Uint8Array}>(
        "DELETE FROM hd_studio.video_prefix WHERE id=$1 AND expires>clock_timestamp() RETURNING bytes",[id]);
      return result.rows[0]?.bytes;
    },
    async mediaType(id:string){
      return (await db.query<{mime:string}>("SELECT mime FROM hd_studio.media WHERE id=$1",[id])).rows[0]?.mime;
    },
    async upload(mime:string,bytes:Uint8Array){
      const id=randomUUID();
      await db.query("INSERT INTO hd_studio.media VALUES ($1,$2,$3)",[id,mime,bytes]);
      return id;
    },
    async media(id:string){
      return (await db.query<{mime:string;bytes:Uint8Array}>("SELECT mime,bytes FROM hd_studio.media WHERE id=$1",[id])).rows[0];
    }
  };
}

// Share only the current initialization. A transient failure must be retryable.
export function retryable<T>(start:()=>Promise<T>){
  let current:Promise<T>|undefined;
  return ()=>current??=start().catch(error=>{current=undefined;throw error;});
}

const server=globalThis as typeof globalThis & {hdLocalDrafts?:typeof openStudio};
export function studioDatabase(){return (server.hdLocalDrafts??=retryable(openStudio))();}
