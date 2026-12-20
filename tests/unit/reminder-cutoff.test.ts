import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { END } from "../e2e/fixtures/instants";
import { POST } from "../../app/api/reminders/route";
import { REMINDER_SCOPE } from "../../lib/alerts/reminders-shared";
import { saveReminder } from "../../lib/alerts/reminders";

test("[#354 RD-02] [#354 RD-03] expired and crossing requests never modify the file", async t => {
  const old = process.env.REMINDERS_FILE;
  const dir = mkdtempSync(join(tmpdir(),"reminder-cutoff-"));
  const file = join(dir,"reminders.json");
  process.env.REMINDERS_FILE = file;
  t.after(() => {
    if (old === undefined) delete process.env.REMINDERS_FILE;
    else process.env.REMINDERS_FILE = old;
    rmSync(dir,{recursive:true,force:true});
  });
  let now = END-1;
  const date = t.mock.method(Date,"now",()=>now);
  const submit = (phone:string, consent=true) => POST(new Request("http://localhost/api/reminders",{
    method:"POST",body:JSON.stringify({scope:REMINDER_SCOPE,phone,consent})
  }));
  assert.equal((await submit("2145550101")).status,200);
  const snapshot = readFileSync(file,"utf8");
  assert.equal(JSON.parse(snapshot)[0].consentAt,new Date(END-1).toISOString());
  assert.equal((await submit("2145550101")).status,200);
  for (now of [END,END+1]) {
    for (const phone of ["2145550101","2145550102"]) {
      const r = await submit(phone);
      assert.equal(r.status,410);
      assert.deepEqual(await r.json(),{ok:false,error:"This Drop has ended."});
    }
    assert.equal((await submit("bad")).status,400);
    assert.equal((await submit("2145550102",false)).status,400);
  }
  let reads = 0;
  date.mock.mockImplementation(() => ++reads <= 2 ? END-1 : END);
  assert.equal(saveReminder("+12145550102"),"expired");
  assert.equal(readFileSync(file,"utf8"),snapshot);
});
