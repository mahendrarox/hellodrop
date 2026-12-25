import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const up = readFileSync('db/slice1/001_studio.up.sql','utf8');
const down = readFileSync('db/slice1/001_studio.down.sql','utf8');
const legacy = readFileSync('db/staging/399_pilot.sql','utf8');
const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const save = 'SELECT hd_studio.save_draft($1,$2,$3,$4)';

test('Studio migration contracts', async t => {
  const db = new PGlite();
  try {
    await db.exec('CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;');
    await db.exec(legacy);
    await db.query("INSERT INTO hd_pilot_runs VALUES (1, repeat('0',64), 0, $1)", [
      JSON.stringify({orders:[{code:'legacy-code',pass:'original-qr',status:'paid'}]})
    ]);
    await db.exec(up);
    await t.test('[#432 RD-03] empty rollback preserves the original paid-pass payload', async () => {
      await db.exec(down);
      const row = await db.query('SELECT batch FROM hd_pilot_runs');
      assert.deepEqual(row.rows,[{batch:{orders:[{code:'legacy-code',pass:'original-qr',status:'paid'}]}}]);
      await db.exec(up);
    });
    await t.test('[#432 RD-01] drafts retain separate versioned defaults', async () => {
      await db.query('INSERT INTO hd_studio.restaurant VALUES ($1,$2),($3,$4)',[a,'{"price":25}',b,'{"price":45}']);
      for(const id of [a,b]) await db.query(save,[id,id,0,'{}']);
      await db.exec("UPDATE hd_studio.restaurant SET defaults='{}'");
      await db.query(save,[a,a,1,'{"unit":"box"}']);
      const versions=await db.query('SELECT terms FROM hd_studio.drop_version ORDER BY drop_id,revision');
      assert.deepEqual(versions.rows,[{terms:{price:25}},{terms:{price:25,unit:'box'}},{terms:{price:45}}]);
    });
    await t.test('[#432 RD-02] scoped confirmation, stale saves and direct client writes', async () => {
      await db.exec('SET ROLE service_role');
      await assert.rejects(db.query(save,[a,a,1,'{}']),/This Drop changed. Reload/);
      await assert.rejects(db.query(save,[b,a,2,'{}']),/This Drop changed. Reload/);
      assert.deepEqual((await db.query('SELECT * FROM hd_studio.read_draft($1,$2)',[b,a])).rows,[]);
      await db.query('SELECT hd_studio.confirm_draft($1,$1,2,$1)',[a]);
      assert.deepEqual((await db.query('SELECT restaurant_confirmed FROM hd_studio.read_draft($1,$1)',[a])).rows,[{restaurant_confirmed:true}]);
      await db.exec('RESET ROLE; SET ROLE anon');
      await assert.rejects(db.query(save,[a,a,2,'{}']),/permission denied/);
      await db.exec('RESET ROLE');
      assert.deepEqual((await db.query('SELECT id FROM hd_studio.customer_order')).rows,[]);
    });
  } finally { await db.close(); }
});
