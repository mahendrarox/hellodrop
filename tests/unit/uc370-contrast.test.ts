import { test } from "node:test";
import assert from "node:assert/strict";
import { SHELL_BG, SHELL_MUTED, SHELL_TEXT } from "../../app/site-shell";

const full = (h: string) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h);
const lum = (short: string) => {
  const hex = full(short);
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("[#169 RD-18] footer/secondary text on the black shell has contrast of at least 4.5:1", () => {
  assert.ok(ratio(SHELL_MUTED, SHELL_BG) >= 4.5);
  assert.ok(ratio(SHELL_TEXT, SHELL_BG) >= 4.5);
});
