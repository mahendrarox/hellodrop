import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {openStudio} from "../../lib/drops/studio-db";
import {empty} from "../../lib/drops/setup";
test("[#437 RD-01] R-20 S-3 local saved versions survive readers and only one concurrent edit wins",async()=>{
  const db=await openStudio();
  try {
    const id=randomUUID();
    const draft={...empty,restaurant:"Test Kitchen",name:"Biryani Family Tray"};
    const first=await db.save({id,revision:0,draft});
    assert.deepEqual(await db.read(id),first);
    const attempts=await Promise.allSettled(["Pizza","Rice"].map(name=>db.save({...first,draft:{...draft,name}})));
    assert.equal(attempts.filter(r=>r.status==="fulfilled").length,1);
    assert.match(String(attempts.find(r=>r.status==="rejected")?.reason),/This Drop changed/);
    assert.equal((await db.read(id))?.revision,2);
    assert.equal((await db.list()).length,1);
    const file=await db.upload("image/jpeg",new Uint8Array([1,2,3]));
    assert.deepEqual(Array.from((await db.media(file)).bytes),[1,2,3]);
  } finally {await db.close();}
});
