import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { stagingPreviewAllowed } from "../../../lib/feed/preview";
import { privatePassQr, type PrivatePass } from "../../../lib/commerce/private-pass";
import { PassCard } from "../pass-card";
import { SAMPLE_PASS_TOKEN, SAMPLE_PASS_CODE, samplePassOrigin } from "../../../lib/commerce/sample-pass";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "HelloDrop · Sample pickup pass",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
// Synthetic public sample only. Real pass routes depend on the F2 trusted
// server connection, protected deployment and explicit owner authorization.
const fixture: PrivatePass = {
  token: SAMPLE_PASS_TOKEN,
  code: SAMPLE_PASS_CODE,
  restaurant: "Sample restaurant",
  address: "Sample pickup address · Prosper, TX",
  drop: "Family Biryani",
  units: 2,
  unitCents: 2500,
  pickupStart: "2026-12-20T23:00:00Z",
  pickupEnd: "2026-12-21T02:00:00Z",
  timeZone: "America/Chicago",
  pickupWindow: "5–8 PM",
  available: true,
};
export default async function Preview({ params }: { params: Promise<{ token: string }> }) {
  if (!stagingPreviewAllowed(process.env) || (await params).token !== SAMPLE_PASS_TOKEN) notFound();
  const origin = samplePassOrigin((await headers()).get("host"), process.env);
  if (!origin) notFound();
  return (
    <>
      <div
        style={{
          background: "#fef3c7",
          color: "#78350f",
          textAlign: "center",
          padding: 8,
          font: "600 13px system-ui",
        }}
      >
        Sample pass · no payment or pickup
      </div>
      <PassCard pass={fixture} qr={await privatePassQr(origin, fixture.token, true)} />
    </>
  );
}
