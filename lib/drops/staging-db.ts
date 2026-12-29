import {rootCertificates} from "node:tls";
import postgres from "postgres";
import {draftStore,type DraftConnection} from "./studio-db";
import {hostedStudio,hostedRun} from "../simulation/setup-access";

// Public trust anchor from Supabase prod/ssl/prod-ca-2021.crt.
// Retain standard roots for shared pooler endpoints with public certificates.
const supabaseCA=`-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

export async function openStagingConnection(role:"hd_run_app"|"hd_studio_app"){
  const env=process.env;
  const run=role==="hd_run_app";
  if(!(run?hostedRun(env,"staging-site.hellodrop.ai"):hostedStudio(env,"staging-studio.hellodrop.ai")))throw Error("Studio disabled");
  // Transaction pooler. Supply separate parameters so no URL contains credentials.
  const sql=postgres({
    host:env.HD_STUDIO_POOL!, port:6543, database:"postgres",
    user:role+"."+env.HD_STUDIO_REF, password:run?env.HD_RUN_PASSWORD!:env.HD_STUDIO_PASSWORD!,
    ssl:{rejectUnauthorized:true,servername:env.HD_STUDIO_POOL,ca:[...rootCertificates,supabaseCA]}, max:2, prepare:false, fetch_types:false,
    connect_timeout:run?3:8, idle_timeout:15
  });
  const db:DraftConnection={
    async query<T>(statement:string,params:(string|number|Uint8Array)[]){
      // Only fixed server statements, always with bound values.
      const rows=await sql.unsafe<T[]>(statement,params.map(p=>p instanceof Uint8Array?Buffer.from(p):p));
      return {rows};
    },
    close:()=>sql.end({timeout:1})
  };
  try {
    const [identity]=await sql`SELECT current_user AS role, current_database() AS db`;
    if(identity.role!==role||identity.db!=="postgres")throw Error("Wrong Studio database role");
    return db;
  } catch(error){
    await db.close().catch(()=>{});
    throw error;
  }
}

export async function openStagingStudio(){
  return draftStore(await openStagingConnection("hd_studio_app"),"00000000-0000-4000-8000-000000000441",true);
}

export const openRunConnection=()=>openStagingConnection("hd_run_app");
