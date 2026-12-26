// #323. Internal disposable test service only. Never expose this connection,
// inbound events, test browser IDs or worker commands as browser inputs.

import {
  GuardRefusal,
  assertAuthSmsAllowed,
  assertMarketingSmsAllowed,
  assertTransactionalSmsAllowed,
  normalizeConsent,
  resolveEnv,
  type EnvLike,
} from "../env/guards";
import type { SqlCandidateConnection as Connection } from "../commerce/sql-checkout-store-candidate";
import { newDropText } from "../drops/occasion";
import { disclosure, passPrompt, prompt, samplePhone, stoppedCopy } from "./copy";

type Store = { transaction<T>(run: (tx: Connection) => Promise<T>): Promise<T> };
type Target = { scope: "restaurant" | "area" | "run"; target: string; soldRun?: string };
type Source = "remind" | "heart" | "next" | "about" | "change" | "checkout";
type Message = {
  key: string;
  kind: "auth" | "order" | "confirm" | "feedback" | "apology" | "reminder" | "marketing";
  body: string;
  run?: string;
  claim?: string;
  email?: boolean;
  consent?: boolean;
};
const settings = { weekly: 3, quietStart: 21, quietEnd: 9, feedbackDelayMinutes: 120 };
const day = 86400000;
const scopeFor = {
  remind: "run",
  heart: "restaurant",
  next: "restaurant",
  about: "area",
  change: "area",
} as const;
const orderCopy = {
  pass: "Your pass is ready.",
  refund: "Your order has been refunded.",
  cancellation: "Your Drop was cancelled.",
  change: "Your pickup count has changed.",
};

