import { qrModules } from "../../lib/claim/qr";

/** The pickup QR for a `/q/<token>` path, drawn as SVG. Scanning it is the Fulfillment slice. */
export function QrView({ path }: { path: string }) {
  const m = qrModules(path), n = m.length, quiet = 4;
  const cells: string[] = [];
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) cells.push(`M${x + quiet},${y + quiet}h1v1h-1z`); }));
  return (
    <svg data-testid="qr" data-qr-path={path} role="img" aria-label="Pickup QR code" viewBox={`0 0 ${n + quiet * 2} ${n + quiet * 2}`} width={220} height={220} shapeRendering="crispEdges" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 8 }}>
      <path d={cells.join("")} fill="#000" />
    </svg>
  );
}
