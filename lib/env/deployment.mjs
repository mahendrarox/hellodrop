import { createHash } from "node:crypto";

// Public identifiers are pinned independently of mutable hosting variables.
// Rotating a project requires review. Never put keys or tokens in this file.
/** @type {Readonly<{preview:string, production:string, stagingDb:string, productionDb:string}>} */
const pins = Object.freeze({
  preview: "d0162abffce693e3baf68b7ab0dc28f59c43d82866e6a7d783a5dda6bb5b9dc1",
  production: "79bd42ddd342479ff43201f64b98605e0cf6c9e65aa94a238579c8e216fc4694",
  stagingDb: "ecdb918aa3950ce9044be7f496472aab14313aa80794a317f81cfc340343b02c",
  productionDb: "d3aef273752b8256e6054f824479d82d798c7cc83f15fb30837cc4099cee7501",
});
const fingerprint = value => createHash("sha256").update(value ?? "").digest("hex");
function requireMatch(ok, field) {
  if (!ok) throw new Error("[deployment] REFUSED: " + field);
}

// Shared by next.config (before any static output) and the server entry point.
// The optional pin set is for isolated fixtures. Neither entry accepts it from env.
export function assertDeployment(env, expected = pins) {
  const supplied = k => env[k] !== undefined;
  if (!["VERCEL","VERCEL_ENV","VERCEL_PROJECT_ID","VERCEL_URL","VERCEL_TARGET_ENV"].some(supplied)) return;
  const preview = env.VERCEL_ENV === "preview";
  const target = preview ? "staging" : "production";
  requireMatch(preview || env.VERCEL_ENV === "production", "unknown deployment type");
  requireMatch(!supplied("VERCEL_TARGET_ENV") || env.VERCEL_TARGET_ENV === env.VERCEL_ENV, "target mismatch");
  requireMatch(fingerprint(env.VERCEL_PROJECT_ID) === (preview ? expected.preview : expected.production), "hosting project");
  requireMatch(env.HELLODROP_ENV === target && (!supplied("DEALSPRO_ENV") || env.DEALSPRO_ENV === target), "environment");
  requireMatch(preview ? env.HELLODROP_STAGING === "1" : !supplied("HELLODROP_STAGING"), "build surface");
  requireMatch(!supplied("HELLODROP_LOCAL_REHEARSAL") && !supplied("HD_LOOPBACK_TEST") && !supplied("HD_TEST_DIRECTORY"), "local-only settings");
  for (const [suffix, pin] of [["STAGING_SUPABASE_REF",expected.stagingDb],["PRODUCTION_SUPABASE_REF",expected.productionDb]]) {
    const ref = env["HELLODROP_"+suffix];
    requireMatch(fingerprint(ref) === pin && (!supplied("DEALSPRO_"+suffix) || env["DEALSPRO_"+suffix] === ref), "database identity");
  }
  const ref = preview ? env.HELLODROP_STAGING_SUPABASE_REF : env.HELLODROP_PRODUCTION_SUPABASE_REF;
  const origin = "https://"+ref+".supabase.co";
  // An empty query delimiter is present in the original staging origin.
  requireMatch([origin,origin+"/",origin+"?",origin+"/?"].includes(env.NEXT_PUBLIC_SUPABASE_URL), "database origin");
  requireMatch(env.LIVE_PAYMENTS === "off", "payments must stay off during rehearsal");
  requireMatch(env.HELLODROP_ALLOW_SMS === "false" && (!supplied("DEALSPRO_ALLOW_SMS") || env.DEALSPRO_ALLOW_SMS === "false") &&
    ["AUTH","MARKETING","TRANSACTIONAL"].every(k => !supplied("HELLODROP_ALLOW_"+k+"_SMS") || env["HELLODROP_ALLOW_"+k+"_SMS"] === "false"),
    "messages must stay off during rehearsal");
  if (!preview) {
    requireMatch(!Object.keys(env).some(k => k.startsWith("HD_")), "private preview configuration on public build");
    requireMatch(!supplied("STRIPE_SECRET_KEY") || /^sk_live_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY), "production payment mode");
    return;
  }
  if (supplied("HD_STUDIO_REF") || supplied("HD_STUDIO_PROJECT_ID") || supplied("HD_STUDIO_SETUP") || supplied("HD_STUDIO_RUN")) {
    requireMatch(env.HD_STUDIO_REF === ref && env.HD_STUDIO_PROJECT_ID === env.VERCEL_PROJECT_ID, "Studio scope");
  }
  if (supplied("HD_CATALOG_TEST")) {
    requireMatch(env.HD_CATALOG_TEST === "1" && env.HD_PILOT === "1" && env.HD_STUDIO_SETUP === "1" &&
      env.HD_STRIPE_TEST === "1" && !supplied("HD_STUDIO_STRIPE_RUN") && !supplied("HD_VERIFY_PILOT") &&
      !supplied("HD_SMS_PREVIEW") && !supplied("HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION"), "private publication sandbox");
  }
  if (supplied("HD_STUDIO_STRIPE_RUN")) {
    requireMatch(supplied("STRIPE_SECRET_KEY") && env.HD_PILOT === "1" && env.HD_STUDIO_SETUP === "1" &&
      env.HD_STUDIO_REF === ref && env.HD_STUDIO_PROJECT_ID === env.VERCEL_PROJECT_ID &&
      !supplied("HD_VERIFY_PILOT") && !supplied("HD_SMS_PREVIEW") && !supplied("HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION") &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[1-9][0-9]{0,8}$/.test(env.HD_STUDIO_STRIPE_RUN ?? ""),
      "approved Studio sandbox version");
  }
  if (supplied("STRIPE_SECRET_KEY") || supplied("HD_STRIPE_TEST") || supplied("HD_TEST_WEBHOOK")) {
    requireMatch(!supplied("HD_STUDIO_RUN") && !supplied("HD_CUSTOMER_REHEARSAL_V2") && env.HD_STRIPE_TEST === "1" &&
      /^sk_test_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY ?? "") &&
      /^whsec_[A-Za-z0-9_]{16,}$/.test(env.HD_TEST_WEBHOOK ?? ""), "isolated payment sandbox");
  }
}
