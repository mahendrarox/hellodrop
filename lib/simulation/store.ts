import {get,put,BlobPreconditionFailedError} from "@vercel/blob";
import type {Store,Run} from "./ledger";

const path="checkout-simulation/v1/saffron-table.json";
export const durable:Store={
  async load(){
    const file=await get(path,{access:"private",useCache:false});
    if(!file)return null;
    if(file.statusCode!==200||!file.blob.etag)throw Error("Unreadable inventory");
    const run:Run=await new Response(file.stream).json();
    if(!Array.isArray(run?.claims)||!Array.isArray(run.misses)||
      (run.start===null?run.claims.length>0:!Number.isSafeInteger(run.start)))
      throw Error("Invalid inventory");
    return {run,etag:file.blob.etag};
  },
  async save(run,etag){
    try{
      await put(path,JSON.stringify(run),{access:"private",contentType:"application/json",
        addRandomSuffix:false,...(etag?{ifMatch:etag}:{allowOverwrite:false})});
      return true;
    }catch(e){
      if(e instanceof BlobPreconditionFailedError)return false;
      // A first writer may have created the object between read and create.
      if(!etag&&await durable.load())return false;
      throw e;
    }
  }
};

// Used exclusively by a loopback Next process spawned by Playwright.
let local:{run:Run;etag:string}|undefined;
export const loopback:Store={
  async load(){return structuredClone(local??null);},
  async save(run,etag){
    if(etag!==local?.etag)return false;
    local={run:structuredClone(run),etag:crypto.randomUUID()};
    return true;
  }
};
