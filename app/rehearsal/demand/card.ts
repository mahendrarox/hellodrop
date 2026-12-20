import { LOGO_RED, TAIL_PATH, DROPLET_PATH } from "../../logo-icon";
import { cardFacts, type Demand } from "../../../lib/demand/report";

// Render once. The preview, native share and download all use these same pixels.
// This renderer is exclusive to the synthetic rehearsal, with a permanent label.
export async function renderDemoCard(report: Demand) {
  const facts = cardFacts(report);
  if (!facts) throw new Error("Unavailable card");
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const c = canvas.getContext("2d")!;
  const cream = "#fff6dc",
    ink = "#241911",
    red = "#e82d1e",
    gold = "#ffdc60";
  function box(x: number, y: number, w: number, h: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function text(value: string, y: number, size: number, color: string, width = 870, weight = 800) {
    c.font = weight + " " + size + "px 'DM Sans', Arial, sans-serif";
    c.fillStyle = color;
    c.textAlign = "center";
    c.fillText(value, 540, y, width);
  }
  box(0, 0, 1080, 1920, 0, red);
  box(52, 95, 976, 1730, 48, cream);
  c.save();
  c.translate(300, 175);
  c.scale(1.9, 1.9);
  c.rotate(-0.1);
  box(6, 6, 52, 42, 12, LOGO_RED);
  c.fill(new Path2D(TAIL_PATH));
  c.fillStyle = cream;
  c.fill(new Path2D(DROPLET_PATH));
  c.restore();
  c.save();
  c.translate(68, 0);
  text("HelloDrop", 252, 74, ink);
  c.restore();
  text(facts.restaurant, 410, 96, ink);
  text(facts.area + "   /   " + facts.dish, 488, 49, ink, 810, 600);
  // Stopwatch face and the receipt tear line.
  box(483, 557, 114, 45, 16, ink);
  box(515, 590, 50, 55, 0, ink);
  c.save();
  c.translate(540, 977);
  c.fillStyle = ink;
  c.beginPath();
  c.arc(0, 14, 377, 0, 2 * Math.PI);
  c.fill();
  c.fillStyle = gold;
  c.strokeStyle = ink;
  c.lineWidth = 12;
  c.beginPath();
  c.arc(0, 0, 377, 0, 2 * Math.PI);
  c.fill();
  c.stroke();
  for (let i = 0; i < 60; i++) {
    box(i % 5 === 0 ? -5 : -2, -352, i % 5 === 0 ? 10 : 4, i % 5 === 0 ? 36 : 17, 2, ink);
    c.rotate(Math.PI / 30);
  }
  c.restore();
  text("SOLD OUT IN", 898, 72, ink, 540);
  text(facts.duration, 1080, 171, ink, 595);
  text(facts.units, 1195, 52, ink, 427, 700);
  c.setLineDash([16, 14]);
  c.strokeStyle = "#bcae90";
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(94, 1443);
  c.lineTo(986, 1443);
  c.stroke();
  for (const x of [52, 1028]) {
    c.beginPath();
    c.arc(x, 1443, 32, 0, Math.PI * 2);
    c.fillStyle = red;
    c.fill();
  }
  text(facts.interest || "Thanks, " + facts.area + "!", 1552, 52, ink, 834);
  text("hellodrop.ai", 1636, 52, red, 800, 700);
  box(244, 1693, 592, 82, 41, ink);
  text("DEMO   /   SIMULATED SALES", 1747, 33, cream, 538);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG unavailable"))), "image/png"),
  );
  return new File([blob], "HelloDrop-Sold-Out-Demo.png", { type: "image/png" });
}
