// Server-only, private disposable test adapters. Never take a staff principal,
// browser ID, navigation classification or media inspection from request JSON.

import { resolveEnv, type EnvLike } from "../env/guards";
import type { SqlCandidateConnection as Connection } from "../commerce/sql-checkout-store-candidate";
import { handle, normalizeTag } from "./links";
export type Store = { transaction<T>(fn: (c: Connection) => Promise<T>): Promise<T> };
export async function hashBrowser(browser:string){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(browser));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
export function queries(c: Connection) {
  const rows = async (sql: string, ...args: unknown[]) => (await c.query(sql, args)).rows;
  async function one(sql: string, ...args: unknown[]) {
    return (await rows(sql, ...args))[0];
  }
  async function must(sql: string, ...args: unknown[]) {
    const r = await one(sql, ...args);
    if (!r) throw new Error("Unavailable or not authorized");
    return r;
  }
  return { rows, one, must };
}
type Media = {
  kind: "website" | "social";
  asset: string;
  seconds: number;
  bytes: number;
  width: number;
  height: number;
  disclosed: boolean;
  authentic: boolean;
};
const current = `select distinct on (d.id) d.id,d.slug,b.id run_id,b.quantity,r.area_id,a.slug||'/'||r.slug||'/'||d.slug path,
 x.metro,p.new_fee,p.repeat_fee from hd_inventory.drops d join hd_inventory.restaurants r on r.id=d.restaurant_id
 join hd_inventory.areas a on a.id=r.area_id join hd_creator.markets x on x.area=a.id
 join hd_inventory.drop_runs b on b.drop_id=d.id left join hd_creator.policies p on p.run_id=b.id and p.version=b.offer_version
 where d.status='active' and b.cancelled_at is null and b.closes_at>now() and b.approved_version=b.offer_version
 order by d.id,b.opens_at,b.id`;
