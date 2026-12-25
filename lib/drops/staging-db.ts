import postgres from "postgres";
import {draftStore,type DraftConnection} from "./studio-db";
import {hostedStudio} from "../simulation/setup-access";

export async function openStagingStudio(){
  const env=process.env;
  if(!hostedStudio(env,"staging-studio.hellodrop.ai"))throw Error("Studio disabled");
  // Transaction pooler. Supply separate parameters so no URL contains credentials.
  const sql=postgres({
    host:env.HD_STUDIO_POOL!, port:6543, database:"postgres",
    user:"hd_studio_app."+env.HD_STUDIO_REF, password:env.HD_STUDIO_PASSWORD!,
    ssl:{rejectUnauthorized:true}, max:2, prepare:false, fetch_types:false,
    connect_timeout:8, idle_timeout:15
  });
  const db:DraftConnection={
    async query<T>(statement:string,params:(string|number|Uint8Array)[]){
      // Only fixed statements from draftStore, always with bound values.
      const rows=await sql.unsafe<T[]>(statement,params.map(p=>p instanceof Uint8Array?Buffer.from(p):p));
      return {rows};
    },
    close:()=>sql.end({timeout:1})
  };
  try {
    const [identity]=await sql`SELECT current_user AS role, current_database() AS db`;
    if(identity.role!=="hd_studio_app"||identity.db!=="postgres")throw Error("Wrong Studio database role");
    return draftStore(db,"00000000-0000-4000-8000-000000000441");
  } catch(error){
    await db.close().catch(()=>{});
    throw error;
  }
}
