// One response updates every count. Polls cannot overwrite a newer hold response.
const el = id => document.getElementById(id);
const sheet = document.querySelector("dialog");
const fill = (key, value) => document.querySelectorAll("[data-" + key + "]").forEach(node => node.textContent = value);
const money = cents => "$" + (cents / 100).toFixed(2);
const errors = {
  input: "Enter a fictional number from the range above.",
  wait: "A checkout is already open for this number. Finish it there, or try again later.",
  limit: "This quantity exceeds the limit for this number.",
  capacity: "Another buyer just held a tray. Check availability again.",
  paused: "Reservations are unavailable right now.",
  retry: "Check your existing reservation before trying again.",
  rate: "Too many reservations. Please wait ten minutes."
};
let offer, timer, revision = 0, quantity = 1, saving = false;

function change(amount) {
  const max = Math.min(offer.free, offer.limit);
  quantity = Math.max(1, Math.min(max, quantity + amount));
  el("step").hidden = max <= 1;
  el("single").hidden = max !== 1;
  el("units").textContent = quantity;
  el("less").disabled = quantity <= 1;
  el("more").disabled = quantity >= max;
  el("total").textContent = money(quantity * offer.cents);
}

function render(data) {
  offer = data;
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: data.zone, weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short"
  });
  const pickup = date.formatRange(new Date(data.pickupStart), new Date(data.pickupEnd));
  fill("time", pickup + " · Restaurant pickup");
  fill("name", data.name);
  fill("seller", data.seller);
  fill("price", money(data.cents) + " each");
  fill("stock", data.free ? data.free + " left" : data.soldOut ? "Sold out" : "All being claimed");
  el("address").textContent = data.address + " · No actual pickup";
  el("open").textContent = data.own ? "View hold" : data.free ? "Reserve for " + money(data.cents) :
    data.soldOut ? "Sold out" : "Check again";
  el("open").disabled = data.soldOut && !data.own;
  el("order").hidden = !!data.own || !data.free;
  el("refresh").hidden = !!data.own || data.free > 0 || data.soldOut;
  change(0);
  const hold = data.own;
  el("result").textContent = !hold ? "" : hold.pending ?
    "Hold time ended. Waiting for confirmation. No payment taken." :
    hold.units + " held for " + money(hold.units * data.cents) + " until " +
      new Date(hold.expiresAt).toLocaleTimeString("en-US", { timeZone: data.zone, timeZoneName: "short" }) +
      ". No payment taken.";
  if (hold) el("phone").value = "";
}

async function update(input) {
  if (saving) return;
  const ticket = ++revision;
  clearTimeout(timer);
  saving = !!input;
  if (input) {
    el("reserve").disabled = el("more").disabled = el("less").disabled = el("phone").disabled = true;
    el("error").textContent = "";
    el("result").textContent = "Holding your tray…";
  }
  try {
    const response = await fetch(input ? "/hold" : "/offer", {
      method: input ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: input ? { "Content-Type": "application/json" } : {},
      body: input ? JSON.stringify(input) : undefined
    });
    const data = await response.json();
    if (ticket !== revision) return;
    if (!response.ok) {
      if (input && errors[data.error]) {
        el("error").textContent = errors[data.error];
        saving = false;
        return await update();
      }
      throw new Error();
    }
    if (data.own || !offer) el("error").textContent = "";
    render(data);
  } catch {
    if (ticket !== revision) return;
    offer = undefined;
    fill("stock", "Availability unavailable");
    el("order").hidden = true;
    el("result").textContent = "";
    el("open").textContent = "Check again";
    el("open").disabled = false;
    el("refresh").hidden = false;
    el("error").textContent = "Could not verify your hold. Check again.";
  } finally {
    if (input) el("reserve").disabled = el("phone").disabled = false;
    if (ticket === revision) {
      saving = false;
      const delay = offer?.free ? 30000 : 10000;
      timer = setTimeout(() => update(), delay);
    }
  }
}
el("order").onsubmit = event => {
  event.preventDefault();
  if (offer?.free && !offer.own) update({ units: quantity, phone: el("phone").value });
};
el("more").onclick = () => change(1);
el("less").onclick = () => change(-1);
el("open").onclick = () => {
  if (!offer) return void update();
  sheet.showModal();
  update();
};
el("refresh").onclick = () => update();
el("close").onclick = () => sheet.close();
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
window.addEventListener("pageshow", event => { if (event.persisted) update(); });
update();