export function testDropList(store: Store, env: EnvLike) {
  if (resolveEnv(env) !== "staging") throw new Error("Staging samples only");
  const enabled = env.DROPLIST_ENABLED === "on";

  // Every mutation for a number locks the same customer first. The transaction
  // promise resolves only after commit. No provider calls inside a transaction.
  function withCustomer<T>(raw: string, action: (s: ReturnType<typeof context>) => Promise<T>) {
    const phone = samplePhone(raw);
    return store.transaction(async (tx) => {
      await tx.query("insert into hd_list.customers(phone) values($1) on conflict do nothing", [phone]);
      const { id, stopped_at } = (
        await tx.query("select id,stopped_at from hd_list.customers where phone=$1 for update", [phone])
      ).rows[0];
      const now = (await tx.query("select clock_timestamp() as at")).rows[0].at as Date;
      await tx.query("delete from hd_list.pending where customer=$1 and requested_at <= $2", [
        id,
        new Date(+now - 7 * day),
      ]);
      return action(context(tx, String(id), phone, now, !!stopped_at));
    });
  }

  function context(tx: Connection, id: string, phone: string, now: Date, stopped: boolean) {
    const direct = async (sql: string, ...args: unknown[]) => (await tx.query(sql, args)).rows[0];
    const query = async (sql: string, ...args: unknown[]) => (await tx.query(sql, [id, ...args])).rows;
    const one = async (sql: string, ...args: unknown[]) => (await query(sql, ...args))[0];
    const signedIn = async (browser?: string) =>
      !!browser &&
      !!(await one(
        "select 1 from hd_list.sessions where customer=$1 and browser=$2 and expires_at>$3",
        browser,
        now,
      ));
    const sent = (key: string) => one("select 1 from hd_list.messages where customer=$1 and dedupe=$2", key);

    async function deliver(m: Message) {
      if (!m.email) {
        if (stopped) throw new Error("Texts stopped");
        if (m.kind === "auth") assertAuthSmsAllowed(phone, env);
        else if (["marketing", "reminder", "confirm"].includes(m.kind)) {
          // Confirmation requires explicit consent. Only the live-run query below
          // can select a promotional recipient, with verified, confirmed scope.
          assertMarketingSmsAllowed(phone, m.consent, env);
        } else assertTransactionalSmsAllowed(phone, env);
      }
      return !!(await one(
        `insert into hd_list.messages(customer,dedupe,kind,channel,body,run_id,claim_id,sent_at)
        values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning 1`,
        m.key,
        m.kind,
        m.email ? "email" : "sms",
        m.body,
        m.run,
        m.claim,
        now,
      ));
    }

    async function confirm(targets: Target[], source: Source, wording: string, consentAt: Date) {
      for (const { scope, target, soldRun } of targets) {
        await query(
          `insert into hd_list.entries(customer,scope,target,source,wording,consent_at,confirmed_at)
          values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
          scope,
          target,
          source,
          wording,
          consentAt,
          now,
        );
        if (source === "next" && scope === "restaurant" && soldRun) {
          await query(
            `insert into hd_demand.requests(run_id,customer,target)
             select r.id,$1,d.restaurant_id from hd_inventory.drop_runs r
             join hd_inventory.drops d on d.id=r.drop_id
             where r.id=$2 and d.restaurant_id=$3 and r.cancelled_at is null
             on conflict do nothing`,
            soldRun,
            target,
          );
        }
      }
      await query("update hd_list.customers set verified_at=coalesce(verified_at,$2) where id=$1", now);
    }
    async function request(targets: Target[], source: Source, consent: boolean, browser?: string) {
      if (!enabled || stopped) return "off";
      if (source !== "checkout" && (await signedIn(browser))) {
        await confirm(targets, source, disclosure, now);
        return "confirmed";
      }
      const pending = await one("select targets from hd_list.pending where customer=$1");
      if (pending) {
        const existing = pending.targets as Target[];
        const same =
          targets.length === existing.length &&
          targets.every((t) => existing.some((p: Target) => p.scope === t.scope && p.target === t.target && p.soldRun === t.soldRun));
        return same ? "pending" : "busy";
      }
      assertMarketingSmsAllowed(phone, consent, env);
      await query(
        "insert into hd_list.pending values($1,$2,$3,$4,$5::jsonb)",
        now,
        source,
        disclosure,
        JSON.stringify(targets),
      );
      if (source !== "checkout")
        await deliver({ key: "confirm:" + crypto.randomUUID(), kind: "confirm", body: prompt, consent });
      return "pending";
    }
    return { direct, query, one, signedIn, sent, deliver, confirm, request, now, stopped };
  }

  return {
    expire: () =>
      store.transaction((tx) =>
        tx.query("delete from hd_list.pending where requested_at <= clock_timestamp()-interval '168 hours'"),
      ),
    join(
      raw: string,
      source: keyof typeof scopeFor,
      target: string,
      optIn: unknown,
      requestId: string,
      browser?: string,
      soldRun?: string,
    ) {
      if (!normalizeConsent(optIn)) throw new Error("Explicit consent required");
      const scope = scopeFor[source];
      const table = { area: "areas", restaurant: "restaurants", run: "drop_runs" }[scope];
      if (!table) throw new Error("Unknown scope");
      return withCustomer(raw, async (s) => {
        if (
          !(await s.one(
            "insert into hd_list.submissions values($1,$2) on conflict do nothing returning 1",
            requestId,
          ))
        )
          return "duplicate";
        const found = await s.direct(`select 1 from hd_inventory.${table} where id=$1`, target);
        if (!found) throw new Error("Invalid target");
        if (soldRun !== undefined) {
          // Require the exact run from the action. Never infer it from the
          // restaurant when a delayed YES arrives or a second drop is live.
          if (source !== "next" || !(await s.direct(
            `select 1 from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
             where r.id=$1 and d.restaurant_id=$2 for update of r`, soldRun, target,
          )) || !(await s.direct("select 1 from hd_demand.report where run_id=$1 and shareable", soldRun)))
            throw new Error("Unavailable sold-out run");
        }
        return s.request([{ scope, target, soldRun }], source, normalizeConsent(optIn), browser);
      });
    },
    unfollow(raw: string, restaurant: string, browser?: string) {
      return withCustomer(raw, async (s) => {
        if (!(await s.signedIn(browser))) return "sign-in";
        await s.query(
          "delete from hd_list.entries where customer=$1 and scope='restaurant' and target=$2",
          restaurant,
        );
        // A previously requested YES must not resurrect a removed follow.
        await s.query(
          "delete from hd_list.pending where customer=$1 and targets @> $2::jsonb",
          JSON.stringify([{ scope: "restaurant", target: restaurant }]),
        );
        return "removed";
      });
    },
    issueCode(raw: string, browser: string) {
      return withCustomer(raw, async (s) => {
        if (await s.one("select 1 from hd_list.codes where customer=$1 and expires_at>$2", s.now))
          return false;
        // Uniform six-digit code in Node and in the offline staging fixture.
        const sample = new Uint32Array(1);
        do { crypto.getRandomValues(sample); } while(sample[0] >= Math.floor(2 ** 32 / 900000) * 900000);
        const code = String(100000 + sample[0] % 900000);
        await s.query(
          `insert into hd_list.codes values($1,$2,$3,$4,0) on conflict(customer)
          do update set browser=excluded.browser,code=excluded.code,expires_at=excluded.expires_at,attempts=0`,
          browser,
          code,
          new Date(+s.now + 600000),
        );
        return s.deliver({
          key: "code:" + crypto.randomUUID(),
          kind: "auth",
          body: "HelloDrop: Sign-in code " + code,
        });
      });
    },
    verifyCode(raw: string, browser: string, code: string) {
      return withCustomer(raw, async (s) => {
        const row = await s.one(
          `update hd_list.codes set attempts=attempts+1
          where customer=$1 and browser=$2 and expires_at>$3 and attempts<5 returning code`,
          browser,
          s.now,
        );
        if (!row || row.code !== code) return false;
        await s.query("delete from hd_list.codes where customer=$1");
        await s.query(
          `insert into hd_list.sessions values($2,$1,$3,$4) on conflict(browser)
          do update set customer=excluded.customer,signed_in_at=excluded.signed_in_at,expires_at=excluded.expires_at`,
          browser,
          s.now,
          new Date(+s.now + day),
        );
        await s.query("update hd_list.customers set verified_at=coalesce(verified_at,$2) where id=$1", s.now);
        return true;
      });
    },
    // Only verified provider events may reach this boundary. Fixtures use UUIDs.
    reply(raw: string, event: string, text: string) {
      return withCustomer(raw, async (s) => {
        const word = text.trim().toUpperCase();
        if (
          !(await s.one(
            "insert into hd_list.inbound values($2,$1,$3) on conflict do nothing returning 1",
            event,
            s.now,
          ))
        )
          return "duplicate";
        if (word === "STOP" || word === "START") {
          await s.query(
            "update hd_list.customers set stopped_at=$2 where id=$1",
            word === "STOP" ? s.now : null,
          );
          if (word === "STOP") {
            await s.query("delete from hd_list.pending where customer=$1");
            await s.query("delete from hd_list.codes where customer=$1");
          }
          return word;
        }
        if (s.stopped || !enabled) return "ignored";
        if (word === "YES") {
          const p = await s.one("delete from hd_list.pending where customer=$1 returning *");
          if (!p) return "ignored";
          await s.confirm(
            p.targets as Target[],
            p.source as Source,
            String(p.wording),
            p.requested_at as Date,
          );
          return "confirmed";
        }
        if (!/^[123]$/.test(word)) return "ignored";
        const last = await s.one(`select claim_id from hd_list.messages where customer=$1
          and kind='feedback' order by sent_at desc,claim_id limit 1`);
        if (
          !last ||
          !(await s.direct(
            `insert into hd_list.feedback values($1,$2,$3)
          on conflict do nothing returning 1`,
            last.claim_id,
            Number(word),
            s.now,
          ))
        )
          return "ignored";
        if (word === "3") {
          await s.direct("insert into hd_list.incidents values($1,$2)", last.claim_id, s.now);
          await s.deliver({
            key: "sorry:" + last.claim_id,
            kind: "apology",
            claim: String(last.claim_id),
            body: "HelloDrop: Sorry to hear that. What went wrong?",
          });
        }
        return "received";
      });
    },
    // The worker supplies the literal checkbox from this purchase, never an
    // account-wide preference. An unchecked purchase must not remove a follow.
    order(raw: string, claim: string, kind: keyof typeof orderCopy, optIn: unknown = false) {
      return withCustomer(raw, async (s) => {
        const key = kind + ":" + claim;
        if (await s.sent(key)) return "duplicate";
        const c = await s.one(
          `select c.state,c.run_id,d.restaurant_id,r.area_id,b.cancelled_at
          from hd_inventory.claims c join hd_list.customers u on u.phone=c.phone
          join hd_inventory.drop_runs b on b.id=c.run_id join hd_inventory.drops d on d.id=b.drop_id
          join hd_inventory.restaurants r on r.id=d.restaurant_id
          where u.id=$1 and c.id=$2 and c.provider_paid_at is not null
          and ($3::text<>'pass' or (c.state='paid' and exists
            (select 1 from hd_inventory.private_passes where claim_id=c.id)))`,
          claim,
          kind,
        );
        if (
          !c ||
          (kind === "refund" && c.state !== "refunded") ||
          (kind === "cancellation" && !c.cancelled_at)
        )
          throw new Error("Order event unavailable");
        let body = "HelloDrop: " + orderCopy[kind];
        // A blocked marketing channel must never block an otherwise valid pass.
        if (kind === "pass" && normalizeConsent(optIn) && enabled && !s.stopped) {
          let allowed = true;
          try {
            assertMarketingSmsAllowed(samplePhone(raw), optIn, env);
          } catch (err) {
            if (!(err instanceof GuardRefusal)) throw err;
            allowed = false;
          }
          if (allowed && !(await s.one("select 1 from hd_list.pending where customer=$1"))) {
            await s.request(
              [
                { scope: "area", target: String(c.area_id) },
                { scope: "restaurant", target: String(c.restaurant_id) },
              ],
              "checkout",
              normalizeConsent(optIn),
            );
            body += "\n" + passPrompt;
          }
        }
        const email = s.stopped;
        if (!(await s.deliver({ key, kind: "order", claim, body, run: String(c.run_id), email })))
          throw new Error("Receipt failed");
        return email ? stoppedCopy : "sent";
      });
    },
    feedback(raw: string, claim: string) {
      return withCustomer(raw, async (s) => {
        if (!enabled || s.stopped) return false;
        const c = await s.one(
          `select c.name,c.run_id from hd_inventory.claims c
          join hd_list.customers u on u.phone=c.phone join hd_inventory.redemption_records r on r.claim_id=c.id
          where u.id=$1 and c.id=$2 and c.state='used' and r.pickup_at<=$3`,
          claim,
          new Date(+s.now - settings.feedbackDelayMinutes * 60000),
        );
        if (!c) return false;
        return s.deliver({
          key: "feedback:" + claim,
          kind: "feedback",
          claim,
          run: String(c.run_id),
          body: `HelloDrop: How was your ${c.name}? Reply 1 great, 2 okay, 3 not good.`,
        });
      });
    },
    // Repeat at opening, on YES and after quiet hours. Re-evaluate availability
    // and confirmed scopes each time. The ordered UUIDs are the area's editorial
    // selections, not a filter on reminders or followed restaurants.
    notify(raw: string, ranked: string[]) {
      return withCustomer(raw, async (s) => {
        if (!enabled || s.stopped) return 0;
        const { weekly, quietStart, quietEnd } = settings;
        const { used } = await s.one(
          `select count(*)::int used from hd_list.messages where customer=$1
          and kind='marketing' and sent_at>$2`,
          new Date(+s.now - 7 * day),
        );
        let remaining = weekly - Number(used),
          count = 0;
        const matches = await s.query(
          `with eligible as (
          select b.id,b.name,to_jsonb(b)->>'occasion' as occasion,a.slug||'/'||r.slug||'/'||d.slug as path,
            extract(hour from $2::timestamptz at time zone a.time_zone) as local_hour,
            array_position($3::uuid[],b.id) as rank,
            exists(select 1 from hd_list.entries where customer=u.id and scope='run' and target=b.id) as reminder,
            exists(select 1 from hd_list.entries where customer=u.id and scope='restaurant' and target=r.id) as followed,
            exists(select 1 from hd_list.entries where customer=u.id and scope='area' and target=a.id) as nearby,
            exists(select 1 from hd_inventory.claims c join hd_inventory.drop_runs x on x.id=c.run_id
              join hd_inventory.drops y on y.id=x.drop_id where c.phone=u.phone and c.provider_paid_at is not null
              and y.restaurant_id=r.id) as bought
          from hd_inventory.drop_runs b join hd_inventory.drops d on d.id=b.drop_id
          join hd_inventory.restaurants r on r.id=d.restaurant_id join hd_inventory.areas a on a.id=r.area_id
          cross join hd_list.customers u
          where u.id=$1 and u.verified_at is not null and u.stopped_at is null
            and b.opens_at<=$2 and b.closes_at>$2 and b.cancelled_at is null and b.first_sold_out_at is null
            and b.quantity>b.paid_units+b.held_units and d.status='active'
            and b.approved_version=b.offer_version and b.confirmed_version=b.offer_version
            and not exists(select 1 from hd_list.messages m where m.customer=u.id
              and m.run_id=b.id and m.kind in ('marketing','reminder'))
          for share of b)
          select * from eligible where local_hour>=$4 and local_hour<$5
            and (reminder or followed or (nearby and rank is not null))
          order by reminder desc, followed desc, bought desc, rank, id`,
          s.now,
          ranked,
          quietEnd,
          quietStart,
        );
        for (const row of matches) {
          if (!row.reminder && remaining <= 0) continue;
          const delivered = await s.deliver({
            kind: row.reminder ? "reminder" : "marketing",
            key: "live:" + row.id,
            consent: row.reminder === true || row.followed === true || row.nearby === true,
            run: String(row.id),
            body: newDropText(String(row.name),typeof row.occasion==="string"?row.occasion:undefined,"https://hellodrop.ai/"+row.path),
          });
          if (delivered) {
            count++;
            if (!row.reminder) remaining--;
          }
        }
        return count;
      });
    },
  };
}
