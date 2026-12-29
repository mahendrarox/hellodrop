"use client";
import {brandRed} from "../../../lib/brand";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BUNDLE_SERVES, MAX_MEDIA_BYTES, PICKUP_TIMEZONE_LABEL, TIMING_KEYS, timingErrors, type TimingKey, confirmDrop as validateForConfirm, createDrop, editDrop, formatCents, moneyComplete, parseMoneyToCents, parseQuantity, validateDrop, validateStored, type Drop } from "../../../lib/drops/drop";
import { MSG, authorizeDrop, confirmLinkPath, offerVersion, publishCheck, recordConfirmation, recordRejection, submitDrop } from "../../../lib/drops/gates";
import { DropCard, DropReview } from "./drop-views";
import { createLlmDraft } from "./llm-create";
import { addDrop, DROPS_KEY, loadDrops, saveDrop } from "./store";

const field: CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, fontSize: 16, padding: 8, marginBottom: 8, fontFamily: "inherit" };
const btn: CSSProperties = { minHeight: 44, minWidth: 44, padding: "0 14px", fontSize: 15, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", marginRight: 8, marginBottom: 8 };
const errorMessage = (e: unknown) => (e instanceof Error && e.message ? e.message : "The change could not be saved.");
const CONFLICT_NOTICE = "This Drop was changed in another tab. Your edit was not applied; the latest version is shown.";
const blank = { restaurant: "", dishName: "", description: "", portion: "", dropType: "bundle", serves: "", mediaUrl: "", mediaKind: "", priceText: "", regularPriceText: "", maxQtyText: "", pickupDate: "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "" };

const OPERATOR = "Operator";
export function DropsView() {
  const [drops, setDrops] = useState<Drop[]>([]);
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [publishNote, setPublishNote] = useState<Record<string, string>>({});
  const [declineReason, setDeclineReason] = useState("");
  const [callerName, setCallerName] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [portionDraft, setPortionDraft] = useState<string | null>(null);
  /** Conflict / refusal notices keyed by Drop id, so a notice for a deselected Drop shows when it is reopened. */
  const [notices, setNotices] = useState<Record<string, string>>({});
  const setNote = (id: string, msg: string) => setNotices((n) => { const { [id]: _, ...rest } = n; return msg ? { ...rest, [id]: msg } : rest; });
  /** The record as it was when the portion edit began; kept until commit, conflict, or cancel. */
  const [editBase, setEditBase] = useState<Drop | null>(null);
  /** Latest displayed records, and this tab's in-flight save (so a second action starts from its result). */
  const dropsRef = useRef<Drop[]>([]);
  /**
   * Per record id: the base captured when this tab's money edits began, how many of those edits are still
   * queued, and the field edits not yet committed (key -> text on screen). The base is kept while ANY field
   * edit is unfinished (a draft remains), however many saves have drained. Never shared across records.
   */
  type MoneyKey = "price" | "regular" | "qty";
  type Edit = { base: Drop; queued: number; drafts: Partial<Record<MoneyKey | TimingKey, string>> };
  const money = useRef(new Map<string, Edit>());
  /** Timing edits carry their OWN base per record: a money save never advances it, so an unfinished timing edit still conflicts. */
  const timing = useRef(new Map<string, Edit>());
  /** How many queued actions are unfinished; exposed as data-pending so tests wait on it instead of sleeping. */
  const [pendingCount, setPendingCount] = useState(0);
  const selectedRef = useRef<string | null>(null);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const show = (all: Drop[]) => { dropsRef.current = all; setDrops(all); };
  useEffect(() => {
    show(loadDrops());
    const onStorage = (e: StorageEvent) => { if (e.key === DROPS_KEY) show(loadDrops()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const [saveError, setSaveError] = useState("");
  const [instruction, setInstruction] = useState("");
  const [llmNotices, setLlmNotices] = useState<string[]>([]);
  /** Component state only: the notice is shown right away. The button stays enabled during the call (worst case: a second, separate draft). */
  async function llmCreate() {
    const out = await createLlmDraft(instruction);
    show(loadDrops());
    if (!out.ok) { setLlmNotices([out.notice]); return; }
    setLlmNotices(out.notices);
    select(out.drop.id);
    setInstruction("");
  }
  const [moneyDraft, setMoneyDraft] = useState<Record<string, string>>({});
  const [mediaName, setMediaName] = useState("");
  function pickMedia(file: File | undefined) {
    if (!file) return;
    const kind = file.type.startsWith("image/") ? "photo" : file.type.startsWith("video/") ? "video" : "";
    if (!kind) { setErrors({ media: "Choose a photo or video file" }); return; }
    if (file.size > MAX_MEDIA_BYTES) { setErrors({ media: "That file is too large (2 MB maximum)" }); return; }
    const r = new FileReader();
    r.onload = () => { setForm((f) => ({ ...f, mediaUrl: String(r.result), mediaKind: kind })); setMediaName(file.name); setErrors({}); };
    r.readAsDataURL(file);
  }
  const moneyValue = (key: MoneyKey, raw: string) => (key === "qty" ? parseQuantity(raw) : parseMoneyToCents(raw));
  const moneyPatchOf = (key: MoneyKey, v: number) => (key === "price" ? { priceCents: v } : key === "regular" ? { regularPriceCents: v } : { maxQty: v });
  /** Drops a record's money bookkeeping once nothing is queued and no field edit is still open (or the record is no longer on screen). */
  function releaseMoney(id: string, map = money.current) {
    const m = map.get(id);
    if (m && m.queued <= 0 && (selectedRef.current !== id || Object.keys(m.drafts).length === 0)) map.delete(id);
  }
  /** After this tab's own save lands: the other kind's base follows it only when that kind has nothing unfinished. */
  function advanceOther(other: Map<string, Edit>, id: string, saved: Drop) {
    const o = other.get(id);
    if (o && Object.keys(o.drafts).length === 0) o.base = saved;
  }
  function dropEdits(id: string) { money.current.delete(id); timing.current.delete(id); }
  /** Edits one money/quantity field of the selected Drop; an invalid or incomplete entry stays in form state only. */
  function editMoney(key: MoneyKey, raw: string) {
    setMoneyDraft((m) => ({ ...m, [key]: raw }));
    // The record id and its base revision are captured HERE, in the input handler, before queuing, per record id.
    // A later revision (own tab or another tab) and a selection change never affect a queued or unfinished edit.
    const id = sel!.id;
    const entry = money.current.get(id) ?? { base: sel!, queued: 0, drafts: {} };
    entry.drafts[key] = raw;
    entry.queued += 1;
    money.current.set(id, entry);
    const captured = entry.base;
    void after(id, async () => {
      const m = money.current.get(id);
      const base = m?.base ?? captured; // this tab's own earlier saves of THIS record advance it; nothing else does
      const v = moneyValue(key, raw);
      if (v === null || v === 0) return false;
      let patch: Partial<Pick<Drop, "priceCents" | "regularPriceCents" | "maxQty">> = moneyPatchOf(key, v);
      const committed: Partial<Record<MoneyKey, string>> = { [key]: raw };
      if (!moneyComplete(base)) {
        // an H8 draft has no money yet: gather every valid field typed so far and commit them together, or wait
        for (const k of ["price", "regular", "qty"] as const) {
          const t = m?.drafts[k];
          const kv = t === undefined ? null : moneyValue(k, t);
          if (k !== key && kv && t !== undefined) { patch = { ...patch, ...moneyPatchOf(k, kv) }; committed[k] = t; }
        }
        if (!moneyComplete({ ...base, ...patch })) return false;
      }
      const next = editDrop(base, patch);
      const saved = await persist(next, base);
      const cur = money.current.get(id);
      if (saved) {
        // a committed field's edit is finished only if no newer text was typed into it meanwhile
        const done = (k: MoneyKey) => committed[k] !== undefined;
        advanceOther(timing.current, id, saved);
        if (cur) {
          cur.base = saved;
          for (const k of ["price", "regular", "qty"] as const) if (done(k) && cur.drafts[k] === committed[k]) delete cur.drafts[k];
        }
        if (selectedRef.current === id) setMoneyDraft((d) => { const n = { ...d }; for (const k of ["price", "regular", "qty"] as const) if (done(k) && n[k] === committed[k]) delete n[k]; return n; });
      } else dropEdits(id);
      return !!saved;
    }).finally(() => {
      const m = money.current.get(id);
      if (m) { m.queued -= 1; releaseMoney(id); }
    });
  }
  /**
   * Edits one timing field of the selected Drop (same queued model as money, but its own base). The record id and base are captured
   * here, per record; an unfinished or refused value stays on screen as a draft and keeps the base. Every timing
   * draft on screen is judged together with the stored values, so an invalid window or cutoff is never saved.
   */
  function editTiming(key: TimingKey, raw: string) {
    setMoneyDraft((m) => ({ ...m, [key]: raw }));
    const id = sel!.id;
    const entry = timing.current.get(id) ?? { base: sel!, queued: 0, drafts: {} };
    entry.drafts[key] = raw;
    entry.queued += 1;
    timing.current.set(id, entry);
    const captured = entry.base;
    void after(id, async () => {
      const m = timing.current.get(id);
      // still wanted? A later edit of this field supersedes this one (it commits every draft together), and an
      // edit another callback already committed has no draft left; either way this callback has nothing to write
      if (m?.drafts[key] !== raw) return true;
      const base = m?.base ?? captured;
      let patch: Partial<Record<TimingKey, string>> = {};
      let cancelled = false;
      // the record is built inside the save lock from every draft on screen by then, so edits typed while this save
      // waited commit together with it (once) rather than as a second write; a refused set writes nothing
      const build = () => {
        const t = timing.current.get(id)?.drafts;
        const p: Partial<Record<TimingKey, string>> = {};
        for (const k of TIMING_KEYS) { const v = k === key ? t?.[k] ?? raw : t?.[k]; if (v !== undefined) p[k] = v; }
        if (Object.keys(timingErrors({ ...base, ...p })).length) {
          patch = {};
          cancelled = true;
          return null;
        }
        patch = p;
        return editDrop(base, p);
      };
      const saved = await persist(build, base, id);
      // cancelled entire: if the record is no longer on screen, say so on that record
      if (cancelled && selectedRef.current !== id) setNote(id, "Your pickup timing edit was not saved because it was not a valid time. The stored timing is unchanged.");
      const cur = timing.current.get(id);
      if (saved) {
        advanceOther(money.current, id, saved);
        if (cur) {
          cur.base = saved;
          for (const k of TIMING_KEYS) if (patch[k] !== undefined && cur.drafts[k] === patch[k]) delete cur.drafts[k];
        }
        if (selectedRef.current === id) setMoneyDraft((d) => { const n = { ...d }; for (const k of TIMING_KEYS) if (patch[k] !== undefined && n[k] === patch[k]) delete n[k]; return n; });
      } else dropEdits(id);
      return !!saved;
    }).finally(() => {
      const m = timing.current.get(id);
      if (m) { m.queued -= 1; releaseMoney(id, timing.current); }
    });
  }
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    const errs = validateDrop(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const d = createDrop(form);
    try { await addDrop(d); } catch (e) { setSaveError(e instanceof Error ? e.message : "The Drop could not be saved."); return; }
    setSaveError("");
    show(loadDrops());
    select(d.id);
    setForm(blank);
    setMediaName("");
  }
  /** Persist one record against the revision this tab last saw; on conflict, keep a notice for THAT record and show what is stored. */
  async function persist(d: Drop | (() => Drop | null), base: Drop, id = base.id, conflictMsg = CONFLICT_NOTICE): Promise<Drop | null> {
    let r: Awaited<ReturnType<typeof saveDrop>>;
    try { r = await saveDrop(d, base.rev, id); }
    catch (e) {
      // the store's specific refusal (no Web Locks, a write it will not persist) is shown on this record as written, never swallowed
      setNote(id, errorMessage(e));
      if (selectedRef.current === id) { setPortionDraft(null); setMoneyDraft({}); setEditBase(null); }
      return null;
    }
    show(loadDrops());
    if (r.ok) { setNote(id, ""); return r.drop; }
    setNote(id, conflictMsg);
    if (selectedRef.current === id) { setPortionDraft(null); setMoneyDraft({}); setEditBase(null); }
    return null;
  }
  async function update(d: Drop, base: Drop, conflictMsg = CONFLICT_NOTICE) { return (await persist(d, base, base.id, conflictMsg)) !== null; }
  /** Queues an action behind this tab's own in-flight save, handing it the record as now displayed. */
  function after(id: string, fn: (cur: Drop) => Promise<boolean>): Promise<boolean> {
    setPendingCount((n) => n + 1);
    // a throw from any queued action (editDrop, confirmDrop, the store) is shown on its record with its own message; none is swallowed
    const run = pending.current.then(async () => {
      const cur = dropsRef.current.find((x) => x.id === id);
      if (!cur) return false;
      try { return await fn(cur); } catch (e) { setNote(id, errorMessage(e)); if (selectedRef.current === id) { setPortionDraft(null); setMoneyDraft({}); setEditBase(null); } dropEdits(id); return false; }
    });
    pending.current = run;
    void pending.current.then(() => setPendingCount((n) => n - 1));
    return run;
  }
  const select = (id: string) => {
    const prev = selectedRef.current;
    selectedRef.current = id;
    setSelected(id); setPortionDraft(null); setMoneyDraft({}); setEditBase(null);
    // leaving a Drop abandons its on-screen field edits; edits already queued keep their captured base
    const mo = prev ? money.current.get(prev) : undefined;
    if (prev && mo) { mo.drafts = {}; releaseMoney(prev, money.current); }
    // a pending timing edit keeps its COMPLETE draft tuple (and captured base) while any of its saves is queued, so it
    // commits whole against its captured revision or is cancelled entire; it is never rebuilt from a cleared map
    const ti = prev ? timing.current.get(prev) : undefined;
    if (prev && ti && ti.queued <= 0) { ti.drafts = {}; releaseMoney(prev, timing.current); }
  };
  const sel = drops.find((d) => d.id === selected);

  return (
    <div>
      <div data-testid="queue-state" data-pending={pendingCount} hidden />
      <section data-testid="llm-form" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, margin: "0 0 8px" }}>Draft from an instruction</h2>
        <label>Instruction<textarea data-testid="llm-instruction" style={field} value={instruction} onChange={(e) => setInstruction(e.target.value)} /></label>
        <button type="button" data-testid="llm-create" style={btn} onClick={() => void llmCreate()}>Create draft</button>
        {llmNotices.map((n) => <div key={n} data-testid="llm-notice" role="alert" style={{ color: brandRed }}>{n}</div>)}
      </section>
      <form data-testid="drop-form" noValidate onSubmit={(e) => { e.preventDefault(); save(); }} style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>New Drop</h1>
        {saveError && <div data-testid="save-error" role="alert" style={{ color: brandRed }}>{saveError}</div>}
        <label>Restaurant<input data-testid="f-restaurant" style={field} value={form.restaurant} onChange={set("restaurant")} /></label>
        <label>Dish name<input data-testid="f-dish" style={field} value={form.dishName} onChange={set("dishName")} /></label>
        <label>Description<textarea data-testid="f-description" style={field} value={form.description} onChange={set("description")} /></label>
        <label>Exact portion<input data-testid="f-portion" style={field} value={form.portion} onChange={set("portion")} /></label>
        <label>Drop type
          <select data-testid="f-type" style={field} value={form.dropType} onChange={set("dropType")}>
            <option value="bundle">Bundle</option>
          </select>
        </label>
        <label>Serves
          <select data-testid="f-serves" style={field} value={form.serves} onChange={set("serves")}>
            <option value="">Choose…</option>
            {BUNDLE_SERVES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Dish photo or video<input data-testid="f-media" type="file" accept="image/*,video/*" style={field} onChange={(e) => pickMedia(e.target.files?.[0])} /></label>
        {mediaName && <div data-testid="media-selected">Selected: {mediaName}</div>}
        <label>Selling price ($)<input data-testid="f-price" inputMode="decimal" style={field} value={form.priceText} onChange={set("priceText")} /></label>
        <label>Verified regular menu price ($)<input data-testid="f-regular" inputMode="decimal" style={field} value={form.regularPriceText} onChange={set("regularPriceText")} /></label>
        <label>Maximum quantity<input data-testid="f-qty" inputMode="numeric" style={field} value={form.maxQtyText} onChange={set("maxQtyText")} /></label>
        <div data-testid="f-timezone">Times are in {PICKUP_TIMEZONE_LABEL}</div>
        <label>Pickup date<input data-testid="f-pickup-date" type="date" style={field} value={form.pickupDate} onChange={set("pickupDate")} /></label>
        <label>Pickup start time<input data-testid="f-pickup-start" type="time" style={field} value={form.pickupStart} onChange={set("pickupStart")} /></label>
        <label>Pickup end time<input data-testid="f-pickup-end" type="time" style={field} value={form.pickupEnd} onChange={set("pickupEnd")} /></label>
        <label>Order cutoff date<input data-testid="f-cutoff-date" type="date" style={field} value={form.cutoffDate} onChange={set("cutoffDate")} /></label>
        <label>Order cutoff time<input data-testid="f-cutoff-time" type="time" style={field} value={form.cutoffTime} onChange={set("cutoffTime")} /></label>
        {Object.entries(errors).map(([k, m]) => <div key={k} data-testid="form-error" role="alert" style={{ color: brandRed }}>{m}</div>)}
        <button type="submit" data-testid="save-draft" style={btn}>Save draft</button>
      </form>
      <div data-testid="drop-list">
        {drops.map((d) => (
          <div key={d.id}>
            <DropCard drop={d} />
            <button type="button" data-testid="open-review" style={btn} onClick={() => select(d.id)}>Review</button>
            <a data-testid="open-customer" href={`/d/${d.id}`} style={{ ...btn, display: "inline-flex", alignItems: "center", color: "#111" }}>Customer page</a>
          </div>
        ))}
      </div>
      {sel && (() => {
        const portion = portionDraft ?? sel.portion;
        const shownTiming = Object.fromEntries(TIMING_KEYS.map((k) => [k, moneyDraft[k] ?? sel[k]])) as Record<TimingKey, string>;
        const shownTimingErrors = timingErrors(shownTiming);
        const portionError = portion.trim() ? "" : "Exact portion is required";
        return (
          <div>
            <DropReview drop={sel} />
            {notices[sel.id] && <div data-testid="conflict-notice" role="alert" style={{ color: brandRed }}>{notices[sel.id]}</div>}
            <section data-testid="gates" style={{ marginBottom: 12 }}>
              <div data-testid="submitted-state">{sel.submitted ? "Submitted to the restaurant for review" : "Not yet submitted to the restaurant"}</div>
              <button type="button" data-testid="submit-review" style={btn} onClick={() => void after(sel.id, (cur) => update(submitDrop(cur), cur))}>Submit for review</button>
              <div data-testid="phone-log" style={{ marginBottom: 8 }}>
                <p data-testid="phone-log-note" style={{ margin: "4px 0" }}>Restaurant confirmation is logged from the restaurant's phone call: enter the caller's name and log the call here. The restaurant cannot confirm through the preview link.</p>
                <label>Caller name<input data-testid="phone-caller" style={field} value={callerName} onChange={(e) => { setCallerName(e.target.value); setPhoneError(""); }} /></label>
                <label>Decline reason<input data-testid="decline-reason" style={field} value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} /></label>
                <button type="button" data-testid="log-phone" style={btn} onClick={() => {
                  if (!callerName.trim()) { setPhoneError(MSG.phoneNameRequired); return; }
                  if (portionError) return;
                  // judge what is displayed: any unfinished or unsaved money edit, or an incomplete record, blocks confirmation
                  const unfinished = [money.current.get(sel.id), timing.current.get(sel.id)].some((m) => m && (m.queued > 0 || Object.keys(m.drafts).length));
                  if (Object.keys(moneyDraft).length || unfinished || Object.keys(validateStored(sel)).length || Object.keys(timingErrors(shownTiming)).length) { setNote(sel.id, "Fix the price, quantity and timing fields before confirming."); return; }
                  // the record id, revision and displayed values are captured at the click; if the record has moved on by the
                  // time this runs (another tab, or this tab's own refresh), the confirmation is refused, never applied to newer data
                  const seen = sel;
                  const name = callerName;
                  setPhoneError("");
                  // the name stays in the form until the save resolves; a successful save clears it so it cannot be reused by accident
                  void after(seen.id, async (cur) => {
                    if (cur.rev !== seen.rev) { setNote(seen.id, CONFLICT_NOTICE); return false; }
                    validateForConfirm(cur); // the record must be complete; the gate record itself is written below
                    const ok = await update(recordConfirmation(cur, { actor: OPERATOR, role: "operator", channel: "phone", callerName: name, offerVersion: offerVersion(cur) }), cur);
                    if (ok) setCallerName("");
                    return ok;
                  });
                }}>Log phone confirmation</button>
                <button type="button" data-testid="log-phone-decline" style={btn} onClick={() => {
                  if (!callerName.trim()) { setPhoneError(MSG.phoneNameRequired); return; }
                  const name = callerName, reason = declineReason;
                  setPhoneError("");
                  // Issue #151: recorded against the revision displayed at the click; if the offer moved on, refused and nothing recorded
                  const seen = sel;
                  void after(seen.id, async (cur) => {
                    if (cur.rev !== seen.rev) { setNote(seen.id, MSG.declineStale); return false; }
                    const ok = await update(recordRejection(cur, { actor: OPERATOR, role: "operator", channel: "phone", callerName: name, reason }), cur, MSG.declineStale);
                    if (ok) { setCallerName(""); setDeclineReason(""); } // cleared only once the save has resolved
                    return ok;
                  });
                }}>Log phone decline</button>
                {phoneError && <div data-testid="phone-log-error" role="alert" style={{ color: brandRed }}>{phoneError}</div>}
              </div>
              {(sel.confirmation || sel.rejection) && (() => { const r = sel.rejection ?? sel.confirmation!; return (
                <div data-testid="gate-record">{sel.rejection ? "Declined" : "Confirmed"} via {r.channel} — recorded by {r.actor} ({r.role}){r.callerName ? `, caller ${r.callerName}` : ""}{sel.rejection ? `, reason: ${sel.rejection.reason}` : ""} at {r.at}</div>
              ); })()}
              <button type="button" data-testid="authorize" style={btn} onClick={() => {
                const seen = sel; // Issue #151: authorize the revision displayed at the click, never a newer one
                void after(seen.id, async (cur) => {
                  if (cur.rev !== seen.rev) { setNote(seen.id, MSG.authorizeStale); return false; }
                  return update(authorizeDrop(cur, OPERATOR), cur, MSG.authorizeStale);
                });
              }}>Authorize publish</button>
              <button type="button" data-testid="publish" style={btn} onClick={() => setPublishNote((n) => ({ ...n, [sel.id]: (() => { const c = publishCheck(sel); return c.ok ? "Both gates passed — ready to publish." : c.reason; })() }))}>Publish</button>
              {publishNote[sel.id] && <div data-testid="publish-status" role="status">{publishNote[sel.id]}</div>}
              <label>Operator note<input data-testid="operator-note" style={field} value={sel.operatorNote ?? ""} onChange={(e) => { const v = e.target.value; void after(sel.id, (cur) => update(editDrop(cur, { operatorNote: v }), cur)); }} /></label>
              <div data-testid="confirm-link">Same-browser preview: {confirmLinkPath(sel)}</div>
              <p data-testid="preview-note" style={{ margin: "4px 0" }}>This preview opens only in this browser; it does not work on another device.</p>
            </section>
            <label>Edit portion<input data-testid="e-portion" style={field} value={portion} onChange={(e) => {
              const v = e.target.value;
              setPortionDraft(v);
              void after(sel.id, async (cur) => {
                const base = editBase ?? cur; // revision captured when the edit begins
                if (!editBase) setEditBase(base);
                if (!v.trim()) return false; // incomplete edit stays in form state only
                const ok = await update(editDrop(base, { portion: v }), base);
                if (ok) { setPortionDraft(null); setEditBase(null); }
                return ok;
              });
            }} /></label>
            {portionError && <div data-testid="portion-error" role="alert" style={{ color: brandRed }}>{portionError}</div>}
            <label>Edit selling price ($)<input data-testid="e-price" inputMode="decimal" style={field} value={moneyDraft.price ?? (sel.priceCents ? formatCents(sel.priceCents) : "")} onChange={(e) => editMoney("price", e.target.value)} /></label>
            <label>Edit regular menu price ($)<input data-testid="e-regular" inputMode="decimal" style={field} value={moneyDraft.regular ?? (sel.regularPriceCents ? formatCents(sel.regularPriceCents) : "")} onChange={(e) => editMoney("regular", e.target.value)} /></label>
            <label>Edit maximum quantity<input data-testid="e-qty" inputMode="numeric" style={field} value={moneyDraft.qty ?? (sel.maxQty ? String(sel.maxQty) : "")} onChange={(e) => editMoney("qty", e.target.value)} /></label>
            {(["price", "regular"] as const).some((k) => moneyDraft[k] !== undefined && (parseMoneyToCents(moneyDraft[k]) ?? 0) === 0) && <div data-testid="money-error" role="alert" style={{ color: brandRed }}>Enter an amount greater than zero</div>}
            {moneyDraft.qty !== undefined && parseQuantity(moneyDraft.qty) === null && <div data-testid="qty-error" role="alert" style={{ color: brandRed }}>Enter a whole number of 1 or more</div>}
            <div data-testid="e-timezone">Times are in {PICKUP_TIMEZONE_LABEL}</div>
            <label>Edit pickup date<input data-testid="e-pickup-date" type="date" style={field} value={shownTiming.pickupDate} onChange={(e) => editTiming("pickupDate", e.target.value)} /></label>
            <label>Edit pickup start time<input data-testid="e-pickup-start" type="time" style={field} value={shownTiming.pickupStart} onChange={(e) => editTiming("pickupStart", e.target.value)} /></label>
            <label>Edit pickup end time<input data-testid="e-pickup-end" type="time" style={field} value={shownTiming.pickupEnd} onChange={(e) => editTiming("pickupEnd", e.target.value)} /></label>
            <label>Edit order cutoff date<input data-testid="e-cutoff-date" type="date" style={field} value={shownTiming.cutoffDate} onChange={(e) => editTiming("cutoffDate", e.target.value)} /></label>
            <label>Edit order cutoff time<input data-testid="e-cutoff-time" type="time" style={field} value={shownTiming.cutoffTime} onChange={(e) => editTiming("cutoffTime", e.target.value)} /></label>
            {Object.entries(shownTimingErrors).map(([k, m]) => <div key={k} data-testid="timing-error" role="alert" style={{ color: brandRed }}>{m}</div>)}
            <label>Edit serves
              <select data-testid="e-serves" style={field} value={sel.serves} onChange={(e) => { const v = e.target.value as Drop["serves"]; void after(sel.id, (cur) => update(editDrop(cur, { serves: v }), cur)); }}>
                {BUNDLE_SERVES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
        );
      })()}
    </div>
  );
}