export function pilot(store: Store, env: EnvLike) {
  if (resolveEnv(env) !== "staging" || env.CREATOR_PROGRAM_ENABLED !== "on")
    throw new Error("Creator pilot disabled");
  const tx = <T>(fn: (q: ReturnType<typeof queries>) => Promise<T>) =>
    store.transaction(async (c) => {
      const q = queries(c);
      await q.must("select 1 from hd_creator.control where enabled for share");
      return fn(q);
    });
  const creator = async (q: ReturnType<typeof queries>, browser: string) =>
    q.must(
      `select id,handle,metros,terms from hd_creator.accounts
   where customer=hd_creator.identity_for($1) and status='active' for share`,
      await hashBrowser(browser),
    );
  return {
    signup: (
      browser: string,
      name: string,
      display: string,
      social: string,
      area: string,
      independent: boolean,
    ) =>
      tx(async (q) => {
        if (independent !== true || !display.trim() || !social.trim())
          throw new Error("Creator declaration required");
        return (
          await q.must(
            `insert into hd_creator.accounts(customer,handle,display_name,social,area,independent)
      values(hd_creator.identity_for($1),$2,$3,$4,$5,true) returning id`,
            await hashBrowser(browser),
            handle(name),
            display,
            social,
            area,
          )
        ).id as string;
      }),
    catalog: (browser: string) =>
      tx(async (q) => {
        const a = await creator(q, browser);
        return q.rows(
          `select slug,run_id,new_fee,repeat_fee from (${current}) b where metro=any($1::text[]) and new_fee is not null`,
          a.metros,
        );
      }),
    tag: (browser: string, run: string) =>
      tx(async (q) => {
        const a = await creator(q, browser);
        const b = await q.must(
          `select * from (${current}) b where run_id=$1 and metro=any($2::text[]) and new_fee is not null`,
          run,
          a.metros,
        );
        await q.must("select id from hd_inventory.drops where id=$1 for update", b.id);
        if (
          !(await q.one(
            "select 1 from hd_creator.tags where creator=$1 and drop_id=$2 and active",
            a.id,
            b.id,
          ))
        ) {
          const { n } = await q.must(
            `select count(*) n from hd_creator.tags t join hd_creator.accounts a on a.id=t.creator
        where t.active and a.status='active' and drop_id=$1`,
            b.id,
          );
          if (Number(n) >= Math.ceil(Number(b.quantity) / 10)) throw new Error("Full for this run");
          await q.rows(
            `insert into hd_creator.tags(creator,drop_id) values($1,$2)
         on conflict(creator,drop_id) do update set active=true`,
            a.id,
            b.id,
          );
        }
        return q.must("select keyword,$2::text slug from hd_creator.keywords where drop_id=$1", b.id, b.slug);
      }),
    remove: (browser: string, drop: string) =>
      tx(async (q) => {
        const a = await creator(q, browser);
        await q.must(
          "update hd_creator.tags set active=false where creator=$1 and drop_id=$2 returning 1",
          a.id,
          drop,
        );
      }),
    confirm: (browser: string, run: string) =>
      tx(async (q) => {
        const a = await creator(q, browser);
        await q.must(
          `update hd_creator.tags set reconfirm=false where active and creator=$1 and drop_id=
       (select id from (${current}) d where run_id=$2) returning 1`,
          a.id,
          run,
        );
      }),
    upload: (browser: string, drop: string, file: Media) =>
      tx(async (q) => {
        const a = await creator(q, browser),
          web = file.kind === "website";
        if (
          !file.asset.trim() ||
          ![file.seconds, file.bytes, file.width, file.height].every((n) => Number.isFinite(n) && n > 0) ||
          file.width >= file.height ||
          file.bytes > 30000000 ||
          file.seconds < (web ? 6 : 10) ||
          file.seconds > (web ? 10 : 20) ||
          file.authentic !== true ||
          (!web && file.disclosed !== true)
        )
          throw new Error("Invalid creator media");
        await q.must(
          "select 1 from hd_creator.tags where active and creator=$1 and drop_id=$2 for update",
          a.id,
          drop,
        );
        await q.rows(
          "update hd_creator.media set state='replaced' where creator=$1 and drop_id=$2 and kind=$3",
          a.id,
          drop,
          file.kind,
        );
        return (
          await q.must(
            "insert into hd_creator.media(creator,drop_id,kind,asset,terms) values($1,$2,$3,$4,$5) returning id",
            a.id,
            drop,
            file.kind,
            file.asset,
            a.terms,
          )
        ).id as string;
      }),
    // Server mints an opaque ticket once for an established external gesture.
    qualify: (
      browser: string,
      path: string,
      cause: "external" | "reload" | "bot" | "internal" | "prefetch" | "direct",
    ) =>
      tx(async (q) => {
        if (cause !== "external") return null;
        return (
          await q.must(
            "insert into hd_creator.navigation(browser_hash,path) values($1,$2) returning id",
            await hashBrowser(browser),
            path,
          )
        ).id as string;
      }),
    open: (
      browser: string,
      path: string,
      ticket: string | null,
      platform: string,
      channel?: unknown,
      asset?: unknown,
    ) =>
      tx(async (q) => {
        const parts = /^\/@([a-z0-9_]{3,24})(?:\/([a-z0-9-]+))?$/.exec(path);
        if (!parts) return { redirect: "/" };
        const [, name, slug] = parts;
        const plain = slug ? await q.one(`select path from (${current}) d where slug=$1`, slug) : undefined;
        const redirect = plain ? "/" + plain.path : "/";
        const a = await q.one(
          "select id,metros from hd_creator.accounts where handle=$1 and status='active' for share",
          name,
        );
        if (!a) return { redirect };
        const feed = await q.rows(
          `select d.slug,d.path,d.run_id,d.id,case when t.reconfirm then null else w.asset end video
       from (${current}) d join hd_creator.tags t on d.id=t.drop_id and t.active
       left join hd_creator.media w on w.creator=t.creator and w.drop_id=t.drop_id and w.kind='website' and w.state='approved'
       where t.creator=$1 and d.metro=any($2::text[]) order by (d.slug=$3) desc,d.slug`,
          a.id,
          a.metros,
          slug ?? null,
        );
        if (slug && feed[0]?.slug !== slug) return { redirect };
        const hash = await hashBrowser(browser);
        const valid =
          ticket &&
          (await q.one(
            `delete from hd_creator.navigation where id=$1 and browser_hash=$2 and path=$3 and expires_at>clock_timestamp() returning id`,
            ticket,
            hash,
            path,
          ));
        if (!valid) return { feed };
        const visit = (
          await q.must(
            `insert into hd_creator.visits(navigation,browser_hash,customer,creator,origin_drop,metros,platform,channel,asset)
       values($1,$2,hd_creator.identity_for($2),$3,$4,$5,$6,$7,$8) returning id`,
            ticket,
            hash,
            a.id,
            slug ? feed[0].id : null,
            a.metros,
            normalizeTag(platform) ?? "other",
            normalizeTag(channel),
            normalizeTag(asset),
          )
        ).id as string;
        return {
          feed,
          visit,
          cookies: [
            `hd_visitor=${browser}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`,
            `hd_visit=${visit}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400`,
          ],
        };
      }),
    fallback: (browser: string, ref: string) =>
      tx(
        async (q) =>
          !!(await q.one(
            "select 1 from hd_creator.visits where browser_hash=$1 and id=$2 and qualified_at>now()-interval '24 hours'",
            await hashBrowser(browser),
            ref,
          )),
      ),
    dashboard: (browser: string) =>
      tx(async (q) => {
        const a = await creator(q, browser);
        const results = await q.rows(
          `with metrics as (
       select origin_drop as drop_id,1 opens,0 claims,0 used,0 fresh,0 repeat_buyers,null::text state,0 cents
       from hd_creator.visits where creator=$1
       union all select b.drop_id,0,1,(r.claim_id is not null)::int,(e.first_sale and c.verified_buyer is not null)::int,
         (not e.first_sale and c.verified_buyer is not null)::int,e.state,e.cents
       from hd_creator.earnings e join hd_inventory.claims c on c.id=e.claim join hd_inventory.drop_runs b on b.id=e.run_id
       left join hd_inventory.redemption_records r on r.claim_id=e.claim where e.creator=$1)
       select d.slug,grouping(d.slug) total,state,sum(opens) opens,sum(claims) claims,sum(used) used,sum(fresh) fresh,
       sum(repeat_buyers) returning_buyers,sum(cents) cents from metrics m left join hd_inventory.drops d on m.drop_id=d.id
       group by grouping sets ((d.slug,state),(state))`,
          a.id,
        );
        const history = await q.rows(
          "select week,state,cents from hd_creator.payouts where creator=$1 order by week desc",
          a.id,
        );
        return { handle: a.handle, results, history };
      }),
  };
}
