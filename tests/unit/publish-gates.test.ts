/** Issue #147 - Marshall M1 publish gates. Tests carry [#147 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, editDrop, type Drop } from "../../lib/drops/drop";
import { MSG, STATE_LABEL, authorizeDrop, gateLabel, offerVersion, openConfirmLink, publishCheck, publishDrop, recordConfirmation, recordRejection, setGateClock, submitDrop, validConfirmation } from "../../lib/drops/gates";

const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Taco Box", description: "Tacos", portion: "12 tacos", dropType: "bundle", serves: "4", mediaUrl: "data:video/mp4;base64,AAA", mediaKind: "video", priceText: "24.00", regularPriceText: "30.00", maxQtyText: "20", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "19:00" };
const fresh = (): Drop => submitDrop(createDrop(base));
const board = (d: Drop) => recordConfirmation(d, { actor: "Fuzzy", channel: "board", offerVersion: offerVersion(d) });
const gated = (d: Drop = fresh()) => authorizeDrop(board(d), "Mahendra");
const blocked = (d: Drop, reason: string) => { const c = publishCheck(d); assert.deepEqual(c, { ok: false, reason }); assert.throws(() => publishDrop(d), { message: reason }); };

describe("publish gates", () => {
  it("[#147 RD-01] a submitted draft waits for restaurant confirmation and cannot publish", () => {
    const d = fresh();
    assert.equal(d.submitted, true);
    assert.equal(gateLabel(d), "Not yet confirmed by restaurant");
    blocked(d, MSG.awaitingConfirmation);
  });
  it("[#147 RD-02] a confirmation records the actor", () => {
    assert.equal(board(fresh()).confirmation?.actor, "Fuzzy");
  });
  it("[#147 RD-03] a confirmation records a server-assigned timestamp and ignores a client one", () => {
    setGateClock(() => new Date("2026-12-11T10:00:00.000Z"));
    try {
      const d = fresh();
      const c = recordConfirmation(d, { actor: "Fuzzy", channel: "board", offerVersion: offerVersion(d), at: "1999-01-01T00:00:00Z" } as never);
      assert.equal(c.confirmation?.at, "2026-12-11T10:00:00.000Z");
    } finally { setGateClock(null); }
  });
  it("[#147 RD-04] a confirmation records the channel", () => {
    const d = fresh();
    assert.equal(board(d).confirmation?.channel, "board");
    assert.equal(recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }).confirmation?.channel, "link");
    assert.equal(recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) }).confirmation?.channel, "phone");
  });
  it("[#147 RD-05] a confirmation records the offer fingerprint", () => {
    const d = fresh();
    const fp = board(d).confirmation?.fingerprint;
    assert.match(fp ?? "", /^[0-9a-f]{16}$/);
    assert.equal(fp, offerVersion(d));
    assert.notEqual(fp, offerVersion({ ...d, priceCents: d.priceCents + 1 }));
  });
  it("[#147 RD-07] operator authorization records who and when, and the Drop becomes publishable", () => {
    setGateClock(() => new Date("2026-12-11T11:00:00.000Z"));
    try {
      const d = gated();
      assert.equal(d.authorization?.actor, "Mahendra");
      assert.equal(d.authorization?.at, "2026-12-11T11:00:00.000Z");
      assert.deepEqual(publishCheck(d), { ok: true });
    } finally { setGateClock(null); }
  });
  it("[#147 RD-08] a Drop with confirmation and authorization publishes", () => {
    assert.equal(publishDrop(gated()).published, true);
  });
  it("[#147 RD-11] authorization before confirmation is refused and not recorded", () => {
    const d = fresh();
    assert.throws(() => authorizeDrop(d, "Mahendra"), /not confirmed/);
    assert.equal(d.authorization, undefined);
  });
  it("[#147 RD-12] an offer change after authorization voids the authorization", () => {
    const d = editDrop(gated(), { priceCents: 2500 });
    assert.equal(d.authorization, undefined);
    assert.equal(d.confirmation, undefined);
    blocked(d, MSG.awaitingConfirmation);
  });
  it("[#147 RD-13] a rejected-then-corrected draft needs a fresh confirmation", () => {
    const rejected = recordRejection(board(fresh()), { actor: "Fuzzy", channel: "board", reason: "Wrong price" });
    const corrected = submitDrop(editDrop(rejected, { priceCents: 2200 }));
    assert.equal(validConfirmation(corrected), null);
    blocked(corrected, MSG.awaitingConfirmation);
    assert.equal(publishDrop(authorizeDrop(board(corrected), "Mahendra")).published, true);
  });
  it("[#147 RD-14] an accept against an old offer version does not confirm the changed offer", () => {
    const d = fresh();
    const oldVersion = offerVersion(d);
    const changed = editDrop(d, { priceCents: 2500 });
    assert.throws(() => recordConfirmation(changed, { actor: "Fuzzy", channel: "link", offerVersion: oldVersion }), /older version/);
    blocked(changed, MSG.awaitingConfirmation);
  });
  it("[#147 RD-15] a rejection records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "Price is too low" });
    assert.equal(r.rejection?.reason, "Price is too low");
    assert.throws(() => recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "  " }));
  });
  it("[#147 RD-17] an accept with no actor is rejected and not recorded", () => {
    const d = fresh();
    assert.throws(() => recordConfirmation(d, { actor: " ", channel: "board", offerVersion: offerVersion(d) }), /no actor/);
    assert.equal(d.confirmation, undefined);
  });
  it("[#147 RD-18] an accept with no offer version is rejected and not recorded", () => {
    const d = fresh();
    assert.throws(() => recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: "" }), /no offer version/);
    assert.equal(d.confirmation, undefined);
  });
  it("[#147 RD-19] loading the confirm link records nothing", () => {
    const d = fresh();
    const before = JSON.stringify(d);
    const view = openConfirmLink(d, offerVersion(d));
    assert.equal(view.valid, true);
    assert.equal(JSON.stringify(d), before);
    assert.equal(validConfirmation(d), null);
    assert.equal(openConfirmLink(d, null).valid, false);
  });
  it("[#147 RD-20] confirmation via the offer link is recorded with actor, timestamp, channel and fingerprint", () => {
    const d = fresh();
    const c = recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }).confirmation!;
    assert.deepEqual([c.actor, c.channel, c.fingerprint], ["Fuzzy", "link", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#147 RD-21] confirmation via the Studio board is recorded with actor, timestamp, channel and fingerprint", () => {
    const d = fresh();
    const c = board(d).confirmation!;
    assert.deepEqual([c.actor, c.channel, c.fingerprint], ["Fuzzy", "board", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#147 RD-22] a phone confirmation logged by the operator records the operator and the caller separately", () => {
    const d = fresh();
    const c = recordConfirmation(d, { actor: "Mahendra", role: "operator", channel: "phone", callerName: "Fuzzy Owner", offerVersion: offerVersion(d) }).confirmation!;
    assert.deepEqual([c.actor, c.callerName, c.channel, c.fingerprint], ["Mahendra", "Fuzzy Owner", "phone", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#147 RD-23] a decline via the confirm link records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "link", reason: "Too many tacos" }).rejection!;
    assert.deepEqual([r.channel, r.reason], ["link", "Too many tacos"]);
  });
  it("[#147 RD-24] a decline via the Studio board records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "Wrong pickup time" }).rejection!;
    assert.deepEqual([r.channel, r.reason], ["board", "Wrong pickup time"]);
  });
  it("[#147 RD-25] a decline logged by phone records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Mahendra", role: "operator", channel: "phone", callerName: "Fuzzy Owner", reason: "Out of limes" }).rejection!;
    assert.deepEqual([r.channel, r.reason, r.callerName], ["phone", "Out of limes", "Fuzzy Owner"]);
  });
  it("[#147 RD-26] an operator can record a restaurant confirmation only as the phone-logged type", () => {
    const d = fresh();
    const op = { actor: "Mahendra", role: "operator" as const, offerVersion: offerVersion(d) };
    assert.throws(() => recordConfirmation(d, { ...op, channel: "link", callerName: "F" }), /phone/);
    assert.throws(() => recordConfirmation(d, { ...op, channel: "board", callerName: "F" }), /phone/);
    assert.throws(() => recordConfirmation(d, { ...op, channel: "phone" }), /caller/);
    assert.equal(recordConfirmation(d, { ...op, channel: "phone", callerName: "F" }).confirmation?.channel, "phone");
  });
  const staleBlocked = (change: Partial<Drop>) => {
    const d = gated();
    const changed = { ...d, ...change };
    blocked(changed, MSG.awaitingConfirmation);
  };
  it("[#147 RD-27] publish is blocked when the price differs from the confirmed fingerprint", () => staleBlocked({ priceCents: 9999 }));
  it("[#147 RD-28] publish is blocked when the quantity differs from the confirmed fingerprint", () => staleBlocked({ maxQty: 5 }));
  it("[#147 RD-29] publish is blocked when the pickup window differs from the confirmed fingerprint", () => staleBlocked({ pickupEnd: "20:00" }));
  it("[#147 RD-30] publish is blocked when the video differs from the confirmed fingerprint", () => staleBlocked({ mediaUrl: "data:video/mp4;base64,BBB" }));
  it("[#147 RD-31] publish is blocked when the dish/portion differs from the confirmed fingerprint", () => {
    staleBlocked({ portion: "6 tacos" });
    staleBlocked({ dishName: "Other Box" });
  });
  it("[#147 RD-32] an edit to a non-fingerprinted field leaves the confirmation intact", () => {
    const d = editDrop(gated(), { operatorNote: "Call before pickup" });
    assert.equal(d.operatorNote, "Call before pickup");
    assert.deepEqual(publishCheck(d), { ok: true });
  });
  it("block reasons are distinct (record level; the rendered proofs are in the e2e suite) the three block reasons are distinct", () => {
    blocked(fresh(), MSG.awaitingConfirmation);
    blocked(board(fresh()), MSG.awaitingAuthorization);
    blocked(recordRejection(fresh(), { actor: "F", channel: "board", reason: "no" }), MSG.rejected);
    assert.equal(gateLabel(board(fresh())), STATE_LABEL.confirmed);
  });
});
