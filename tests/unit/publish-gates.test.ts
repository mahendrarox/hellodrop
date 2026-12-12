/** Issue #155 - Marshall M1 publish gates. Tests carry [#155 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, editDrop, type Drop } from "../../lib/drops/drop";
import { addDrop, loadDrops, saveDrop } from "../../app/studio/drops/store";
import { MSG, STATE_LABEL, authorizeDrop, gateLabel, offerVersion, openConfirmLink, publishCheck, publishDrop, recordConfirmation, recordRejection, setGateClock, submitDrop, validConfirmation } from "../../lib/drops/gates";

const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Taco Box", description: "Tacos", portion: "12 tacos", dropType: "bundle", serves: "4", mediaUrl: "data:video/mp4;base64,AAA", mediaKind: "video", priceText: "24.00", regularPriceText: "30.00", maxQtyText: "20", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "19:00" };
const fresh = (): Drop => submitDrop(createDrop(base));
const board = (d: Drop) => recordConfirmation(d, { actor: "Fuzzy", channel: "board", offerVersion: offerVersion(d) });
const viaLink = (d: Drop) => recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) });
const gated = (d: Drop = fresh()) => authorizeDrop(viaLink(d), "Mahendra");
const blocked = (d: Drop, reason: string) => { const c = publishCheck(d); assert.deepEqual(c, { ok: false, reason }); assert.throws(() => publishDrop(d), { message: reason }); };

describe("publish gates", () => {
  it("[#155 RD-01] a submitted draft waits for restaurant confirmation and cannot publish", () => {
    const d = fresh();
    assert.equal(d.submitted, true);
    assert.equal(gateLabel(d), "Not yet confirmed by restaurant");
    blocked(d, MSG.awaitingConfirmation);
  });
  it("[#155 RD-02] a confirmation records the actor", () => {
    assert.equal(board(fresh()).confirmation?.actor, "Fuzzy");
  });
  it("[#155 RD-03] a confirmation records a server-assigned timestamp and ignores a client one", () => {
    setGateClock(() => new Date("2026-12-11T10:00:00.000Z"));
    try {
      const d = fresh();
      const c = recordConfirmation(d, { actor: "Fuzzy", channel: "board", offerVersion: offerVersion(d), at: "1999-01-01T00:00:00Z" } as never);
      assert.equal(c.confirmation?.at, "2026-12-11T10:00:00.000Z");
    } finally { setGateClock(null); }
  });
  it("[#155 RD-04] a confirmation records the channel", () => {
    const d = fresh();
    assert.equal(board(d).confirmation?.channel, "board");
    assert.equal(recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }).confirmation?.channel, "link");
    assert.equal(recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) }).confirmation?.channel, "phone");
  });
  it("[#155 RD-05] a confirmation records the offer fingerprint", () => {
    const d = fresh();
    const fp = board(d).confirmation?.fingerprint;
    assert.match(fp ?? "", /^[0-9a-f]{16}$/);
    assert.equal(fp, offerVersion(d));
    assert.notEqual(fp, offerVersion({ ...d, priceCents: d.priceCents + 1 }));
  });
  it("[#155 RD-07] operator authorization records who and when, and the Drop becomes publishable", () => {
    setGateClock(() => new Date("2026-12-11T11:00:00.000Z"));
    try {
      const d = gated();
      assert.equal(d.authorization?.actor, "Mahendra");
      assert.equal(d.authorization?.at, "2026-12-11T11:00:00.000Z");
      assert.deepEqual(publishCheck(d), { ok: true });
    } finally { setGateClock(null); }
  });
  it("[#155 RD-08] a Drop with confirmation and authorization publishes", () => {
    assert.equal(publishDrop(gated()).published, true);
  });
  it("[#155 RD-11] authorization before confirmation is refused and not recorded", () => {
    const d = fresh();
    assert.throws(() => authorizeDrop(d, "Mahendra"), { message: "Refused: the restaurant has not confirmed this offer" });
    assert.equal(d.authorization, undefined);
  });
  it("[#155 RD-12] an offer change after authorization voids the authorization", () => {
    const d = editDrop(gated(), { priceCents: 2500 });
    assert.equal(d.authorization, undefined);
    assert.equal(d.confirmation, undefined);
    blocked(d, MSG.awaitingConfirmation);
  });
  it("[#155 RD-13] a rejected-then-corrected draft needs a fresh confirmation", () => {
    const rejected = recordRejection(board(fresh()), { actor: "Fuzzy", channel: "board", reason: "Wrong price" });
    const corrected = submitDrop(editDrop(rejected, { priceCents: 2200 }));
    assert.equal(validConfirmation(corrected), null);
    blocked(corrected, MSG.awaitingConfirmation);
    assert.equal(publishDrop(authorizeDrop(viaLink(corrected), "Mahendra")).published, true);
  });
  it("[#155 RD-14] an accept against an old offer version does not confirm the changed offer", () => {
    const d = fresh();
    const oldVersion = offerVersion(d);
    const changed = editDrop(d, { priceCents: 2500 });
    assert.throws(() => recordConfirmation(changed, { actor: "Fuzzy", channel: "link", offerVersion: oldVersion }), { message: "Refused: this accept is for an older version of the offer" });
    blocked(changed, MSG.awaitingConfirmation);
  });
  it("[#155 RD-15] a rejection records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "Price is too low" });
    assert.equal(r.rejection?.reason, "Price is too low");
    assert.throws(() => recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "  " }), { message: "Refused: a decline needs a reason" });
  });
  it("[#155 RD-17] an accept with no actor is rejected and not recorded", () => {
    const d = fresh();
    assert.throws(() => recordConfirmation(d, { actor: " ", channel: "board", offerVersion: offerVersion(d) }), { message: "Refused: an accept with no actor is not an accept" });
    assert.equal(d.confirmation, undefined);
  });
  it("[#155 RD-18] an accept with no offer version is rejected and not recorded", () => {
    const d = fresh();
    assert.throws(() => recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: "" }), { message: "Refused: an accept with no offer version is not an accept" });
    assert.equal(d.confirmation, undefined);
  });
  it("[#155 RD-19] loading the confirm link records nothing", () => {
    const d = fresh();
    const before = JSON.stringify(d);
    const view = openConfirmLink(d, offerVersion(d));
    assert.equal(view.valid, true);
    assert.equal(JSON.stringify(d), before);
    assert.equal(validConfirmation(d), null);
    assert.equal(openConfirmLink(d, null).valid, false);
  });
  it("[#155 RD-20] confirmation via the offer link is recorded with actor, timestamp, channel and fingerprint", () => {
    const d = fresh();
    const c = recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }).confirmation!;
    assert.deepEqual([c.actor, c.channel, c.fingerprint], ["Fuzzy", "link", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#155 RD-21] confirmation via the Studio board is recorded with actor, timestamp, channel and fingerprint", () => {
    const d = fresh();
    const c = board(d).confirmation!;
    assert.deepEqual([c.actor, c.channel, c.fingerprint], ["Fuzzy", "board", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#155 RD-22] a phone confirmation logged by the operator records the operator and the caller separately", () => {
    const d = fresh();
    const c = recordConfirmation(d, { actor: "Mahendra", role: "operator", channel: "phone", callerName: "Fuzzy Owner", offerVersion: offerVersion(d) }).confirmation!;
    assert.deepEqual([c.actor, c.callerName, c.channel, c.fingerprint], ["Mahendra", "Fuzzy Owner", "phone", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
  });
  it("[#155 RD-23] a decline via the confirm link records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "link", reason: "Too many tacos" }).rejection!;
    assert.deepEqual([r.channel, r.reason], ["link", "Too many tacos"]);
  });
  it("[#155 RD-24] a decline via the Studio board records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "board", reason: "Wrong pickup time" }).rejection!;
    assert.deepEqual([r.channel, r.reason], ["board", "Wrong pickup time"]);
  });
  it("[#155 RD-25] a decline logged by phone records the reason as given", () => {
    const r = recordRejection(fresh(), { actor: "Mahendra", role: "operator", channel: "phone", callerName: "Fuzzy Owner", reason: "Out of limes" }).rejection!;
    assert.deepEqual([r.channel, r.reason, r.callerName], ["phone", "Out of limes", "Fuzzy Owner"]);
  });
  it("[#155 RD-26] an operator can record a restaurant confirmation only as the phone-logged type", () => {
    const d = fresh();
    const op = { actor: "Mahendra", role: "operator" as const, offerVersion: offerVersion(d) };
    assert.throws(() => recordConfirmation(d, { ...op, channel: "link", callerName: "F" }), { message: "Refused: an operator can record a restaurant confirmation only as a phone-logged one" });
    assert.throws(() => recordConfirmation(d, { ...op, channel: "board", callerName: "F" }), { message: "Refused: an operator can record a restaurant confirmation only as a phone-logged one" });
    assert.throws(() => recordConfirmation(d, { ...op, channel: "phone" }), { message: "Refused: a phone confirmation needs the caller's name" });
    assert.equal(recordConfirmation(d, { ...op, channel: "phone", callerName: "F" }).confirmation?.channel, "phone");
  });
  const staleBlocked = (change: Partial<Drop>) => {
    const d = gated();
    const changed = { ...d, ...change };
    blocked(changed, MSG.awaitingConfirmation);
  };
  it("[#155 RD-27] publish is blocked when the price differs from the confirmed fingerprint", () => staleBlocked({ priceCents: 9999 }));
  it("[#155 RD-28] publish is blocked when the quantity differs from the confirmed fingerprint", () => staleBlocked({ maxQty: 5 }));
  it("[#155 RD-29] publish is blocked when the pickup window differs from the confirmed fingerprint", () => staleBlocked({ pickupEnd: "20:00" }));
  it("[#155 RD-30] publish is blocked when the video differs from the confirmed fingerprint", () => staleBlocked({ mediaUrl: "data:video/mp4;base64,BBB" }));
  it("[#155 RD-31] publish is blocked when the dish/portion differs from the confirmed fingerprint", () => {
    staleBlocked({ portion: "6 tacos" });
    staleBlocked({ dishName: "Other Box" });
  });
  it("[#155 RD-32] an edit to a non-fingerprinted field leaves the confirmation intact", () => {
    const d = editDrop(gated(), { operatorNote: "Call before pickup" });
    assert.equal(d.operatorNote, "Call before pickup");
    assert.deepEqual(publishCheck(d), { ok: true });
  });
  it("block reasons are distinct (record level; the rendered proofs are in the e2e suite) the three block reasons are distinct", () => {
    blocked(fresh(), MSG.awaitingConfirmation);
    blocked(viaLink(fresh()), MSG.awaitingAuthorization);
    blocked(recordRejection(fresh(), { actor: "F", channel: "link", reason: "no" }), MSG.rejected);
    assert.equal(gateLabel(viaLink(fresh())), STATE_LABEL.confirmed);
  });

  // ---- Issue #155 repair criteria (record / store level) ----
  const unsubmitted = (): Drop => createDrop(base);
  it("[#155 RD-48] confirmation is refused when the Drop was not submitted", () => {
    const d = unsubmitted();
    assert.throws(() => recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }), { message: "Cannot confirm: this Drop has not been submitted to the restaurant." });
    assert.equal(d.confirmation, undefined);
  });
  it("[#155 RD-49] authorization is refused when the Drop was not submitted", () => {
    assert.throws(() => authorizeDrop(unsubmitted(), "Mahendra"), { message: "Cannot authorize: this Drop has not been submitted to the restaurant." });
  });
  it("[#155 RD-50] publish is refused when the Drop was not submitted", () => {
    const reason = "Cannot publish: this Drop has not been submitted to the restaurant.";
    assert.deepEqual(publishCheck(unsubmitted()), { ok: false, reason });
    assert.throws(() => publishDrop(unsubmitted()), { message: reason });
  });
  const staleFields = (change: Partial<Drop>) => {
    const d = { ...gated(), ...change };
    assert.deepEqual(publishCheck(d), { ok: false, reason: MSG.awaitingConfirmation });
  };
  it("[#155 RD-51] a regular-price change after confirmation blocks publish", () => staleFields({ regularPriceCents: 3100 }));
  it("[#155 RD-52] a serves change after confirmation blocks publish", () => staleFields({ serves: "5" }));
  it("[#155 RD-53] a cutoff change after confirmation blocks publish", () => {
    staleFields({ cutoffDate: "2026-12-16", cutoffTime: "20:00" });
    staleFields({ cutoffTime: "21:00" });
  });
});

describe("the store validates gate records on every write (Issue #155)", () => {
  const mem = new Map<string, string>();
  const KEY = "hellodrop.drops.v1";
  const reset = () => {
    mem.clear();
    (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  };
  const refused = async (d: Drop, message: string) => {
    reset();
    await assert.rejects(addDrop(d), { message });
    assert.equal(mem.get(KEY), undefined, "nothing is persisted");
    // the same record, arriving as an update to a stored one, is refused too
    reset();
    const { confirmation: _c, authorization: _a, rejection: _r, ...clean } = d;
    await addDrop({ ...clean, restaurantConfirmed: false, confirmationVoided: false, submitted: false });
    const before = mem.get(KEY);
    await assert.rejects(saveDrop(d, 0), { message });
    assert.equal(mem.get(KEY), before, "nothing is persisted");
  };
  const submitted = () => fresh();
  it("[#155 RD-38] the store refuses a forged confirmation at save", async () => {
    const d = board(submitted());
    const forged = { ...d, confirmation: { ...d.confirmation!, role: "operator" as const, channel: "phone" as const, callerName: "X", fingerprint: "0000000000000000" } };
    await refused(forged, "Cannot save: the confirmation does not match this offer.");
  });
  it("[#155 RD-39] the store refuses authorization without a valid confirmation at save", async () => {
    const d = gated();
    const { confirmation: _c, ...noConfirmation } = d;
    await refused({ ...noConfirmation, restaurantConfirmed: false }, "Cannot save: authorization without a valid restaurant confirmation.");
  });
  it("[#155 RD-40] the store refuses a board/phone confirmation recorded as the restaurant at save", async () => {
    const msg = "Cannot save: an operator-recorded confirmation must be phone-logged with the caller's name.";
    const d = submitted();
    await refused(board(d), msg);
    const asPhone = recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) });
    await refused({ ...asPhone, confirmation: { ...asPhone.confirmation!, role: "restaurant" } }, msg);
  });
  it("[#155 RD-41] the store refuses a phone confirmation with no caller name at save", async () => {
    const d = submitted();
    const phone = recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) });
    const { callerName: _n, ...noName } = phone.confirmation!;
    await refused({ ...phone, confirmation: noName }, "Cannot save: an operator-recorded confirmation must be phone-logged with the caller's name.");
  });
  it("[#155 RD-42] the store refuses a decline record missing its reason at save", async () => {
    const r = recordRejection(submitted(), { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", reason: "Wrong price" });
    await refused({ ...r, rejection: { ...r.rejection!, reason: "" } }, "Cannot save: the decline record is missing its reason.");
  });
  const INVALID = "Cannot save: the gate records on this Drop do not validate.";
  const link = (d: Drop) => recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) });
  const withConf = (d: Drop, patch: Record<string, unknown>) => ({ ...d, confirmation: { ...d.confirmation!, ...patch } }) as Drop;
  it("[#155 RD-54] the store refuses confirmation, authorization and rejection coexisting at save", async () => {
    const d = authorizeDrop(link(submitted()), "Mahendra");
    await refused({ ...d, rejection: { dropId: d.id, restaurant: d.restaurant, actor: "Fuzzy", at: new Date().toISOString(), channel: "link", role: "restaurant", reason: "No" } }, INVALID);
  });
  it("[#155 RD-55] the store refuses gate records on a never-submitted Drop at save", async () => {
    const d = link(submitted());
    await refused({ ...d, submitted: false }, INVALID);
    await refused({ ...authorizeDrop(d, "Mahendra"), submitted: false }, INVALID);
  });
  it("[#155 RD-56] the store refuses a link confirmation with an empty actor at save", async () => {
    await refused(withConf(link(submitted()), { actor: "  " }), INVALID);
  });
  it("[#155 RD-57] the store refuses an authorization with an empty actor at save", async () => {
    const d = authorizeDrop(link(submitted()), "Mahendra");
    await refused({ ...d, authorization: { ...d.authorization!, actor: "" } }, INVALID);
  });
  it("[#155 RD-58] the store refuses a gate record for a different Drop at save", async () => {
    await refused(withConf(link(submitted()), { dropId: "other-drop" }), INVALID);
  });
  it("[#155 RD-59] the store refuses a gate record for a different restaurant at save", async () => {
    await refused(withConf(link(submitted()), { restaurant: "Somewhere Else" }), INVALID);
  });
  it("[#155 RD-60] the store refuses a gate record stamped with a stale offer version at save", async () => {
    await refused(withConf(link(submitted()), { offerVersion: "0000000000000000" }), INVALID);
  });
  it("[#155 RD-61] the store refuses a gate record with an invalid role or channel at save", async () => {
    await refused(withConf(link(submitted()), { role: "admin" }), INVALID);
    await refused(withConf(link(submitted()), { channel: "sms" }), INVALID);
  });
  it("[#155 RD-62] the store refuses a gate record with a missing or invalid timestamp at save", async () => {
    await refused(withConf(link(submitted()), { at: "not a date" }), INVALID);
    const { at: _at, ...noAt } = link(submitted()).confirmation!;
    await refused({ ...link(submitted()), confirmation: noAt as never }, INVALID);
  });
  const rej = (d: Drop, patch: Record<string, unknown>) => {
    const r = recordRejection(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", reason: "Wrong price" });
    return { ...r, rejection: { ...r.rejection!, ...patch } } as Drop;
  };
  const noKey = (d: Drop, k: string) => { const { [k]: _x, ...rest } = d.rejection as unknown as Record<string, unknown>; return { ...d, rejection: rest } as unknown as Drop; };
  it("[#155 RD-65] the store refuses an operator decline not phone-logged at save", async () => {
    await refused(rej(submitted(), { channel: "board" }), INVALID);
    await refused(rej(submitted(), { channel: "link" }), INVALID);
  });
  it("[#155 RD-66] the store refuses a restaurant decline via phone at save", async () => {
    // no caller name, so the phone clause alone must refuse it (deleting that clause from the shared rule fails this test)
    await refused(noKey(rej(submitted(), { role: "restaurant" }), "callerName"), INVALID);
  });
  it("[#155 RD-67] the store refuses an operator phone decline with no caller name at save", async () => {
    await refused(noKey(rej(submitted(), {}), "callerName"), INVALID);
    await refused(rej(submitted(), { callerName: "  " }), INVALID);
  });
  it("[#155 RD-68] the store refuses a restaurant decline carrying a caller name at save", async () => {
    const r = recordRejection(submitted(), { actor: "Fuzzy", channel: "link", reason: "Wrong price" });
    await refused({ ...r, rejection: { ...r.rejection!, callerName: "Someone" } }, INVALID);
  });
  it("[#155 RD-69] the store refuses gate records alongside a voided flag at save", async () => {
    await refused({ ...link(submitted()), confirmationVoided: true }, INVALID);
    await refused({ ...authorizeDrop(link(submitted()), "Mahendra"), confirmationVoided: true }, INVALID);
  });
  it("[#155 RD-70] publish is refused when the voided flag contradicts the gate records", () => {
    const d = { ...gated(), confirmationVoided: true };
    assert.deepEqual(publishCheck(d), { ok: false, reason: "Cannot publish: the gate records on this Drop do not validate." });
    assert.throws(() => publishDrop(d), { message: "Cannot publish: the gate records on this Drop do not validate." });
  });
  it("[#155 RD-71] the store refuses a confirmed flag with no confirmation record at save", async () => {
    await refused({ ...submitted(), restaurantConfirmed: true }, INVALID);
  });
  it("[#155 RD-72] a non-string reason or caller name refuses and never throws", async () => {
    await refused(rej(submitted(), { reason: 42 }), INVALID);
    await refused(rej(submitted(), { reason: { trim: 1 } }), INVALID);
    await refused(rej(submitted(), { callerName: 7 }), INVALID);
    const d = submitted();
    const phone = recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) });
    await refused({ ...phone, confirmation: { ...phone.confirmation!, callerName: ["x"] } } as unknown as Drop, INVALID);
  });
  it("[#155 RD-76] the store refuses a restaurant decline via board at save", async () => {
    const r = recordRejection(submitted(), { actor: "Fuzzy", channel: "board", reason: "Wrong price" });
    await refused(r, INVALID);
  });
  it("[#155 RD-77] the store refuses an operator decline via board at save", async () => {
    await refused(rej(submitted(), { channel: "board" }), INVALID);
  });
  it("[#155 RD-78] the store refuses a non-boolean voided flag at save", async () => {
    await refused({ ...gated(), confirmationVoided: "true" } as unknown as Drop, INVALID);
  });
  it("[#155 RD-79] the store refuses a non-boolean confirmed flag at save", async () => {
    await refused({ ...submitted(), restaurantConfirmed: "yes" } as unknown as Drop, INVALID);
    await refused({ ...submitted(), restaurantConfirmed: 1 } as unknown as Drop, INVALID);
  });
  it("[#155 RD-80] the store refuses a non-boolean submitted flag at save", async () => {
    await refused({ ...link(submitted()), submitted: "true" } as unknown as Drop, INVALID);
  });
  const PUB_INVALID = "Cannot publish: the gate records on this Drop do not validate.";
  it("[#155 RD-81] publish refuses a malformed confirmation record", () => {
    const d = gated();
    const bad = { ...d, confirmation: { ...d.confirmation!, role: "operator" as const, channel: "link" as const } };
    assert.deepEqual(publishCheck(bad), { ok: false, reason: PUB_INVALID });
    assert.throws(() => publishDrop(bad), { message: PUB_INVALID });
  });
  it("[#155 RD-82] publish refuses a malformed authorization record", () => {
    const d = gated();
    const bad = { ...d, authorization: { ...d.authorization!, actor: "" } };
    assert.deepEqual(publishCheck(bad), { ok: false, reason: PUB_INVALID });
    assert.throws(() => publishDrop(bad), { message: PUB_INVALID });
  });
  const legacy = (extra: Record<string, unknown> = {}) => ({ ...fresh(), submitted: false, restaurantConfirmed: true, operatorNote: "n", ...extra }) as Drop;
  it("[#155 RD-83] a legacy flag-only confirmed draft loads normalized and can proceed", async () => {
    reset();
    mem.set(KEY, JSON.stringify([legacy()]));
    const [d] = loadDrops();
    assert.equal(d.restaurantConfirmed, false);
    assert.equal(validConfirmation(d), null);
    const sub = await saveDrop(() => submitDrop(loadDrops()[0]), d.rev, d.id);
    assert.equal(sub.ok && sub.drop.submitted, true);
    const cur = loadDrops()[0];
    const note = await saveDrop(() => editDrop(loadDrops()[0], { operatorNote: "call back" }), cur.rev, cur.id);
    assert.equal(note.ok && note.drop.operatorNote, "call back");
  });
  it("[#155 RD-84] legacy normalization preserves every other field exactly", async () => {
    reset();
    const seeded = legacy();
    mem.set(KEY, JSON.stringify([seeded]));
    const [d] = loadDrops();
    const saved = await saveDrop({ ...d }, d.rev);
    assert.ok(saved.ok);
    const out = JSON.parse(mem.get(KEY)!)[0] as Record<string, unknown>;
    const expected = { ...seeded, restaurantConfirmed: false, rev: seeded.rev + 1 } as Record<string, unknown>;
    assert.deepEqual(Object.keys(out).sort(), Object.keys(expected).sort());
    for (const k of Object.keys(expected)) assert.deepEqual(out[k], expected[k], k);
  });
  it("a valid link confirmation and a valid phone confirmation do save", async () => {
    reset();
    const d = submitted();
    await addDrop(recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }));
    reset();
    await addDrop(recordConfirmation(d, { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(d) }));
    assert.equal(loadDrops()[0].confirmation?.callerName, "Fuzzy");
  });
  it("[#160 RD-03] publish refuses a confirmation whose offerVersion differs from its fingerprint, as awaiting confirmation", () => {
    const d = gated();
    const bad = { ...d, confirmation: { ...d.confirmation!, offerVersion: "0000000000000000" } };
    assert.deepEqual(publishCheck(bad), { ok: false, reason: "Cannot publish: awaiting restaurant confirmation." });
    assert.throws(() => publishDrop(bad), { message: "Cannot publish: awaiting restaurant confirmation." });
    assert.deepEqual(publishCheck(d), { ok: true });
  });
  it("[#160 RD-04] a malformed stored confirmation (board channel, no role) never reads as Confirmed", () => {
    const d = board(fresh());
    const { role: _r, ...noRole } = d.confirmation!;
    const bad = { ...d, confirmation: noRole } as unknown as Drop;
    assert.equal(gateLabel(bad), STATE_LABEL.notConfirmed);
    assert.equal(gateLabel(d), STATE_LABEL.notConfirmed); // restaurant over board is malformed too
    const ok = recordConfirmation(fresh(), { actor: "Op", role: "operator", channel: "phone", callerName: "Fuzzy", offerVersion: offerVersion(fresh()) });
    assert.equal(gateLabel(ok), STATE_LABEL.confirmed);
  });
  it("[#160 RD-05] authorizeDrop refuses a malformed stored confirmation even when its fingerprint matches", () => {
    const d = board(fresh());
    assert.equal(d.confirmation!.fingerprint, offerVersion(d));
    assert.throws(() => authorizeDrop(d, "Mahendra"), { message: MSG.authorizeGateInvalid });
    assert.equal(MSG.authorizeGateInvalid, "Cannot authorize: the gate records on this Drop do not validate.");
  });
  it("[#160 RD-06] RD-20: a link confirmation saves through addDrop with its fields, and a record with no actor is refused", async () => {
    reset();
    const d = fresh();
    await addDrop(recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) }));
    const c = loadDrops()[0].confirmation!;
    assert.deepEqual([c.actor, c.channel, c.fingerprint], ["Fuzzy", "link", offerVersion(d)]);
    assert.ok(!Number.isNaN(Date.parse(c.at)));
    const good = recordConfirmation(d, { actor: "Fuzzy", channel: "link", offerVersion: offerVersion(d) });
    await refused({ ...good, confirmation: { ...good.confirmation!, actor: "" } }, INVALID);
    await refused({ ...good, confirmation: { ...good.confirmation!, at: "not a time" } }, INVALID);
  });
  it("[#160 RD-06] RD-23: a link decline saves through addDrop with its reason, and a record with no reason is refused", async () => {
    reset();
    const r = recordRejection(fresh(), { actor: "Fuzzy", channel: "link", reason: "Too many tacos" });
    await addDrop(r);
    assert.equal(loadDrops()[0].rejection?.reason, "Too many tacos");
    assert.equal(loadDrops()[0].rejection?.channel, "link");
    await refused({ ...r, rejection: { ...r.rejection!, reason: "" } }, "Cannot save: the decline record is missing its reason.");
  });
  it("[#160 RD-07] a non-boolean submitted flag with no confirmation record is refused", async () => {
    const d = submitted();
    assert.equal(d.confirmation, undefined);
    await refused({ ...d, submitted: "true" } as unknown as Drop, INVALID);
    await refused({ ...d, submitted: 1 } as unknown as Drop, INVALID);
  });
});
