/**
 * Issue #158 - a small QR encoder: byte mode, error correction L, version 3 (29x29, up to 53 bytes), which fits
 * `/q/<40-hex token>`. Returns the module grid; the renderer draws it. Layout follows ISO/IEC 18004.
 */
const SIZE = 29, DATA_CW = 55, EC_CW = 15;

function rsGenerator(degree: number, mul: (a: number, b: number) => number): number[] {
  let g = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(g.length + 1).fill(0);
    g.forEach((c, j) => { next[j] ^= mul(c, root); next[j + 1] ^= c; });
    g = next; root = mul(root, 2);
  }
  return g.slice().reverse().slice(1); // highest-degree coefficient (always 1) dropped
}
function gfMul(a: number, b: number): number {
  let r = 0;
  for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); r ^= ((b >>> i) & 1) * a; }
  return r & 0xff;
}
function reedSolomon(data: number[]): number[] {
  const gen = rsGenerator(EC_CW, gfMul);
  const rem = new Array<number>(EC_CW).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift()!;
    rem.push(0);
    gen.forEach((c, i) => { rem[i] ^= gfMul(c, f); });
  }
  return rem;
}

export function qrModules(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  if (bytes.length > 53) throw new Error("QR payload too long");
  const bits: number[] = [];
  const push = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  push(0b0100, 4); push(bytes.length, 8); bytes.forEach((b) => push(b, 8));
  push(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < DATA_CW; pad ^= 0xec ^ 0x11) data.push(pad);
  const all = [...data, ...reedSolomon(data)];

  const mods = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const fn = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const set = (x: number, y: number, dark: boolean) => { mods[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < SIZE; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
      const dist = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, dist !== 2 && dist !== 4);
    }
  };
  finder(3, 3); finder(SIZE - 4, 3); finder(3, SIZE - 4);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(22 + dx, 22 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const formatBits = (mask: number) => {
    const d = (1 << 3) | mask; let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((d << 10) | rem) ^ 0x5412;
  };
  const drawFormat = (mask: number) => {
    const b = formatBits(mask), g = (i: number) => ((b >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, g(i));
    set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, g(i));
    for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, g(i));
    set(8, SIZE - 8, true);
  };
  drawFormat(0);
  let i = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < SIZE; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? SIZE - 1 - vert : vert;
      if (!fn[y][x] && i < all.length * 8) { mods[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
    }
  }
  const masks = [(x: number, y: number) => (x + y) % 2 === 0, (_: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const penalty = (m: boolean[][]) => {
    let p = 0;
    for (let a = 0; a < SIZE; a++) for (const row of [true, false]) {
      let run = 1;
      for (let b = 1; b < SIZE; b++) { const cur = row ? m[a][b] : m[b][a], prev = row ? m[a][b - 1] : m[b - 1][a]; if (cur === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; }
    }
    for (let y = 0; y < SIZE - 1; y++) for (let x = 0; x < SIZE - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    return p;
  };
  let best = 0, bestScore = Infinity, bestGrid = mods;
  masks.forEach((fnMask, k) => {
    const g = mods.map((r) => r.slice());
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!fn[y][x] && fnMask(x, y)) g[y][x] = !g[y][x];
    const s = penalty(g); if (s < bestScore) { bestScore = s; best = k; bestGrid = g; }
  });
  const out = bestGrid.map((r) => r.slice());
  mods.length = 0; mods.push(...out);
  drawFormat(best);
  return mods;
}
