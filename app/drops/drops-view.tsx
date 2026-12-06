"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BUNDLE_SERVES, MAX_MEDIA_BYTES, PICKUP_TIMEZONE_LABEL, TIMING_KEYS, timingErrors, type TimingKey, confirmDrop, createDrop, editDrop, formatCents, moneyComplete, parseMoneyToCents, parseQuantity, validateDrop, validateStored, type Drop } from "../../lib/drops/drop";
import { DropCard, DropReview } from "./drop-views";
import { addDrop, DROPS_KEY, loadDrops, saveDrop } from "./store";

const field: CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, fontSize: 16, padding: 8, marginBottom: 8, fontFamily: "inherit" };
const btn: CSSProperties = { minHeight: 44, minWidth: 44, padding: "0 14px", fontSize: 15, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", marginRight: 8, marginBottom: 8 };
const blank = { restaurant: "", dishName: "", description: "", portion: "", dropType: "bundle", serves: "", mediaUrl: "", mediaKind: "", priceText: "", regularPriceText: "", maxQtyText: "", pickupDate: "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "" };

export function DropsView() {
  const [drops, setDrops] = useState<Drop[]>([]);
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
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
  const money = useRef(new Map<string, { base: Drop; queued: number; drafts: Partial<Record<MoneyKey | TimingKey, string>> }>());
  const selectedRef = useRef<string | null>(null);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  /** Number of queued actions not yet finished; the queue is "settled" when it is zero (observable via data-testid="queue-state"). */
  const [inflight, setInflight] = useState(0);
  /** Per record id: sequence number of the newest timing-field edit, so an older queued edit that the newest one supersedes is skipped. */
  const timingSeq = useRef(new Map<string, number>());
  const show = (all: Drop[]) => { dropsRef.current = all; setDrops(all); };
  useEffect(() => {
    show(loadDrops());
    const onStorage = (e: StorageEvent) => { if (e.key === DROPS_KEY) show(loadDrops()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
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
  function releaseMoney(id: string) {
    const m = money.current.get(id);
    if (m && m.queued <= 0 && (selectedRef.current !== id || Object.keys(m.drafts).length === 0)) money.current.delete(id);
  }
  /** Edits one money/quantity field of the selected Drop; an invalid or incomplete entry stays in form state only. */
  function editMoney(key: MoneyKey, raw: string) {
    setMoneyDraft((m) => ({ ...m, [key]: raw }));
    // The record id and its base revision are captured HERE, in the input handler, before queuing, per record id.
    // A later revision, from another tab or from this tab, is never adopted silently; a selection change never affects a queued or unfinished edit.
    const id = sel!.id;
    const entry = money.current.get(id) ?? { base: sel!, queued: 0, drafts: {} };
    entry.drafts[key] = raw;
    entry.queued += 1;
    money.current.set(id, entry);
    const captured = entry.base;
    void after(id, async () => {
      const m = money.current.get(id);
      const base = m?.base ?? captured; // money edits only (portion/money deferral): see Issue #95 for timing, which never adopts a later revision silently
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
        if (cur) {
          cur.base = saved;
          for (const k of ["price", "regular", "qty"] as const) if (done(k) && cur.drafts[k] === committed[k]) delete cur.drafts[k];
        }
        if (selectedRef.current === id) setMoneyDraft((d) => { const n = { ...d }; for (const k of ["price", "regular", "qty"] as const) if (done(k) && n[k] === committed[k]) delete n[k]; return n; });
      } else money.current.delete(id);
      return !!saved;
    }).finally(() => {
      const m = money.current.get(id);
      if (m) { m.queued -= 1; releaseMoney(id); }
    });
  }
  /**
   * Edits one timing field of the selected Drop. Each edit carries an immutable {id, baseRev, displayed timing}
   * captured here, in the input handler: the base record as displayed and the full displayed timing tuple (sibling
   * drafts included). A later revision, from another tab or from this tab, is never adopted silently: the edit
   * saves the displayed window once against its captured revision, or it conflicts. A newer edit of the same
   * record supersedes an older one still queued (its tuple already contains the older edit's value).
   */
  function editTiming(key: TimingKey, raw: string) {
    setMoneyDraft((m) => ({ ...m, [key]: raw }));
    const id = sel!.id;
    // immutable: the record (and revision) the operator saw. While this tab has an unfinished edit of the record, that
    // edit's base is kept (a revision that landed since is never adopted); otherwise it is the record as displayed now.
    const open = money.current.get(id);
    const base = open && Object.keys(open.drafts).length ? open.base : sel!;
    const shown = Object.fromEntries(TIMING_KEYS.map((k) => [k, k === key ? raw : moneyDraft[k] ?? base[k]])) as Record<TimingKey, string>;
    const entry = open ?? { base, queued: 0, drafts: {} };
    entry.drafts[key] = raw;
    entry.queued += 1;
    money.current.set(id, entry);
    const seq = (timingSeq.current.get(id) ?? 0) + 1;
    timingSeq.current.set(id, seq);
    void after(id, async () => {
      if (timingSeq.current.get(id) !== seq) return false; // superseded by a newer edit carrying the full displayed window
      if (Object.keys(timingErrors(shown)).length) return false; // refused: stored timing unchanged
      const saved = await persist(editDrop(base, shown), base, () => timingSeq.current.get(id) === seq);
      const cur = money.current.get(id);
      if (!saved && timingSeq.current.get(id) !== seq) return false; // overtaken while waiting for the lock: the newer edit saves the displayed window
      if (saved) {
        if (cur) {
          cur.base = saved;
          for (const k of TIMING_KEYS) if (cur.drafts[k] === shown[k]) delete cur.drafts[k];
        }
        if (selectedRef.current === id) setMoneyDraft((d) => { const n = { ...d }; for (const k of TIMING_KEYS) if (n[k] === shown[k]) delete n[k]; return n; });
      } else money.current.delete(id);
      return !!saved;
    }).finally(() => {
      const m = money.current.get(id);
      if (m) { m.queued -= 1; releaseMoney(id); }
    });
  }
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    const errs = validateDrop(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const d = createDrop(form);
    await addDrop(d);
    show(loadDrops());
    select(d.id);
    setForm(blank);
    setMediaName("");
  }
  /** Persist one record against the revision this tab last saw; on conflict, keep a notice for THAT record and show what is stored. */
  async function persist(d: Drop, base: Drop, stillWanted?: () => boolean): Promise<Drop | null> {
    const r = await saveDrop(d, base.rev, stillWanted);
    show(loadDrops());
    if (!r.ok && r.superseded) return null;
    if (r.ok) { setNote(d.id, ""); return r.drop; }
    setNote(d.id, "This Drop was changed in another tab. Your edit was not applied; the latest version is shown.");
    if (selectedRef.current === d.id) { setPortionDraft(null); setMoneyDraft({}); setEditBase(null); }
    return null;
  }
  async function update(d: Drop, base: Drop) { return (await persist(d, base)) !== null; }
  /** Queues an action behind this tab's own in-flight save, handing it the record as now displayed. */
  function after(id: string, fn: (cur: Drop) => Promise<boolean>): Promise<boolean> {
    setInflight((n) => n + 1);
    const run = pending.current.then(() => { const cur = dropsRef.current.find((x) => x.id === id); return cur ? fn(cur) : false; });
    pending.current = run.catch(() => false);
    void pending.current.then(() => setInflight((n) => n - 1));
    return run;
  }
  const select = (id: string) => {
    const prev = selectedRef.current;
    selectedRef.current = id;
    setSelected(id); setPortionDraft(null); setMoneyDraft({}); setEditBase(null);
    // leaving a Drop abandons its on-screen field edits; edits already queued keep their captured base
    const m = prev ? money.current.get(prev) : undefined;
    if (prev && m) { m.drafts = {}; releaseMoney(prev); }
  };
  const sel = drops.find((d) => d.id === selected);

  return (
    <div>
      <form data-testid="drop-form" noValidate onSubmit={(e) => { e.preventDefault(); save(); }} style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>New Drop</h1>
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
        {Object.entries(errors).map(([k, m]) => <div key={k} data-testid="form-error" role="alert" style={{ color: "#b00020" }}>{m}</div>)}
        <button type="submit" data-testid="save-draft" style={btn}>Save draft</button>
      </form>
      <div data-testid="queue-state" data-settled={inflight === 0 ? "true" : "false"} hidden />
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
            {notices[sel.id] && <div data-testid="conflict-notice" role="alert" style={{ color: "#b00020" }}>{notices[sel.id]}</div>}
            <button type="button" data-testid="confirm" style={btn} onClick={() => {
              if (portionError) return;
              // judge what is displayed: any unfinished or unsaved money edit, or an incomplete record, blocks confirmation
              const m = money.current.get(sel.id);
              if (Object.keys(moneyDraft).length || (m && (m.queued > 0 || Object.keys(m.drafts).length)) || Object.keys(validateStored(sel)).length || Object.keys(timingErrors(shownTiming)).length) { setNote(sel.id, "Fix the price, quantity and timing fields before confirming."); return; }
              // capture exactly what the operator saw: record id, revision and displayed timing
              const seen = { id: sel.id, rev: sel.rev, timing: shownTiming };
              void after(seen.id, (cur) => {
                if (cur.rev !== seen.rev || TIMING_KEYS.some((k) => cur[k] !== seen.timing[k])) {
                  setNote(seen.id, "This Drop was changed in another tab. Your confirmation was not applied; the latest version is shown.");
                  return Promise.resolve(false);
                }
                return update(confirmDrop(cur), cur);
              });
            }}>Mark restaurant confirmed</button>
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
            {portionError && <div data-testid="portion-error" role="alert" style={{ color: "#b00020" }}>{portionError}</div>}
            <label>Edit selling price ($)<input data-testid="e-price" inputMode="decimal" style={field} value={moneyDraft.price ?? formatCents(sel.priceCents)} onChange={(e) => editMoney("price", e.target.value)} /></label>
            <label>Edit regular menu price ($)<input data-testid="e-regular" inputMode="decimal" style={field} value={moneyDraft.regular ?? formatCents(sel.regularPriceCents)} onChange={(e) => editMoney("regular", e.target.value)} /></label>
            <label>Edit maximum quantity<input data-testid="e-qty" inputMode="numeric" style={field} value={moneyDraft.qty ?? String(sel.maxQty)} onChange={(e) => editMoney("qty", e.target.value)} /></label>
            {(["price", "regular"] as const).some((k) => moneyDraft[k] !== undefined && (parseMoneyToCents(moneyDraft[k]) ?? 0) === 0) && <div data-testid="money-error" role="alert" style={{ color: "#b00020" }}>Enter an amount greater than zero</div>}
            {moneyDraft.qty !== undefined && parseQuantity(moneyDraft.qty) === null && <div data-testid="qty-error" role="alert" style={{ color: "#b00020" }}>Enter a whole number of 1 or more</div>}
            <div data-testid="e-timezone">Times are in {PICKUP_TIMEZONE_LABEL}</div>
            <label>Edit pickup date<input data-testid="e-pickup-date" type="date" style={field} value={shownTiming.pickupDate} onChange={(e) => editTiming("pickupDate", e.target.value)} /></label>
            <label>Edit pickup start time<input data-testid="e-pickup-start" type="time" style={field} value={shownTiming.pickupStart} onChange={(e) => editTiming("pickupStart", e.target.value)} /></label>
            <label>Edit pickup end time<input data-testid="e-pickup-end" type="time" style={field} value={shownTiming.pickupEnd} onChange={(e) => editTiming("pickupEnd", e.target.value)} /></label>
            <label>Edit order cutoff date<input data-testid="e-cutoff-date" type="date" style={field} value={shownTiming.cutoffDate} onChange={(e) => editTiming("cutoffDate", e.target.value)} /></label>
            <label>Edit order cutoff time<input data-testid="e-cutoff-time" type="time" style={field} value={shownTiming.cutoffTime} onChange={(e) => editTiming("cutoffTime", e.target.value)} /></label>
            {Object.entries(shownTimingErrors).map(([k, m]) => <div key={k} data-testid="timing-error" role="alert" style={{ color: "#b00020" }}>{m}</div>)}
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
