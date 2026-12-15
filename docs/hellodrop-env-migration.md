# HelloDrop environment configuration migration
New projects use HELLODROP_ENV, HELLODROP_ALLOW_SMS, HELLODROP_STAGING_SUPABASE_REF and HELLODROP_PRODUCTION_SUPABASE_REF. STRIPE_SECRET_KEY and NEXT_PUBLIC_SUPABASE_URL retain vendor names. See .env.example. Legacy DEALSPRO_ names remain accepted; conflicting pairs refuse startup, including empty strings.
1. Merge and validate compatibility code before relying on new-only names.
2. Configure staging and production independently. In the dedicated staging project even Vercel's Production target must use HELLODROP_ENV=staging, test Stripe credentials and staging database. SMS remains false.
3. For existing deployments add matching canonical values, redeploy and verify startup, then remove legacy names and redeploy. Never mix production secrets into staging.
4. Remove compatibility aliases only in a separately reviewed change after every active deployment and CI consumer has migrated.
This change does not provision infrastructure or activate checkout or messages. Actual environment isolation still requires operational verification.
