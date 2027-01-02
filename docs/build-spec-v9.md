# HelloDrop Build Spec v9 — FINAL

**Status: FINAL, approved by Mahendra Dec 15, 2026 ("Use the requirements in the v9 as latest and final"). This document supersedes V2.60 (917 cases) and all earlier amendments for build purposes. Earlier material is History/reference only; where it differs from v9, v9 wins.**

**Marshall amendment note (founder-approved direction, Dec 15):** v9 F-17 omits Marshall by name. Approval under R-1 means the Marshall two gates: (1) the restaurant confirms the exact offer version (actor/channel recorded), and (2) the founder authorizes publication. Both are recorded in audit (O-9); R-20 invalidation on material change applies to both; unapproved runs are never shown and never open. O-10 pause and O-12 alerts are Marshall monitoring controls. Build to this stricter two-gate rule.

**LIVE_PAYMENTS is off** until every §13 launch gate is checked by the owner (O-13..O-16). Legacy payment-link entry points must respect LIVE_PAYMENTS=off.

---

# HelloDrop build spec v9

**December 16, 2026 · Approved mobile design. Keep the dish tabs, pickup area, video thumbnails and restaurant comparison. The Studio homepage follows D-30 below. See section 5 and tests T-8, T-10 and T-101–T-105. Original v9 approval remains December 15, 2026.**

This tab is the only source of truth for the build. It replaces every earlier section and amendment, which remain in the History tab for reference only. Where the two differ, this tab wins and the History tab is not to be built from. Status: FINAL — approved by the owner Dec 15, 2026 (the source docx read "draft for owner approval"; that approval has been given).

## 1. Scope, launch settings and build order

### Step 4a · Concurrent publications in the private staging workspace

- [#483 RD-01] R-1 S-3 X-8 T-73 T-74. Submit the saved, validated revision for review. The restaurant session can see only submitted, current versions. The founder can publish only after a different restaurant principal has approved that version. Before publication edits invalidate approval. After publication reject edits, including on stopped sales. Keep the exact published revision visible until archived. A copy needs fresh review and approvals. Reject missing media, invalid times, archived versions and expired approvals. Stop sales by changing the generation immediately. Existing payment recovery and passes survive.
- [#483 RD-02] D-7 T-33 T-73 T-74. Each publication owns stock and payment state. Bind an authenticated Stripe test notification to the publication through its session before rechecking the payment. Keep order, QR, payment and refund identities distinct. Protect overlapping pickup numbers with a database constraint across the pilot workspace, including earlier active passes. Release expired reservations on the next save. A paid order remains in history.
- Migration 011 requires separate staging authorization, backup and rehearsal. Its down script refuses to discard new decisions or transactions. Installing it alone does not expose a route or turn on payments. The five-Drop automated rehearsal uses a simulated provider. Hosted checkout still needs a separate test.

### Step 4b · Studio and restaurant controls on a phone

- [#485 RD-01] R-1 S-3 T-73 T-74. A completed draft links to its saved preview. Restaurant review uses a separate signed-in test session at /pickup/approvals. Show the exact saved version, contents, allergens, pricing, media, timings and payment terms before approval. Reject cross-origin writes. A new revision must return for approval.
- [#485 RD-02] D-7 X-8 T-33 T-73. A Studio founder can publish a restaurant-approved revision, see its status, remaining units and staging customer link, and stop sales. Update the list on focus and every 20 seconds. Saved drafts and direct editor links keep published Drops locked, including stopped sales. Make a copy starts a new draft from saved terms only, with fresh approvals required. Require a fresh read after an uncertain result. Keep HD_CATALOG_TEST unset until customer routing, checkout recovery and older passes have been tested together and staging activation has approval.

### Step 4c · Routing an order to the approved Drop

- [#488 RD-01] D-7 R-1 T-73 T-74. Resolve every customer page, quantity, price and cover from a published revision. Refresh the market at least once a minute while active, leaving an open checkout alone. Stop removes the sale and retains payment recovery. My passes uses only the signed-in device, including earlier paid versions. Proposed migration 012 grants only the limited server role access to the device-scoped version lookup.
- [#488 RD-02] S-3 C-13 X-8 T-32 T-33. Select the exact published version on the server for customer claims, payment verification, refunds and pickup. Reject missing, stale or mismatched versions. Match signed notifications by stored checkout session. Browser return locates a Drop but never creates a receipt. Recheck test payment evidence server-side. In the private pilot match a four-digit code across unended Drops at the same approved restaurant, street address and city. Show current Central pickup windows before later ones and exclude ended or cancelled pickups. Bind pickup confirmation to the matched version. Retain the original private staging preview when the catalog is off.


### Step 4d · Pack choices in the private test-card catalog

- [#536 RD-01] D-23 D-48 D-50 D-51 R-1 S-3 T-73 T-74. Group exact approved restaurant, address and Central service date; price-ordered packs retain distinct versions. A closed or sold-out sibling remains selectable without reopening it. An exact direct link selects that pack; one pack needs no tabs. Shared face shows scrolling pack pills between restaurant and occasion, selected white and targets at least 44px.
- [#536 RD-02] D-50 C-13 T-33 L-11. Select the entire offer and reset local checkout quantity by version, never start or move a hold by browsing. Preserve the untrusted link source through pack selection and checkout; test-card source verification and customer cancellation are separate Stripe integration work, not enabled by this change. No real payments, hosted activation or database change.

### Step 4e · Coming soon and per-Drop reminders (private staging)

- [#549 RD-01] D-23 D-45 D-50 D-51 T-34 T-73. Private non-card approved practice scheduled publication on homepage and direct link; open first then earliest; exclude unapproved, stopped, cancelled or full. Catalog parity and unopened packs remain #557 RD-01.
- [#549 RD-02] D-13 D-45 C-6 T-34. Use server-authoritative time and opening eligibility, including the exact opening boundary and incorrect device clocks. Display Coming soon, local opening time and a countdown in the final 48 hours without stock remaining. No early hold, checkout or payment by direct API. Test 320, 390 and 430px, background/foreground and preservation of the generic Alerts draft across opening. Studio previews both states in #557 RD-02. Reaching zero on a client clock alone never enables checkout.
- [#557 RD-01] D-23 D-45 D-50 D-51 T-34 T-73. Finish scheduled catalog parity and unopened pack selection without relaxing Stripe eligibility or early claim/hold/payment gates.
- [#557 RD-02] D-13 D-45 C-6 T-34 S-3. Studio Preview as live before opening and open, consistent with customer; server authority and unavailable-state gates remain.
- [#557 RD-03] M-8 M-23 T-33. Use the existing Alerts form and consent. Save one durable reminder per person and Drop, including a returning member path. Handle changed opening times, cancellation, stopped numbers, already purchased, quiet hours and weekly limits. No sending, no success without confirmed persistence, no public activation; any migration candidate is reversible and remains uninstalled.

HelloDrop sells limited batches of food from local restaurants. Customers pick an area and a dish, see one Drop at a time, tap a thumbnail or swipe sideways to switch offers, and tap View details or swipe up to see the full offer. Each Drop has one claim action. Local creators send customers to permanent Drop links and earn credit under sections 9–11.

Before writing any code

S-1. Inspect the existing repository and list, for each requirement here, whether current code is reused, changed or replaced. Wait for the owner's yes on every item marked changed or replaced.

S-2. Every public link that works today keeps working, including /r/{slug} restaurant links, by redirect if needed.

S-3. Working behaviour is never removed until its replacement passes its tests on staging.

**December 17, 2026 · Creator-first pilot (founder-directed, #342).** HelloDrop is a demand-driven marketplace. The first public launch must prove the restaurant → creator → customer → paid claim → redeemed pass → reconciled earnings loop. The 72-hour target is staging-only and conditional on F1b recovery, Stripe test setup, CI and independent review. It is not public launch or permission to move real money.

Launch settings. Every value is a named setting, never a literal in code.

| Setting | Launch value | Notes |
|---|---|---|
| LIVE_PAYMENTS | off | off, owner_only or on. Section 13 |
| DROPLIST_ENABLED | off | Turned on in phase 3 |
| CREATOR_PROGRAM_ENABLED | off | Minimum creator pilot in phase 2e; owner-authorized activation after section 13 gates |
| DINE_IN_ENABLED | off | Pickup only at launch |
| CHECKOUT_MODE | hosted | Embedded is a later phase |
| PAYMENT_METHODS | cards and wallets | Only methods that complete at once |
| MAX_UNITS_PER_PHONE | 4 | Per run. A run may set 1, 2, 3 or 4 |
| HOLD_MINUTES | 5 |  |
| COUNT_CONFIRM_MINUTES | 15 | From close of claims to final count |
| OFFLINE_ENTRY_HOURS | 24 | Time to enter offline pickups |
| HELLODROP_COMMISSION_PCT | 15 | Applied to eligible sales |
| PROCESSING_PAID_BY | hellodrop | Out of commission |
| CREATOR_FEE_NEW_CENTS | 150 | Pilot rate; eligible new customer, payable on use |
| CREATOR_FEE_RETURNING_CENTS | 75 | Pilot rate; eligible fresh referral of a returning customer, payable on use |
| CREATOR_FEE_SOURCE | commission |  |
| CREATOR_PAYS_RETURNING | on | Fresh qualifying referral only; report separately |
| ATTRIBUTION_HOURS | 24 | Most recent qualifying creator click; ends on first accepted paid purchase |
| CREATORS_PER_10_UNITS | 1 | Minimum 1 per drop |
| TRUSTED_TIER_ENABLED | off | Every video approved by hand |
| PASS_TRANSFER_ENABLED | off |  |
| MAX_RESTAURANTS_PER_AREA | 7 |  |
| MAX_DROPS_PER_RESTAURANT | 2 |  |
| ONE_RESTAURANT_PER_CUISINE | on | Until filter mode is released |
| FILTER_MODE_RELEASED | off |  |
| MAX_MARKETING_TEXTS_PER_WEEK | 3 |  |
| QUIET_HOURS | 9 PM to 9 AM local |  |
| FEEDBACK_DELAY_MINUTES | 120 |  |
| SETTLEMENT_DELAY_DAYS | 2 | After the use window ends |
| PRICE_JUMP_CONFIRM_PCT | 20 |  |
| CLAIMS_PAUSED | off | Emergency stop, section 13 |

Build order. Each slice is separately reviewed and ships incrementally with feature flags off until its gate. Foundation F1b/F2 precedes database-backed Studio and commerce; creator attribution is designed into P2a holds, not bolted on later.

| Phase | Delivers | Sections |
|---|---|---|
| 1 | Drop experience: video, swipe, food menu, two-drop switch, details, permanent links | 3, 4, 5, 12 |
| 2 | Commerce: holds including attribution fields, hosted checkout, pass, redemption, reconciliation, settlement | 6, 7, 10, 12, 13 |
| 2e | Launch-critical creators: approved onboarding, tagging, links, video review, attribution, basic reporting and manual payouts | 9, 10, 11 |
| 3 | DropList: verified consent, restaurant follows, notifications, feedback | 8 |
| 4 | Advanced creator directory/analytics, sell-out sharing cards, automated creator workflows | 9, 11 |
| Later | Section 15 | 15 |

What customers can see in each phase. No control is ever shown that does nothing.

| Control | Shown when | Otherwise |
|---|---|---|
| "Claim for ${price}" | LIVE_PAYMENTS is on, or owner_only for an allow-listed tester | The button place shows "Back soon", not tappable |
| "Remind me", "Tell me next time" | DROPLIST_ENABLED is on | The button place shows the status as plain text ("Opens Fri 10 AM", "Sold out"), not tappable |
| DropList box at checkout, heart on the face and in details, signup in the about sheet, empty-feed signup | DROPLIST_ENABLED is on | Hidden |
| My passes, "Text us" | LIVE_PAYMENTS is not off | Hidden |
| "Shared by", creator routes, the creator link in the about sheet | CREATOR_PROGRAM_ENABLED is on | Hidden. Creator routes redirect to the plain link and start no credit |

S-4. Phase 1 alone is not announced to the public. Public launch needs phase 2 and minimum creator phase 2e (the creator program must be separately accepted and enabled), and every gate in section 13. DropList and automated creator payouts may follow, with honest disabled states. The staging pilot can exercise real test checkout and simulated pass delivery; production SMS, verified sign-in, real payments, publishing and payouts retain their existing gates.

S-5. Messages that depend on a later phase are not sent: no feedback, reminder or marketing text goes out while its feature is off.

Live payments are not enabled until every launch gate in section 13 is met.

## 2. Product rules that never change

P-1. The customer pays the drop price and nothing else. No service fee, tip screen, membership or upsell.

P-2. One Drop, one product, one link. No cart, search box, map, public ratings or separate directory. Only the restaurant comparison sheet for the selected dish offers sorting (D-49).

P-3. Scarcity is real. Counts, timers and "sold out" always reflect paid sales.

P-4. HelloDrop approves every restaurant, every run and every video.

P-5. Position in the feed is set by rule and cannot be bought.

P-6. DropList is free and optional, and marketing texts need verified consent.

P-7. Copy never promises something that is not built.

P-8. A customer is never left charged without a pass or a refund.

P-9. When a restaurant fails an order, the customer is refunded first and the cause is looked into afterwards.

P-10. Keep the December 16 mobile design in section 5. Preserve its layout, photography, thumbnails, type, spacing, controls and visual hierarchy. Adding swipe access to View details needs no extra button, label or tutorial.

## 3. Links and routing

Every route renders the same feed. The route decides which restaurants are in it, which drop is first and whose video plays. Creator credit is held in the attribution record (section 10), never in the address.

| Id | Route | Feed | First drop | Starts creator credit |
|---|---|---|---|---|
| L-1 | / | Area from L-8 | By order rule | No |
| L-2 | /{area} | That area | By order rule | No |
| L-3 | /{area}/{restaurant}/{drop} | That area | That drop | No |
| L-4 | /@{handle}/{drop} | The drop's area | That drop, creator's video | Yes |
| L-5 | /@{handle} | The creator's tagged drops | By order rule | Yes |
| L-6 | /{area}/creators | Advanced phase 4 directory; unavailable until accepted | n/a | No |
| L-7 | /creator | Creator dashboard | n/a | n/a |

### Approved homepage strategy · #425

**Release and sequence.** Build this as one PR after Studio “Set up a Drop”. Until the first real Drop and production checkout are both ready, www serves the holding page. Sample Drops, restaurants and footage must never appear on www.

**Customer entry.** The homepage is the swipeable feed. Each area has a shareable address, such as /prosper or /frisco. An explicit area or Drop wins over a saved preference. A Drop link, including a creator’s Drop link, opens that exact Drop. Restaurant and Drop pages stay at that restaurant location, with a link back to its city. Keep existing creator-program and attribution rules.

**Area choice.** With no explicit destination, use the last area on this device. Otherwise open the only live area automatically, or, when several are live, the area containing the live Drop whose claims close soonest. Tapping the area name opens “Where do you want to pick up?” Read device location only after “Use my location” is tapped. Offer “All areas” only while at least three areas have live Drops. In an empty selected area show “No Drops near {area} right now” and one link to the nearest area with a live Drop, measured from the selected area. If none is live, omit the link. Keep the phone field off until texting is approved.

**Customer screen.** On the first visit only, show “Limited local food. Prepay, then pick up.” under the logo. Hide food-type tabs when there is only one type. Keep the approved logo free of a white box. The customer menu has one small Partners link. Studio and staff routes are never linked from the customer site.

**Partner screen.** /partners serves restaurants first and creators second. Redirect /for-restaurants there. In order, show “Prepaid orders for your best dish”, three steps, “Plan a Drop with us”, “See what customers see”, then “Make food videos?” and “Join as a creator”. The last CTA must be fully visible and tappable after scrolling, including on short phones with a bottom safe area.

**Acceptance and v9 changes.** Exercise explicit links against a conflicting saved area, remembered empty areas, first visits with one and several live areas, the two-to-three-live-area threshold, single food type, and zero live areas. Check first-visit copy on a return visit, location permission only after a tap, and the entire partner page at phone size. L-8 and RT-8 change first-visit routing; D-4/D-6 and MN-8 change header and tab visibility; D-40 consolidates the partner links; D-41 changes picker wording and combined-area visibility; D-42 gates the phone field and selects the nearest live alternative. Update T-10 and T-101 accordingly. The area and exact-Drop routes in L-1–L-4 and the first-Drop rule in SW-9 already support this design.

L-8. With no area in the address, apply the approved homepage area choice above. If the remembered selection is All areas and at least three areas have live Drops, use / for the initial combined feed; /{area} remains a single area on direct entry, and addresses for selected Drops follow L-11. Preserve the locally selected All areas context across in-feed navigation only; a fresh direct link uses its linked area. Never prompt for location on first load. The pickup area button and Change area in About open the same picker (D-41).

L-9. Slugs are lowercase letters, digits and hyphens. A drop slug is unique across all of HelloDrop. A handle is unique, 3 to 24 letters, digits or underscores, fixed once approved and never reused.

L-10. A drop link has no date or run id and always shows the drop's current run (section 12).

L-11. Selecting a Drop by any path updates the address without adding history. After arriving on a creator link, a drop that creator tagged shows /@{handle}/{drop} and any other drop shows its plain address. Credit continues either way.

L-12. L-4 for a drop the creator has not tagged, or for a creator who is not active, redirects to L-3 and starts no credit.

For L-11, continuing credit means only the existing eligible referral under section 10: navigation, filter, cuisine or city changes do not start or refresh it. Credit is limited to approved metro scope.

L-13. A retired drop redirects to the restaurant's current drop, else to the area. An unknown handle redirects to /. No old link ever shows an error.

L-14. A valid drop link always opens its drop, even when the restaurant is outside the feed limit. It is added as an extra first slide for that visit and replaces nothing.

L-15. Each drop link returns preview data in the first server response, without script: the poster image at 1200 by 630, the title "{Drop name} at {Restaurant}" and the description "${price}. Limited batch." Creator links add "HelloDrop partner". A creator page previews with the avatar and "Drops picked by @{handle}". Preview images are regenerated when a run's poster or price changes.

L-16. A sold-out, closed or cancelled drop keeps a working page and preview.

## 4. Data model

Names are logical. Map them to existing tables first (S-1). Every table has id, created_at, updated_at. Times are UTC, shown in the area's time zone. Money is integer cents.

| Table | Fields | Rules |
|---|---|---|
| areas | slug, name, time_zone, is_default, metro_id | Cities/subareas belong to a stable metro; city selection is not an attribution boundary |
| cuisines | slug, label (12 characters at most) | Fixed list managed by admin. No free text |
| restaurants | area_id, cuisine_id, slug, name, address, lat, lng, status (draft, active, paused), contact_phone, payout_account_ref, terms_accepted_at | Slug unique in area |
| dish_display | dish_key, display_group, variant_label | Admin-maintained. One row per dish_key, nonblank group and short label (at most 12 characters); approved mapping copied into each run |
| drops | restaurant_id, slug, dish_key, status (draft, active, retired), redirect_drop_id | Permanent. Slug unique everywhere; dish_key references dish_display |
| drop_runs | drop_id, run_number, name, short_name, description, includes (list), allergens (list), display_group, variant_label, serving_count, price_cents, quantity, paid_units, held_units, max_units_per_phone, format, opens_at, closes_at, use_starts_at, use_ends_at, use_window_text, prep_lead_minutes, video_url, poster_url, cancelled_at, first_sold_out_at, final_count_sent_at | One dated batch. paid_units + held_units <= quantity, enforced by the database. Nonblank display_group and variant_label copied from the managed mapping; serving_count is a positive whole number confirmed by the restaurant; all three are frozen approval content (R-20) |
| customers | phone (E.164, unique), phone_verified_at, marketing_consent_at, marketing_confirmed_at, stopped_at, email |  |
| claims | run_id, customer_id, units, amount_cents, status, hold_expires_at, session_ref, payment_ref, paid_at, pass_token, pass_code, used_at, attributed_creator_id, visit_id, attribution_source | Pass token and code unique. Attribution fields written once |
| refunds | claim_id, amount_cents, reason, status (pending, completed, failed), provider_ref |  |
| droplist | customer_id, scope (run, restaurant, area), run_id, restaurant_id, area_id, source, confirmed_at | Unique per customer and scope target |
| messages | customer_id, kind (order, reminder, marketing, confirm, feedback), run_id, status, sent_at | One marketing message per customer per run |
| feedback | claim_id (unique), score (1, 2, 3), note |  |
| incidents | claim_id, restaurant_id, kind, owner, status (open, resolved), resolution |  |
| creators | handle, display_name, phone, area_id, social handles, avatar_url, status (pending, active, suspended), tier, payout_account_ref |  |
| creator_metros | creator_id, metro_id, approved_by, approved_at, status | Unique creator/metro; founder-approved eligibility; no automatic cross-market permission |
| creator_drops | creator_id, drop_id, video_url, poster_url, video_status (none, pending, approved, rejected), confirm_needed, status (active, removed) | Unique pair. This is the tag |
| visits | visitor_id, creator_id, landed_drop_id, customer_id, browser_type, qualified_at, expires_at, source, qualification_id, approved_metro_scope_snapshot | Written by the server only; raw opens distinguishable from qualified referrals; no duplicate qualification on refresh |
| referral_reservations | visit_id, claim_id, state (reserved, consumed, released), consumed_at | One live reservation/consumption per qualified visit; transactionally serialized with the relevant visitor or verified customer and claim |
| creator_earnings | claim_id (unique), creator_id, restaurant_id, customer_id, run_id, amount_cents, is_new_customer, status, payout_id, void_reason, rate_policy_id | One potentially payable earning per customer/run across creators; duplicate attempts are audited, not a second payable earning |
| earning_adjustments | creator_id, amount_cents, note, payout_id | Corrections and clawbacks |
| creator_payouts | creator_id, period, amount_cents, status (created, sending, sent, failed), transfer_ref | Unique per creator and period |
| settlements | run_id (unique), gross, refunds, chargebacks, commission, processing, creator_fees, net, status (pending, sending, completed, failed), transfer_ref |  |
| events | name, visitor_id, drop_id, run_id, creator_id, time | Totals only. Kept 90 days |
| audit | actor, action, target, before, after | Every admin action and every status change |

Run state is derived, not stored. It is worked out from the clock and the counters on every request, so no scheduled job can leave it wrong.

| State | Condition |
|---|---|
| cancelled | cancelled_at is set |
| scheduled | now is before opens_at |
| live | between opens_at and closes_at, and paid_units < quantity |
| sold_out | paid_units = quantity |
| closed | after closes_at, and paid_units < quantity |

Claim states

| State | Meaning |
|---|---|
| held | Units reserved, payment not confirmed |
| paid | Payment confirmed, pass valid |
| used | Pass redeemed |
| expired | Hold ended and the session is confirmed dead, or pass unused after the use window |
| refund_pending | Refund requested from the provider. Pass invalid |
| refunded | Provider confirmed the refund |

Fields added for safety

drop_runs also has approved_at and approved_by. A run without approved_at is a draft: it is never shown and never opens, whatever the clock says (R-20).

claims also has browser_id, the browser that took the hold, provider_completed_at, and immutable creator rate-policy snapshot (both fee rates and approved metro) when applicable. Database uniqueness/locking must prevent duplicate payable earnings per customer/run and duplicate new-customer premium across runs. A normalized but unverified number may be used for deduplication/review, never to grant identity, merge browsing histories or reveal purchases.

browser_sessions: browser_id, customer_id, signed_in_at, expires_at. A row exists only after a text code was entered in that browser (X-25).

settlement_adjustments: restaurant_id, claim_id, amount_cents, reason, applied_to_settlement_id.

offline_redemptions: claim_id, entered_by, picked_up_at, entered_at.

Creator earning states: pending, payable, held (manual review), in_payout, paid, void.

Access. A creator reads only their own tags, visits, earnings and payouts, as counts and sums. No creator or restaurant ever sees a customer's phone number. These rules are enforced in the database layer.

## 5. Drop screen

The approved visual reference is HelloDrop · Mobile concepts, Dishes preview v5, December 16, 2026. Keep the same screen for every Drop. The preview uses sample offers and simulated videos. Use approved assets, real run data and the feature gates in sections 1 and 5 in the product.

Layout

D-1. Fill one phone viewport, respecting safe areas. Keep the feed fixed while sheets scroll. On wide screens centre a phone-width frame against a dark, blurred backdrop from the selected poster.

D-2. Show one full-height Drop. Moving sideways changes restaurants within the selected dish and pickup area, one at a time.

D-3. The video fills the slide. A dark fade covers the lower 60% and a lighter one the top, so white text reads on any video.

Header and pickup area

D-4. The top row holds the small red HelloDrop mark with its white drop, dish tabs and the restaurant DropList heart when enabled. Keep the heart in sync with details and require the consent in section 8. Follow M-7 to M-10, M-12 and M-18. A signed-in browser can join or leave the restaurant follow by one tap using its confirmed number; show the consent meaning on the heart control. Otherwise open the join sheet with the M-12 wording above the number submission, send the M-9 confirmation and leave the follow pending until YES. Removal on an unsigned browser offers sign-in, or STOP. A tap without confirmed consent never authorizes marketing texts.

D-5. Tapping the mark opens the about sheet (D-40). There is no "?" button, wordmark or progress line.

Dish tabs and restaurant choices

D-6. Hide the tabs for a single food type. Otherwise show one tab per available dish group in the selected area, such as Biryani, Pulav, Tacos and Thali. Group by a maintained mapping from dish_key to a display group and short variant label. Never derive it from restaurant cuisine or the first word of a title.

D-7. Mark the current dish with bold white text and a short white underline. Keep the remaining words readable and allow horizontal scrolling when necessary. Keep the selected tab visible.

D-8. A tab opens the last valid choice for that area and dish this visit, else the highest-ranked eligible Drop. A direct link takes priority. Tapping the active tab opens comparison when there are alternatives. Switching restaurants keeps the dish selected.

D-9. Below the tabs put the restaurant count with a list icon on the left and the pickup area with a pin on the right. Count distinct eligible restaurants for this dish and selected area, or across the eligible per-area feeds for All areas. Hide the count for one restaurant. Keep the area picker available.

Face of a drop, bottom of the slide, in order

D-10. Above the offer, show the selectable video thumbnails (D-48). Under them show the pickup pin, restaurant name and city.

D-11. For two Drops at one restaurant use D-22 to D-25. Never show two selectors for the same choices.

D-12. Show the Drop name in large, extra-bold white type on at most two lines. Below it, give the short contents and the verified serving count, for example “Family tray + raita · Serves 4”. Never infer portions from price.

D-13. Below a fine divider, place the pickup day and time on the left and the current status on the right. When the primary action omits price, show the same whole-dollar price in this offer-facts row, separate from the status. Pickup and dine-in windows show the weekday, month, day, time range and CT, including nearby dates. Show the countdown per D-45, allowing wrapping without overlap.

D-54. When an approved Drop has an occasion, show it directly above the dish name as plain bold gold text (#FFDA75, about 16px). The dish remains the headline. On the white Details sheet, use darker gold (#815500) for readable contrast. Show the same words with the dish in Details, the shared-link preview and the new-Drop text. An omitted or blank occasion adds no line, space or separator. The pickup timer and Claim stay in place. Staging previews the new-Drop text only. The local test outbox derives it from the current version after both approvals. No text is sent.

D-14. Keep one wide, rounded primary action. The live action reads “Claim for ${price}” in white 21px/800 text on brand red (#E50914), 60px high on the shared market face, in whole dollars without a crossed-out or per-person price. Follow the state table for other actions. When the action omits price, show it in the offer facts.

**More info exception to D-14 (#571).** Only the shared More info screen may show an approximate per-person price for packs feeding at least two people. Divide the one-pack price by Feeds and round up to whole dollars. Label added tax “before tax”. Quantity never changes this estimate. The first screen and Claim retain the pack price alone.

D-15. On the shared Studio preview and customer homepage, More info is centered below Claim with a 44px tap target. Swiping up scrolls without opening it. Only in the legacy test harness, centre the persistent “View details” control with its upward chevron below the main action. The whole row responds to a tap, click or upward swipe. Keep it available when claiming is disabled.

D-16. Keep the video visible around these controls. No additional navigation, promotional badges or automatic switching. LIVE is an availability status, shown only for an open, claimable Drop with free stock. Use a solid brand-red badge with 6px corners, heavy white LIVE text at 13px and a 7px white dot. Only the dot pulses (1.4 seconds), and it stays still under Reduce Motion. [#579 RD-01] [#579 RD-02] [#579 RD-03] [#579 RD-04] D-16 D-45 T-5.

D-48. Each thumbnail uses the corresponding video’s poster with a short label underneath, for example Chicken, Goat, Paneer or Egg. Use the restaurant name to distinguish duplicate variants. Give the active image a white outline and announce the selected state, full dish, restaurant, city and price. Keep tap areas at least 44 × 44 px. On very short screens retain labelled choices if images cannot fit.

D-49. Tap the count to compare restaurants in a bottom sheet. Show the current selection, photo, restaurant, dish, servings, city, pickup window and price. Allow sorting by lowest price, earliest pickup or most servings. The entire row is tappable. One tap closes comparison and selects the Drop without a confirmation step. Closing without a selection keeps the current Drop.

D-50. Select by tab, thumbnail, restaurant row, area change, swipe or link. Use one selected Drop and run for the highlight, poster, video, restaurant, city, title, contents, servings, pickup, availability, price, primary action, heart, details, address and sharing. Update them together and reset quantity on a different Drop. Preserve creator attribution under L-11. Browsing never starts a hold.

D-51. One choice opens directly with no strip. Show two to four choices together. For five to ten, allow horizontal scrolling and full comparison. Above ten, group by variety before comparing restaurants. Keep a selected choice in view. These are display rules for eligible inventory. They do not relax R-5, increase the pilot cap or turn on section 15 features.

Status fact and button by state

Take the first row that matches, from the top. A customer who can still buy always sees the claim button.

| Order | Situation | Status fact | Button |
|---|---|---|---|
| 1 | Claims paused, or live payments off | as for the run's state | Back soon (not tappable) |
| 2 | Live, units free, and this customer can still buy at least 1 | {n} left, with LIVE and the D-45 claim deadline | Claim for ${price} |
| 3 | Live, and this customer is at the run's limit | {n} left | Show my pass |
| 4 | Live, every remaining unit held, customer has a pass | All being claimed | Show my pass |
| 5 | Live, every remaining unit held, customer has no pass | All being claimed | Check again |
| 6 | Scheduled, reminder confirmed | Opens {day} {time} | You're on the list |
| 7 | Scheduled, reminder awaiting YES | Opens {day} {time} | Check your texts to confirm |
| 8 | Scheduled | Opens {day} {time} | Remind me |
| 9 | Sold out or closed, customer has a pass that is not yet used | Sold out in {duration}, or Closed | Show my pass |
| 10 | Sold out or closed, follow confirmed | Sold out in {duration}, or Closed | You're on the list |
| 11 | Sold out or closed, follow awaiting YES | Sold out in {duration}, or Closed | Check your texts to confirm |
| 12 | Sold out or closed | Sold out in {duration}, or Closed | Tell me next time |

D-17. {n} is quantity - paid_units - held_units, counted in units. Wording stays calm: no "only", no "hurry", no colour change.

D-18. "Sold out in {duration}" runs from opens_at to first_sold_out_at.

D-19. Counts refresh every 30 seconds for the slide in view, every 10 seconds while "All being claimed" shows, and at once on return to the tab. A change ticks in about 150 ms.

D-20. Facts and button update live in place. If the last unit sells while the customer watches, the slide becomes sold out without a reload.

D-21. A cancelled run is never shown. The drop falls back to its previous run's state, or leaves the feed if it has none.

D-43. Being on the DropList, or following the restaurant, never replaces the claim button on a live drop. Rows 6, 7, 10 and 11 apply only when nothing can be bought.

D-44. A customer who owns a pass and can still buy sees the claim button. Their pass is one tap away: a "Your pass" row at the top of the details sheet, and My passes in the about sheet.

D-45. Show LIVE beside pickup while claims are available. At 48 hours or more show the closing weekday and local time without ticking. Below 48 hours show CLOSES IN and total HR : MIN : SEC, omitting empty leading units. Stop at the exact cutoff. Keep digits white and price gold. The restaurant sets the per-run cutoff before pickup in Studio; default four hours before pickup. The card and new claims use the same deadline.

D-46. The face never shows the batch size, a percentage or a progress bar. The details sheet may show "Batch of {quantity}".

Two-drop switch

D-22. For two Drops in the same dish group from one restaurant, show each as a distinct, labelled thumbnail in D-48. If the two belong to different groups, use their respective tabs. Do not add a second row of pills.

D-23. Selecting another Drop at the same restaurant updates the entire offer per D-50. Keep the restaurant selected, with no sideways slide.

D-24. First shown: the drop named in the link, else the better-ranked. The choice is kept for the visit.

D-25. Live and scheduled Drops rank above sold-out ones. A restaurant has at most two live or scheduled Drops. Count it once per applicable dish group, regardless of how many choices it offers there.

D-47. A tap selects a thumbnail. When the strip overflows, horizontal dragging scrolls the strip without selecting or changing the feed. A sideways swipe on the video navigates restaurants. Playback is always muted on this face, including initial and switched videos (D-34); no sound control.

Order and stability

D-26. Rank restaurants by their best drop: live by closes_at ascending, then scheduled by opens_at ascending, then sold out or closed by most recent. Ties use a daily rotating seed.

D-27. A restaurant is in the feed only if a run was live, scheduled, sold out or closed within the last 14 days.

D-28. At most MAX_RESTAURANTS_PER_AREA restaurants, plus any extra slide from L-14.

D-29. Keep the ranked order stable during a visit. Recalculate on a new visit or area change. An explicit sort in comparison applies only to that comparison and its thumbnail order. Never change the selected Drop just because its position changed.

Gestures and video

**Dec 31 shared More info (#517 RD-A, RD-B; D-14 D-15 D-38 D-45 T-104).** Use a photo, white live clock pill only for the live state, centered occasion and dish, complete contents and allergen cards, fulfillment time and linked address. The lower Claim stays fixed with tax total and phone limit. Check distance is a voluntary tap; calculate straight-line distance locally, retain only the approximate distance in memory, never transmit or store visitor coordinates and keep the address usable after denial. No cancellation advertising until Stripe refunds are proven.

**Dec 30 artwork update (#523).** D-1, D-7, S-3, X-8, T-5, T-33, T-73, T-104. [The founder's brand guide](HelloDrop_Brand_Guide.md) supersedes earlier artwork instructions. Use the original full SVG for identification and the bubble SVG for compact marks. Keep the full PNG for social cards and the supplied white square for phone icons. Keep text messages plain and render marks separately in previews. Preserve #517's bubble-free Details wordmark when that design is built. #521's colors and typography remain in force.

**Brand and Studio update, Dec 29. Red and Claim text changed Dec 30 (#520).** D-1, D-7, R-1, T-5, T-73. The brand red is #E50914 (it was #E10600) with pure white #FFFFFF text. The Claim and Pay buttons use 21px extra bold text. The red comes from lib/brand.json across the supplied artwork, app icons, actions, line under the selected tab, guide icons, passes, Studio, generated share cards and future emails. Tint small red text on black for legibility. Keep the white hello and red DROP footer. Errors use a warning symbol and words. Run the source, build and pixel checks on every build. Default only new staging drafts to Indian. Never reclassify an existing offer.

D-30. Follow the finger horizontally and settle or return in 200 ms with no bounce. Disable motion for reduced motion. Show the full portrait frame on the Drop page. On the Studio homepage, swipe sideways between Drops and scroll vertically to the guide. View details opens the exact Drop page. Back restores the same Drop and filter. Claim from either surface. Keep the former swipe-up details sheet only in the legacy test harness.

[#491 RD-01] [#491 RD-02] D-1, D-7. On staging use dots without a preview of the next image for multiple Drops without a swipe hint. Show My passes only for this device’s current or past passes. Keep cancellation copy off. No auto advance. Desktop has a centered phone-width column and previous/next controls. Play only the visible video. Keep restaurant and city, occasion and dish. Show the price on Claim or beside the name when unavailable. Keep real stock bold gold above View details with a 44px target, and the smaller live clock on the right. Without live Drops show the current www introduction. Reuse the guide through the footer at 92822cae, changing only How Drops work and the third step to Pick up or dine in on staging. Keep www unchanged pending dine-in.

D-31. Tab reaches each control. Enter or Space activates View details. Up opens details from the feed, Left and Right change restaurants and Escape closes a sheet. While a sheet is open keep focus, scrolling and gestures inside it.

D-32. The feed never advances by itself.

D-33. Keep the labelled thumbnails visible as the browsing cue. The feed stays still on entry.

D-34. Only the current video plays, always muted, inline and looping. Tapping the video pauses or resumes it. A swipe must never also toggle playback.

D-35. On selection stop the old clip immediately and cover it with the selected poster. Reveal the new clip only once it has a playable frame. Ignore late frames, errors and callbacks from older selections. If playback fails, retain the correct poster and offer a play or retry action. Load at most the current and next video. Thumbnails use stills.

D-36. Video shown: the crediting creator's approved video for that drop when there is one, else the run's own.

D-37. A sold-out, closed or paused drop shows its video grey, dimmed and still.

Details sheet

D-38. Legacy test sheet only. Open one scrollable sheet over the paused feed. In order, show drop name; description and servings; "What you get" (the run's includes list); "Contains" (the run's allergens list) with the line "Ask the restaurant about other allergies"; rows for Where, How, When and Price ("$32 total. No fees."); "Shared by" with up to 5 creators who have an approved video on this drop; a DropList heart for the restaurant; a share icon; the same button as the face. A "Your pass" row sits above the drop name when this customer holds a pass for this run.

D-52. Legacy test sheet only. Present the complete offer on first open with no second expansion. Keep the sheet scrollable to its last action. Omit gated controls under section 1. Opening details records one details_opened event and never initiates a claim.

D-53. Legacy test sheet only. Close with the close button, handle, backdrop, Escape or a downward swipe at the top of the sheet. Return focus to the opener and keep the area, dish, restaurant, selected thumbnail and video position. Resume only if previously playing and still permitted. Respect reduced motion.

D-39. Share opens the device share sheet with the address currently shown in the address bar (L-11). No raw link is shown anywhere.

About sheet

D-40. Holds: the full "hello DROP" logo, how drops work in three lines, My passes, the current area with "Change", the area DropList signup, one small Partners link to /partners, "Text us" support, terms and privacy.

D-41. Title the picker “Where do you want to pick up?” List All areas only with three or more live areas. List active pickup areas, nearest first if location is shared. All areas combines each eligible area feed after applying D-27 and D-28 separately to that area, never bypassing R-5; rank the union by D-26 using UTC instants, stable within the visit per D-29. Each selected Drop retains its own area address (L-11) and uses that area’s local pickup time and city. The combined selector is not a new geographic area or subscription target. Show the number of restaurants for the current dish in each area, or “Other dishes” if only other groups match. Remember the selection and refresh every tab, count and thumbnail. Preserve the current Drop if eligible, else keep the dish where possible, else show the first available dish and explain the change. Use D-42 if empty. Leave subscriptions untouched. When DropList is enabled, offer the optional “Also get texts for {new area}” for an individual area only.

Empty feed

D-42. When an area has nothing for D-27: the mark, "No Drops near {area} right now", one mobile number field and "Tell me when one opens" only after texting is approved. No menu or placeholder. If another area has a live Drop, one line links to the nearest such area.

## 6. Checkout, holds and payments

The guiding rule: the payment provider is the authority on whether money moved, and HelloDrop's database is the authority on inventory. Units are never released while a payment for them might still succeed.

Checkout sheet

C-1. Tapping "Claim for ${price}" opens a full-height sheet over the drop. The feed behind is locked and the video paused. Closing returns to the same drop.

C-2. Contents in order: drop name; restaurant; "{when} · Restaurant pickup"; quantity; total as "$25.00"; "No HelloDrop service fees."; mobile number field; the DropList box; the rule line "Pay now. Pick up at the restaurant. No refunds for no-shows."; the button "Pay $25.00".

C-3. Quantity is a stepper from 1 to the smallest of: the run's max_units_per_phone, the units this phone can still buy, and the units free. When that number is 1 it shows "Quantity: 1" with no stepper.

C-4. The mobile number is required before payment, validated as a US mobile, and remembered on the browser so it is typed once. It identifies the buyer for limits and receives the pass. Typing a number proves nothing about who owns it (C-26).

C-5. The DropList box reads "Join DropList. Hear about future Drops. Always free." It is optional and unticked by default (section 8).

C-6. "Pay" takes the hold (C-8), creates one hosted checkout session for that claim and sends the customer to the provider's page. The session is created with the claim id as the provider's idempotency key and in its metadata, and its reference is stored on the claim. Only payment methods that complete at once are offered: cards and wallets.

Limits

C-7. A phone number may hold or own at most the run's max_units_per_phone units in that run, counting paid claims and active holds on every device. This is checked in the same transaction that takes the hold, with the run row locked.

C-8. Taking a hold is one transaction: lock the run, check it is live and not paused, check C-7, check units are free, add to held_units, create the claim as held with hold_expires_at and its attribution (section 10). Atomically reserve an eligible referral and snapshot applicable fee policy only once; a competing checkout cannot reserve the same referral. This must not block a legitimate unattributed checkout.

C-9. A phone number with an active hold on a run cannot start a second one. A second tap in the same browser resumes that browser's own session. A different browser is never shown or given that session. It sees "A checkout is already open for this number. Finish it there, or try again in {m} minutes."

C-10. Holds are rate limited: 3 per browser and 3 per phone per 10 minutes.

The state machine. This table is the only authority on payment and inventory.

| From | Event | To | Counters | Effects |
|---|---|---|---|---|
| (none) | Hold taken (C-8) | held | held + units | Session created (C-27) |
| held | Provider confirms payment, completed before the pickup window ends | paid | held - units, paid + units | Pass issued, texts sent, earning created |
| held | Provider confirms payment, discovered after the pickup window ended | refund_pending | held - units | Full refund, apology text, no pass |
| held | Hold time ends | held | none | Ask the provider to expire the session (C-11) |
| held | Provider confirms the session is expired or failed | expired | held - units | Units free again |
| held | Run cancelled | held | none | Ask the provider to expire the session (C-16) |
| paid | Pass scanned | used | none | Earning payable, feedback scheduled |
| paid | Refund started (cancellation, restaurant failure, admin) | refund_pending | paid - units if before closes_at | Pass invalid at once, earning void |
| paid | Pickup window ends unused (no-show) | expired | none | No refund. Earning void. Restaurant still paid |
| used | Refund started by an admin from an incident | refund_pending | none | Earning void or clawed back, restaurant adjustment (R-21) |
| expired (no-show) | Refund started by an admin as goodwill | refund_pending | none | HelloDrop bears it. No restaurant adjustment |
| refund_pending | Provider confirms refund | refunded | none | Customer told |
| refund_pending | Provider reports failure | refund_pending | none | Retried hourly, admin alerted |

No other transition exists. refunded and an expired hold are final. Except for the private simulated customer-cancellation amendment below, a customer cannot start a refund; only a cashier ("Can't fulfil"), a cancellation or an admin can.

C-11. When a hold's time ends, HelloDrop does not release the units. It asks the provider to expire the session and then reads the session's status. Only a confirmed expired or failed session releases units. A session reported as paid follows the paid row. A session still processing, or a provider that cannot be reached, leaves the claim held and is retried every minute.

C-12. Because of C-11, two customers can never both be sold the last unit. A customer whose payment completed is always honoured, and the next customer sees "All being claimed" until the first one is resolved.

C-13. Fulfilment never depends on the customer's browser. The pass, the texts, the counters and the earning are all produced from the provider's payment notice, and from a direct status check every minute for any held claim older than 2 minutes. The first accepted paid transition consumes the claim's reserved referral and commits the earning decision atomically and idempotently under sections 10–11. The return page only displays what the server already knows.

C-14. Payment notices are verified by signature and handled idempotently by session id. Whether a payment was in time is judged by the provider's completion time, never by arrival time.

C-15. If the pass text cannot be delivered, retry 3 times over 10 minutes, then email the pass link to the address the provider collected, and alert an admin if that fails too.

C-26. A typed number is used for three things only: counting units toward the run's limit, sending that purchase's pass, and showing the wait message in C-9. It never resumes another browser's checkout, never shows another purchase, never changes DropList entries and never links creator credit. Those need a signed-in browser (X-25).

C-27. Session creation is recoverable. If the server stops after the provider created the session but before the reference was stored, a job finds held claims with no session reference after 1 minute and repeats the request with the same idempotency key, which returns the same session. A payment notice is matched by the claim id in the session's metadata, so a paid session is honoured even if its reference was never stored.

C-28. Payment deadlines. A session can be paid only until its hold ends, when HelloDrop expires it. A payment that completed before that is honoured whenever it is discovered, as long as the pickup window has not ended, under C-19 once the final count has gone out. A payment discovered after the pickup window ended is refunded in full.

C-29. Redemption and refund are decided under one lock on the claim. If a scan and a refund arrive together, the first to take the lock wins and the other is refused with the reason: a scan of a refunded pass shows "Refunded", and a cashier refund of a used pass is refused and sent to an admin.

Cancellation

C-16. Cancelling a run, in one transaction, sets cancelled_at, which blocks new holds at once. Then, for every held claim, the session is expired at the provider (C-11); any that turn out to be paid are refunded immediately. Every paid claim is refunded. No pass for a cancelled run can be redeemed.

Close of claims and the final count

C-17. At closes_at no new hold starts. A hold taken before closes_at may complete until it is resolved.

C-18. The final count is sent to the restaurant when no claim for the run is still held, and no later than COUNT_CONFIRM_MINUTES after closes_at. It is sent by text and shown on the cashier page: "Final count: 15 Biryani Family Trays for Fri 5-8 PM."

C-19. If a claim is still held at that limit, the count is sent with it excluded and an admin is alerted. If it later proves paid in time, the restaurant is told the count rose and an admin confirms by phone. If the restaurant cannot add it, the customer is refunded and told before pickup.

C-20. closes_at is at least the restaurant's preparation time plus COUNT_CONFIRM_MINUTES before use_starts_at.

Refunds

**Private cancellation limit (#525).** C-2 C-21 C-22 C-24 C-29 R-14 X-8 T-27 T-31 T-33 T-74. For the pinned synthetic Studio Drop, allow two distinct completed customer cancellations per normalized test phone and Drop revision. Count orders across browsers, regardless of units. Preserve retries, refunds including tax before cutoff, redeemed passes, and all code reservations. After the second cancellation, disable further customer cancellations and new claims for that number on that Drop. Disclose this before payment. A still-paid pass remains valid. Do not count completed customer refunds against the 200 active orders. Other channels and staff refund rules stay unchanged.

**Private simulated customer cancellation (#518, founder approved Dec 30, 2026).** On a signed-in, owning browser's paid and unredeemed synthetic Studio order, full cancellation is allowed strictly before that exact run's original server-authoritative claims close cutoff. The completed simulated refund retains the original total and tax in integer cents and returns units once. The same request is idempotent; redemption and cancellation compete under one store version/transaction. No new customer refund at or after cutoff, no-show, refund, or redemption. This amendment is not permission for provider, production or real-money customer refunds. Unknown historical prices and non-synthetic orders fail closed. Admin and restaurant failure rules are unchanged. Activation of any hosted migration remains separately gated.

C-21. Refunds are for the full claim only. There are no partial refunds or partial redemptions.

C-22. No-shows are not refunded. Restaurant failures and cancellations always are (section 7).

C-23. A refund before closes_at frees its units and the run can sell them again. "Sold out in" keeps the first sell-out time. No text is sent when units reopen.

C-24. Every 15 minutes a reconciliation job compares the provider's payments and refunds with claims and refunds. Any payment with no pass and no refund is refunded and reported. Any mismatch alerts an admin.

C-25. A chargeback is recorded against the claim and voids or claws back its earning. HelloDrop bears it during the pilot and the restaurant's payout is unchanged, unless an incident shows the restaurant failed that order, in which case R-21 applies.

C-30. Who bears a refund. Restaurant failure or cancellation: the restaurant, through its settlement. Admin goodwill, a HelloDrop error, or a late-discovered payment: HelloDrop. A no-show is not refunded unless an admin chooses goodwill.

C-31. A refund after the run has settled is still paid to the customer at once. Its effect on the restaurant is an adjustment on the next settlement (R-21).

### Private Studio Drop rehearsal (December 28, 2026)

R-1, R-20, T-73. The private single-window pilot accepts 5 to 200 units so even single-unit claims fit within the 200-order ceiling. Larger batches wait for multiple windows. Studio records a check on the complete saved revision using the same validator as the offer reader. An incomplete draft, an unchecked older draft or a changed digest cannot replace the active offer. Re-save older drafts in Studio and obtain both decisions on that exact version.

C-3, X-8, T-33. Read historical receipt details independently of current publishing rules. If the original price or pickup cannot be established, keep the underlying record for operator recovery without substituting the new dish or preventing access to other orders.

R-1, R-20, S-3, T-73. One private staging workspace may rehearse one approved restaurant at a time. The operator checks the exact saved ID, revision, media, terms digest and Central cutoff against both human decisions. A saved draft or test link alone cannot open a sale. Editing terms stops new claims pending both decisions. Existing passes keep their original dish, amount and pickup details. A new restaurant waits for the earlier pickup window and any unresolved provider transactions to finish.

D-1, C-2, C-3, C-8, X-1, X-8, T-5, T-20, T-33. The private customer link identifies the exact revision. Show the approved restaurant, dish, price, tax treatment, available quantity, limit, media and pickup window. Calculate added or included tax once on the order total. Staff check the same order and can hand it over once. Simulated payment remains clearly marked until a separately reviewed Stripe test integration. No production, outbound delivery, public listings or live charges.

### Studio test card rehearsal

C-2, C-3, C-13, C-14, T-5, T-24, T-25. Only a new, explicitly approved card run can use Stripe test checkout. Reuse the approved price and quantity with order-level tax. Show quantity, unit price, subtotal, tax and total before payment and on Stripe’s submit screen. Label included tax and never add it twice. Treat a signed event or authenticated event history as a signal with a session ID and the original provider completion time, even across different API versions. Retrieve the session under the pinned version and verify both order references, session, payment intent, paid status, USD, test mode and the frozen cent total. Only a timely, verified payment can produce a pass. Late or cancelled payments require full refunds. Browser return alone cannot issue a pass.

X-1, X-8, C-16, C-29, C-30, T-27, T-31, T-33. Keep paid receipts, pickup marks and unresolved refunds. Confirm a full test refund against the selected order in private Studio. Block both pickup methods immediately and reconcile with the same provider operation. The rehearsal uses a different order for pickup and refund.

S-3, O-12, T-32, T-73, T-74. The private customer and Studio hosts retain separate signed roles. Both use the same approved revision and test account. Keep messaging, simulation credentials and live mode out of this deployment. Every schema and deployment step needs separate approval. Record hosted evidence independently from injected test responses.

### Private staging catalog
D-1, D-7, R-1, S-3, T-5, T-73, T-74. Hosted staging shows only approved Studio versions. All shows every active offer. Indian shows only those explicitly tagged in Studio. A missing, stale or retired offer cannot substitute a sample. Studio lists real saved drafts only. Historical passes and staff pickup stay available independently of discovery. Sample catalogs, creator links and trial pages are reserved for automated tests.

R-1, S-3, X-8, T-33, T-73, T-74. Archive removes one exact Studio revision from the working list after confirmation. Lock the draft and the associated sale. Reject changes of revision, pending payments, open pickup windows and unresolved refunds, including failed refunds awaiting follow-up. Preserve every version, approval, order, pass and media object. The run retains its original pickup schedule even after a draft edit. A database upgrade cannot archive anything by itself.

## 7. Pass, redemption, My passes and failed orders

Pass

X-1. One claim produces one pass, whatever the quantity. It shows restaurant, drop name, quantity, "Restaurant pickup", the pickup window, a scannable code, the pass code in text, and "Already paid. Show this pass at the counter."

X-2. A pass belongs to its run. It always shows that run's date, price and window, even after the drop has a newer run.

X-3. Buttons: Add to Wallet, Add to Calendar, a share icon for the drop's plain link, and "Problem with this order? Text us", which opens a text to support with the pass code filled in.

X-4. The pass shows the DropList state: a filled red heart and "You're on the DropList" once confirmed, "Reply YES to our text to join" while pending, or an outline heart and "Join DropList" if not joined.

X-5. The pass has its own address with an unguessable token, sent by text. Opening it shows that one pass and nothing else. It verifies nothing and unlocks nothing.

X-6. A pass link may be forwarded, for example to whoever is collecting. The first valid scan wins.

Redemption

X-7. The cashier page needs a restaurant sign-in. A session redeems only its own restaurant's passes, and only inside the run's use window.

X-8. Scan the code or type the pass code. A valid pass becomes used, in full. Any other state is refused with the reason and, if used, the time.

X-9. Wrong pass codes are limited to 5 a minute per session.

X-10. After the final count, the cashier page offers a pickup list of pass codes and quantities to print or save, so pickups can continue if the connection drops. It is used under the offline rules in X-19 to X-22.

X-19. Offline pickup is a fallback, used only when the cashier page cannot be reached. Staff tick each pass code on the printed list as it is collected and note the time.

X-20. When the connection returns, a signed-in cashier enters the ticked codes on an "Enter offline pickups" screen, each with its pickup time. Entries are accepted for OFFLINE_ENTRY_HOURS after the pickup window ends. Each is recorded with who entered it and when.

X-21. An offline entry marks the pass used as of its pickup time, with the same effects as a scan. If that pass was refunded or already used, the entry is not applied and an incident is opened for an admin.

X-22. A pass on the list that was refunded after the list was printed is caught by X-21. For that reason the cashier page shows, whenever it is online, any pass on the current list that is no longer valid.

X-23. Scanning and refunding the same pass at the same moment follows C-29.

X-24. The pass carries the full "hello DROP" logo. The logo with lettering appears only on the pass, in the about sheet and in link previews.

My passes

X-11. In the about sheet. On the browser that bought them, it lists the passes bought in that browser.

X-12. On any other browser it asks for the mobile number and a text code. A phone number alone, or a pass link, never shows the list.

X-13. A signed-in session lasts 30 days and has "Sign out". Upcoming passes are listed first.

Proof of phone ownership

X-25. A browser is signed in when a code texted to the number has been entered in that browser. This is the only proof of ownership HelloDrop accepts for anything beyond a single purchase.

X-26. A signed-in browser is required to: see My passes from another browser's purchases, change or remove DropList entries for a confirmed number without a new confirmation, and have that browser's visits linked to the customer for creator credit.

X-27. Opening a pass link, typing a number, paying with a wallet, or replying YES from the phone does not sign a browser in.

When a restaurant fails an order

| What happened | Customer | Restaurant |
|---|---|---|
| Ran out, wrong item, closed, or refused a valid pass | Full refund at once and an apology text | Incident recorded |

X-14. The cashier page has "Can't fulfil" per pass, with a reason. It starts the refund and texts the customer immediately.

X-15. A customer's text to support opens an incident. An admin can refund from the incident in one action.

X-16. Every incident has a named owner, a status and a recorded resolution, and keeps the customer's number for a reply. During any pickup window the aim is a reply within 15 minutes.

X-17. A restaurant-failure refund is never held for investigation.

X-18. An unexpected closure cancels that restaurant's current runs (C-16). Two incidents in 60 days pause its future runs until an admin reviews.

## 8. DropList and every text message

DropList is HelloDrop's audience. It is called DropList wherever a customer sees it and uses the heart icon.

Three scopes, one rule each

| Customer action | Scope stored | What they get |
|---|---|---|
| Remind me (scheduled run) | That run | One text when that run opens |
| Tell me next time, or the restaurant heart on the face or in details | That restaurant | One text each time that restaurant's run goes live |
| Join DropList at checkout, or the about-sheet signup | Their area, plus that restaurant when joined at checkout | One text per selected new drop in the area |

M-1. The customer sees no preference screen. The scope is stored with each entry.

M-2. A reminder belongs to one run and is not carried to the next run.

M-3. Texts go out when a run goes live, never when it is only scheduled.

M-4. A customer gets at most one marketing or reminder text per run, whatever scopes match. Reopened units after a refund send nothing.

Consent and verification

M-5. A number is verified only when its holder enters a texted code or replies YES to a confirmation text. A number typed into a form or supplied by a payment page is unverified.

M-6. An unverified number may receive only order messages for its own purchase, and one confirmation text.

M-7. Marketing and reminder texts need both consent (the customer ticked, tapped or submitted) and a confirmed number.

M-8. Joining at checkout: the pass text carries one extra line, "Reply YES for DropList texts." The entry is pending until YES. The pass screen shows the pending state (X-4).

M-9. Joining anywhere else: one confirmation text at once, "HelloDrop: reply YES to get texts about Drops. Reply STOP to cancel." The button reads "Check your texts to confirm" until YES arrives.

M-10. On a signed-in browser (X-25), a customer joins or leaves with one tap and no text. On any other browser, a join typed with an already-confirmed number sends one confirmation text and changes nothing until YES.

M-11. An unconfirmed entry is deleted after 7 days. Nothing else is ever sent to it.

M-12. The consent wording sits directly above the button wherever a number is collected, and is stored as editable copy.

Limits

M-13. At most MAX_MARKETING_TEXTS_PER_WEEK marketing texts per customer in any 7 days, across all scopes. When more qualify, send in this order: followed restaurants, restaurants bought from, the rest of the area by rank.

M-14. A reminder the customer asked for, and order messages, do not count toward that limit.

M-15. No marketing or reminder text is sent during QUIET_HOURS. It waits until morning and is dropped if its run has closed.

STOP

M-16. STOP ends all marketing and reminders at once, across every scope. START restores them.

M-17. A carrier may block every text to a number after STOP, including pass texts. For such a customer the pass is shown on the return page, sent by email, and the checkout sheet says "Texts are off for this number. We'll email your pass."

M-18. Removing the heart on the face or in details ends only that restaurant's follow. It needs a signed-in browser. On any other browser the customer is offered sign-in, or can reply STOP.

Order messages (to every buyer, no marketing consent needed)

M-19. Pass text on payment. Refund text on refund. Cancellation text if a run is cancelled. A change text if the restaurant's count issue affects them (C-19).

M-20. Feedback text FEEDBACK_DELAY_MINUTES after a pass is used: "How was your {drop name}? Reply 1 great, 2 okay, 3 not good." One per claim. A reply of 3 gets "Sorry to hear that. What went wrong?" and opens an incident.

M-21. Feedback is never shown publicly. It appears on the admin run page and in the restaurant's approval record.

All texts

M-22. Every text names HelloDrop. Marketing texts carry the drop link and end "Reply STOP to opt out".

M-23. On staging, texts go only to an allow-list of test numbers.

M-24. Wording never promises early access. Sold-out copy reads "Be the first to hear about their next Drop."

## 9. Creators and sharing

The whole creator program sits behind CREATOR_PROGRAM_ENABLED. Its public name is a setting, CREATOR_PROGRAM_NAME. Phase 2e launches with the founder personally onboarding two or three approved local creators. The minimum interface supports verified accounts, eligibility and tagging, share links, content approval, scoped basic counts/earnings, and manual payout reconciliation. The advanced public directory, sell-out cards and automated workflows can follow; no inert controls are shown. Gravity owns creator demand acquisition and content learning; Hunter owns restaurant and dish curation.

Example used in the tests. Three creators, four drops.

| Drop | Tagged creators |
|---|---|
| Taco Family Box | marco, dev |
| Thali for Two | priya |
| Two Pies + Knots | dev |
| Dim Sum Night | priya, marco |

Account

K-1. Sign-up: mobile number verified by text code, handle, display name, a social handle, area, and a declaration that they do not own or work at a HelloDrop restaurant. An admin records approved metro coverage and creator terms before activation; no SMS bypass in production.

K-2. A creator is pending until an admin approves. Pending and suspended creators have no working links and earn nothing. A suspended creator's links redirect to the plain drop link.

Tagging ("Get my link")

K-3. The dashboard lists active drops in the creator's approved metro(s) and shows their published new/returning reward schedule before tagging. "Get my link" creates the tag. No one maps creators to drops by hand. Studio can approve creator access and the invitation/slot policy for a run without forging the creator's referral or tag.

K-4. A drop accepts at most ceil(quantity / 10) * CREATORS_PER_10_UNITS active tags, minimum 1, based on its current or next run. When full: "Full for this run". For small pilot runs, prefer one primary creator; add another within the cap when capacity or observed demand warrants it. Rotate opportunities, provide restaurant-approved tastings and early access, communicate realistic earning potential; no guaranteed sell-out or flat content fees without a separately approved budget.

K-5. Tags carry over to every run. If a smaller batch lowers the cap, existing tags stay and no new ones are taken.

K-6. A creator can remove a tag. The link then redirects to the plain drop link. Recorded earnings stay.

Video

K-7. One website video per tagged drop: vertical, 6 to 10 seconds, 30 MB at most. The server makes a version of about 1 MB and a poster. Separately, Gravity supports a 10 to 20 second vertical social acquisition Reel, adapted to the creator's personality and local audience, with authentic product/portion, location and a clear tracked-link call to action; use the sharing kit and approved media reference, not a new website face layout.

K-8. Guidelines for the website loop: one dish, filmed at the restaurant, no text or logos in the video, no spoken or written price. Social content is distinct: authentic tasting/food footage and truthful description, real availability only, creator voice allowed, paid/comped relationships clearly disclosed in the video and near the link as confirmed under section 13. No fake reviews or misleading claims.

K-9. Every submitted website video and social acquisition asset is approved by an admin before authorized sharing/display, with the exact asset version and terms logged. A rejection carries a one-line reason. No mandatory positive review as a condition of food tasting or compensation.

K-10. When a new run changes the price by more than PRICE_JUMP_CONFIRM_PCT, or changes the format, contents, portion or packaging, each creator video for that drop returns to pending and the tag is marked for the creator to confirm. Until then the restaurant's video plays and the link keeps earning. Each tagged creator is texted what changed when a new run is scheduled.

Where creators appear

K-11. A creator page (L-5) uses the standard dish tabs and comparison limited to that creator’s tagged Drops, with approved videos. If none has a current run, it shows the area feed and still starts credit.

K-12. The details sheet lists "Shared by" (D-38). Creator names never appear on the face of a drop.

K-13. Advanced phase 4: the area directory (L-6) lists active creators with avatar, handle, social link and number of tagged drops; until actually built and accepted, the directory and controls leading to it stay unavailable.

Sharing kit, per tagged drop

K-14. Two copy buttons: "Copy drop link" (for Stories and DMs) and "Copy my page link" (for the bio).

K-15. A keyword in capitals, 3 to 10 letters, unique among live drops in the area, for "comment a keyword and I'll DM the link". HelloDrop does not send those DMs; the creator uses their own tool.

K-16. Ready-to-paste DM text and caption line, with no price, and a reminder to mark the post as a paid partnership. All wording is editable copy.

K-17. A short how-to listing the four ways a link reaches followers: Story link sticker, bio link, direct message, and comment-a-keyword. Tappable links on Reels and posts are not assumed.

Inside social apps' browsers

K-18. The whole flow from landing to pass works inside an in-app browser.

K-19. Record the browser type on each visit so claim rates can be compared.

Dashboard

K-20. Phase 2e basic creator report, per drop and total: qualified link opens, claims, redeemed passes, first-time and returning customers, earnings by state and weekly reconciled payout history. Figures are scoped counts/sums refreshed within 5 minutes. Gravity records post/asset and channel identifiers where supplied, click-to-hold timing, purchase and redemption counts for improvement; no private customer identities are exposed.

K-21. Advanced phase 4: after a run sells out, a shareable card: "{Drop} sold out in {duration}. {n} claims from your link." Do not promise the card before it is built.

K-22. Help text states the known gap: switching to another browser or device before verified sign-in may lose credit. Entering a number or paying with a wallet never links browsers; genuine direct returns before a purchase can retain an eligible same-browser referral.

### Local creator pilot

**Pilot question.** Can a short video bring nearby customers to pickup and bring them back for another Drop at a positive contribution? Start small. The creator program stays off until its existing gates are met.

K-23. Start with up to three approved creators serving Prosper, Frisco and McKinney. Look for a local food reviewer, a family dining creator and an Indian food specialist. Review recent restaurant videos and evidence of engagement near the pickup location (roughly 5–10 miles). Follower count alone does not qualify. Rotate one primary creator per small run within K-3 to K-6. Rotation neither reserves a tag nor displaces a valid one.

K-24. From one restaurant shoot, try different openings for original 10–20 second vertical social videos. Show the actual dish and portion in the first two seconds, name the pickup area and window, then give one action. Keep the 6–10 second website loop separate under K-7 and K-8. There is no posting quota. Choose only angles the evidence supports.

| Angle | What the creator can show |
|---|---|
| Value | Open the tray and compare the same portion and pickup terms only when the regular price is verified. |
| Limited batch | Show the approved batch size and dated opening. Leave remaining stock to the live page. |
| Local discovery | Show the storefront, neighborhood and what comes in the box. |
| Behind the scenes | Film the kitchen preparing the actual item with permission. |
| Sold out | Use verified results for the named run only while eligible under K-26. |
| Next time | Point to “Tell me next time” only where available. Make no promise of a reservation. |

K-25. Use original footage with permission for the intended channels. Disclose payment or a free tasting clearly in the video and beside the link. Include spoken disclosure for a spoken endorsement. Never require praise. An admin records approval of the exact edit, caption, rights and terms. The restaurant confirms the offer and the founder authorizes publication. Recheck both approvals and availability before sharing, apply R-20 and resubmit changed edits. Never auto-post. Use K-14 to K-17 with price-free captions and DMs. A Story sticker or DM opens the tracked Drop link (L-4). A bio can use the creator page (L-5). On a live run, follow the same mobile path from the Drop through reservation, prepayment, private QR pass and pickup. DropList is optional and requires its own consent under §§6–8.

K-26. Keep a private, aggregate record by run and creator. Record the opening used, channel, date, reported views and source. Mark unverified local reach unknown. Compare link opens, attributed paid orders, redeemed claims, new customers, refunds, creator cost per redeemed claim and 30-day repeat rate. Use §§10–11 once per qualifying claim. Repeat measurement itself earns nothing. Divide net creator cost by attributed redeemed claims, showing N/A for zero. Keep run totals separate from creator credit. Compare similar dishes, prices, batch sizes and windows, changing one opening at a time. Attribution alone cannot prove extra sales.

When verified sell-out reporting is enabled, time the first full paid batch from opening to its latest provider payment completion. Holds never count. Preserve that time on resale. Withhold public proof while reopened or if cancelled, reduced after opening, mismatched, simulated or unverified. When “Tell me next time” is enabled, count distinct confirmed, active non-buyers once per run. Exclude pending, stopped or removed follows and anyone who buys after reopening. These requests can inform the next batch negotiation. They are neither orders nor permission for extra messages. Never raise capacity automatically.

K-27. Pay only under the existing earnings rules. No retainers, view bonuses, CPM payments or automatic budget increases. At the E-10 review, show acquisition cost, mature 30-day repeat cohorts and contribution after refunds, processing and creator costs alongside comparable runs. Mark incomplete cohorts pending. Repeat effective formats with fresh footage. Expansion needs credible evidence of additional pickups, repeat demand, positive contribution and a founder decision. Any future incentive needs a separate approved budget with a per-creator and total cap.

**Illustrative run only.** At 25 one-unit orders of $25 each, $625 in eligible sales earns $93.75 at an assumed 15% commission. With no refunds, processing at $1.03 per order costs $25.75. If every first-time buyer redeems an eligible attributed claim at $1.50, creator fees total $37.50. That leaves $30.50 before other costs, or $1.22 per order. Use actual terms and ledger amounts for decisions.

## 10. Attribution

One question is answered once, when a hold is taken: which creator, if any, brought this customer. The answer is written on the claim and never changed.

The rule

A-1. A creator may be credited for a qualified claim on any drop in a creator-approved metro, independent of the originally promoted city, restaurant or cuisine, during the half-open window [qualified_at, qualified_at + ATTRIBUTION_HOURS). At exactly 24 hours the referral is expired. A different metro is eligible only if approved for the creator at click and hold; no unapproved cross-market commission or automatic authority.

A-2. At hold time the most recent qualified creator referral on the trusted visitor/verified-customer timeline is the only candidate. A genuine later click on another eligible creator replaces the older credit; no first-click protection, stacking, or older-visit fallback after the latest referral is consumed, reserved, expired or geographically ineligible. Break timestamp ties by deterministic server-issued ordering.

A-3. Only a new deliberate external creator-link arrival may qualify for a fresh session. In-app swipes, filter/city changes, canonical URL updates, referrer rewrites, page reloads, prefetch/link preview bots, opening a pass, repeated delivery and direct returns never create or extend a qualifying referral. Repeated or ambiguous arrivals cannot rearm a consumed referral unless a distinct genuine navigation is established; otherwise fail closed for commission, not shopping.

Recording visits

A-4. A server-validated deliberate arrival through L-4 or L-5 for an active approved creator writes a qualified visit and sets two first-party, HTTP-only, Secure, SameSite=Lax cookies from the server response: long-lived visitor id and reference to the visit. A server-issued, short-lived navigation qualification is idempotent and records approved metro scope at qualification; raw opens and bots can be counted separately, never credited. The public link itself remains permanent.

A-5. The visit reference is also kept in page state and sent with the hold request, as a backup when cookies are blocked. It counts only if a matching server-written visit exists for that visitor.

A-6. A browser's visits are linked to a customer only when that browser is signed in (X-25). A typed number, a wallet number, a paid claim or a YES reply never links a browser. A purchase is always credited from the visits of the browser that made it, so no linking is needed for the common case.

Deciding

A-7. At hold time the server selects the latest qualified visit for this visitor id plus visits linked under A-6 only when this browser is signed in. Validate active creator, tag on the original link, approved metro, expiry, unused state and trusted visitor/verified customer; reserve the chosen visit with the hold in a locked transaction. If no eligible unreserved referral, still permit checkout without credit. No hold may borrow a different visit or relink identity.

A-8. The result is written to the claim as attributed_creator_id, visit_id and attribution_source in the hold transaction, and copied to the payment session's metadata. These fields and the fee-policy snapshot are write-once. A provider-confirmed accepted paid claim consumes its reservation once (even if refunded later); a retry resumes the same claim. A hold released only after provider-confirmed terminal nonpayment releases the reservation if still latest and unexpired, without extending it. Late/ambiguous events reconcile under C-11–C-14; never double consume or reopen a paid referral.

A-9. Typing a phone number never links devices, whether or not that number is confirmed. A creator who enters other people's numbers in their own browser gains nothing.

A-10. No valid visit means no attribution and no earning.

Exclusions

A-11. A claim by the creator's own phone number is recorded, and its earning is void with reason self_claim.

A-12. A pending or suspended creator is never credited.

A-13. Each earning records the customer's first accepted paid claim on HelloDrop versus returning status, determined once on the locked accepted-payment ledger across runs, never per restaurant or city. Reserve the one new-customer premium entitlement atomically. Unverified/ambiguous identity or competing first payments must be held for review; assert identity only with X-25 verification or documented reliable evidence approved by the founder, never solely a typed number. No duplicate acquisition bonus; if the first accepted payment is refunded, the premium is not automatically recreated.

A-14. An earning is held for review when: the claim came within 10 minutes of a different creator's visit; over 30% of that creator's claims in 30 days were refunded or unused; several claims share one payment card; identity/new-customer classification is ambiguous; or suspicious referral/repeated customer-run activity occurs. Clear or void with recorded evidence and authorized actor; no payout until both redemption and review clearance. Neither a pending hold nor review changes the purchase/pass state.

## 11. Creator earnings and payouts

| Event | Earning state |
|---|---|
| Attributed claim is paid | pending |
| Pass is used | payable |
| A review rule in A-14 matches | held |
| Added to a payout | in_payout |
| Payout confirmed sent | paid |
| Refund, cancellation, self-claim, unused pass, chargeback, or creator suspended before payout | void |

E-1. At most one potentially payable earning per customer and run across all creators, whatever the claim quantity or split claims. First valid paid eligible claim wins under a uniqueness constraint and lock; if duplicate, audit and pay no additional commission; when a first earning is void it is not recreated. Both rate amounts are snapshotted at hold, and exactly one amount (CREATOR_FEE_NEW_CENTS for a verified first accepted paid claim, CREATOR_FEE_RETURNING_CENTS for a fresh referred repeat buyer) is selected at accepted payment. The amount never changes later; ambiguous acquisition premium is held until verified or voided; any later adjustment is a separate ledger entry. No commission for organic returns without a new eligible referral.

E-2. The fee comes out of HelloDrop's commission. The customer's price and the restaurant's payout are unaffected. Preannounce rates and eligibility for each promotion before tagging; a changed rate must not retroactively reduce an existing commitment or earning. Apply the R-2 contribution check to both rates, including worst-case acquisition mix and processing; if negative, require recorded founder override/budget rather than silently lowering earned fees.

E-3. An earning is unique by claim and the customer/run dedup constraint in E-1; a void earning is never reopened. A correction or clawback is a row in earning_adjustments.

E-4. A pending earning whose pass is unused 24 hours after the use window ends becomes void.

E-5. Creating a payout stamps its id on each earning in the same transaction and moves them to in_payout. An earning with a payout id is never selected again.

E-6. A payout is unique per creator and period. Its transfer is sent with the provider's idempotency key set to the payout id, so a retry after a crash cannot pay twice.

E-7. A payout in sending is reconciled against the provider before any retry. If it failed and no money moved, its earnings return to payable. A retry always reuses the same payout id and idempotency key. A new payout for those earnings is created only after the failed one is confirmed unpaid and closed.

E-8. A refund or chargeback after an earning was paid creates a negative adjustment, taken from the creator's next payout.

E-9. At launch payouts are manual on a documented weekly reconciliation cadence: an admin screen lists payable totals per creator and period, with "Mark paid" recording a verified transfer reference and authorized actor. A pending, held, used-but-unreconciled, duplicate, void or already-paid amount is never sent again. E-5 to E-8 apply to the manual path; the system cannot initiate a transfer without distinct owner authorization.

E-10. The fee is disclosed as a pilot rate. Review after 10 to 20 runs using new customers per dollar paid, creator-driven redemptions, contribution per claim, 30-day repeat rate, sell-through and creator earning potential. Keep lawful, server-recorded click-to-hold/payment timing and report counterfactual 1h, 6h, 12h, 24h, 72h and 7d windows without adjusting historic earnings. Record matched campaign comparisons where practical; click attribution alone does not establish incremental sales. Do not promise measured results before the pilot.

## 12. Restaurants: template, runs, repeats and settlement

The template. Every drop uses the same fields. A restaurant cannot change layout, colour, order or emphasis.

| Field | Rule |
|---|---|
| Name | 4 words and 28 characters at most. No price, no exclamation marks, not all capitals |
| Short name | Needed when the restaurant has two drops. 10 characters at most |
| Description | One sentence, 120 characters at most |
| Dish display group and variant | Use admin-managed dish_key mapping; no inferred or free-text variant; snapshot on the run before approval |
| Servings | Positive whole number confirmed by the restaurant and reviewed with portion/value under R-1 |
| What you get | A list of what is included, with portion or count, for example "12 tacos", "Rice, 16 oz" |
| Contains | Allergens from a fixed list: milk, egg, wheat, soy, peanut, tree nut, fish, shellfish, sesame. "None declared" must be chosen explicitly |
| Price | Whole dollars, 5 to 200 |
| Quantity | 5 to 500 units |
| Max per phone | 1 to 4. Default 4. Use 1 for small batches |
| Opens at, closes at | Opens in the future. Closes per C-20 |
| Pickup window | Start and end |
| Preparation time | Minutes the kitchen needs after the final count |
| Video and poster | Vertical, 6 to 10 seconds. Needed to go live |

R-1. A run is approved by an admin before it can open. Approval covers the video, the copy, taste, portion, value for the price, the kitchen's capacity for the batch, and the restaurant's record. It records who and when.

R-2. The approval screen shows projected contribution per claim: commission, minus processing, minus both published creator fee alternatives (new and returning), with the worst case visible. A negative figure needs a recorded founder override with a note and budget; restaurant and customer economics remain unchanged.

R-3. Validation messages name the field and the rule.

R-4. A restaurant is activated only when it has accepted the terms, which include the commission, the creator program and the refund rules. Commercial terms are kept in a separate agreement, not in this document.

R-5. Until FILTER_MODE_RELEASED, activation is refused if the area already has a restaurant with that cuisine, or already has MAX_RESTAURANTS_PER_AREA restaurants.

R-20. Approval belongs to the exact content approved. Any later change to an approved run before it opens clears approved_at: name, short name, occasion, description, what you get, allergens, display group, variant label, serving count, price, format, times, preparation time, video, poster, or a higher quantity. Lowering quantity or the per-phone limit does not. An unapproved run is never shown and does not open, even after its opening time has passed, until it is approved again.

Drops and runs

R-6. A drop is permanent. A run is one dated batch. Repeating a drop adds a run, which starts as a copy of the last one.

R-7. A drop link shows its current run: the live one, else the scheduled one, else the most recent that is not cancelled. Only approved runs count, and a drop that has never had one is not public.

R-8. Between runs, everything in the template may change. A different dish, or a different restaurant, is a new drop with a new link.

R-9. Once a run has opened, only two changes are allowed: cancelling it, or lowering quantity to no less than paid_units + held_units.

R-10. At most one run per drop is scheduled or live at a time.

R-11. Retiring a drop sets where its links redirect. Its tags are removed and its creators told once.

R-12. Pausing a restaurant stops new runs. Runs already live continue unless cancelled.

Settlement

R-13. One settlement per run, created when the run's use window ends, with: gross sales, refunds, chargebacks, commission, processing, creator fees, net payout, state and transfer reference.

R-14. Eligible sales are gross sales minus completed refunds for that run. Commission is the commission rate applied to eligible sales, rounded to the nearest cent, so no commission is earned on a refunded sale. Net payout is eligible sales minus commission, plus or minus any adjustments carried from earlier runs (R-21). Processing and creator fees come out of commission and are shown for information.

R-15. A run settles SETTLEMENT_DELAY_DAYS after its use window ends, and only when no refund for that run is still pending.

R-16. Settlement moves through pending, sending, completed, failed. The transfer carries an idempotency key equal to the settlement id. A settlement in sending is reconciled with the provider before any retry.

R-17. Unused passes are paid to the restaurant like any other sale.

R-18. The restaurant receives a one-page statement per run by email. No dashboard is needed for the pilot.

R-19. Reuse existing settlement or payout code where it exists (S-1).

R-21. A refund after a run has settled creates a settlement adjustment when the restaurant was at fault (a recorded incident, or a cancellation). The adjustment equals what the restaurant was paid for that claim: its amount minus the commission taken on it. It is deducted from that restaurant's next settlement and shown as its own line. HelloDrop gives up its commission on that claim.

R-22. A goodwill refund, a HelloDrop error or a chargeback on an order the restaurant honoured creates no adjustment. HelloDrop bears it.

R-23. If a restaurant has no later settlement within 30 days, an outstanding adjustment is invoiced. The agreement in R-4 states this.

R-24. A failed settlement transfer is recovered exactly as a creator payout is (E-7): reconcile first, retry with the same id and key, never create a second transfer for the same run.

R-25. Studio accepts one optional Occasion line up to 32 characters. The help reads “Why would someone order this? Example: Game Day · Feeds 8”. No price or discount offers, exclamation marks or all-capital copy. Named days must match the pickup date and headcounts must match Serves. Studio checks common price and sale wording, full weekdays, short days in calendar or meal contexts, and explicit serving counts. The two reviewers verify meaning, including unusual wording, names and dates. Both restaurant and founder approve the exact line with the offer. An edit or removal requires both decisions again. Treat a missing field as empty without writing to old versions or changing their digests. No occasion pages, filters, automatic holiday suggestions or generated copy.

## 13. Admin, operations and launch gates

Admin screens. Plain tables and forms are enough.

O-1. Restaurants: create, edit, activate, pause. Cuisines: add, rename.

O-2. Drops and runs: create, add a run, approve, cancel, retire, with the contribution figure (R-2).

O-3. Claims: search by phone or pass code, see state and history, refund.

O-4. Incidents: list by state, owner, refund in one action, resolve with a note.

O-5. Creators: approve, suspend. Videos: approve or reject with a reason. Earnings: payable totals, release or void held earnings, mark paid. A quality view per creator: new paying customers, passes used, DropList joins, 30-day repeat rate of the customers they brought, refund rate and fees paid.

O-6. Settlements: list by state, statement, retry after reconciliation.

O-7. A run page: claims over time, time to sell out, share of buyers new to HelloDrop, share who bought before, share of claims with a creator, share of passes used, feedback scores, incidents.

O-8. Each finished run saves one summary record with those figures, for later analysis.

O-9. Every admin action is written to the audit table.

Restaurant demand and sharing · Dec 19, 2026 · #366

O-17. For each batch, record changes to available inventory, holds, paid capacity and cancellation. Report net paid units over time, paid orders, distinct buyer numbers and units sold within ten minutes of opening. Count each confirmed payment once. Exclude holds, failures, refunds in progress or completed and known chargebacks. Preserve the original sell-out duration through reopening and resale (D-18, C-23). Measure from opening to the latest provider completion in the first full batch, even when notices arrive out of order.

O-18. “Tell me next time” on a sold-out run records that run against the restaurant follow. Count verified, active non-buyers once per run after consent is confirmed. Exclude generic follows, views, reminders, checkout joins, pending responses and stopped or removed follows. Remove buyers from this count if they buy reopened units. Report requests separately from orders. They indicate interest and carry no purchase commitment, early access or additional messaging permission.

O-19. Automatically prepare a restaurant card for a fully paid, approved batch. Show HelloDrop, restaurant, area, dish, units sold and the first sell-out duration, rounded up to minutes with sub-minute wording. Include positive O-18 totals. Allow deliberate native sharing and PNG download. Never auto-post. Recheck eligibility after changes. Suppress on cancellation, reopen, post-opening quantity reduction, payment mismatch or insufficient net sales. No customer data, links to private passes, creator earnings or ranks. Keep the customer Drop screen and K-21 creator-specific scope unchanged. Use visibly marked simulations until authorized restaurant access and real payment evidence are available.

Emergency stop

O-10. CLAIMS_PAUSED can be set globally, per area or per run by an admin. It blocks new holds at once and shows "Back soon" in place of the claim button.

O-11. Pausing never blocks existing passes, My passes, redemption, refunds, or holds already taken, which resolve under section 6.

Owner-only payment verification

O-13. LIVE_PAYMENTS has three values. Off: no hold can start in production. Owner only: a hold can start only from a signed-in browser (X-25) whose number is on an admin-managed allow-list. On: open to everyone.

O-14. In owner-only mode the owner runs a real payment, a pass scan, a refund and a settlement on a test drop marked hidden. A hidden drop appears in no feed, menu, directory or preview, and is reached only by its direct link from an allow-listed browser.

O-15. Everyone else sees "Back soon" in owner-only mode, exactly as when payments are off.

O-16. Moving to On is a recorded admin action that requires every launch gate below to be ticked.

Alerts. Each reaches an admin by text and email within 5 minutes.

O-12. A scheduled job fails or has not run on time. A payment or SMS notice fails signature verification. Reconciliation finds a mismatch. A claim is held more than 10 minutes. A refund, settlement or payout fails. A pass text cannot be delivered after retries. An incident is open more than 15 minutes during a pickup window.

Launch gates. Live payments stay off until every gate is checked by the owner.

☐ Staging and production use separate databases, payment credentials and SMS credentials

☐ Staging uses test payment keys and can text only allow-listed numbers

☐ Payment and SMS notices are verified by signature in both environments

☐ All tests in section 16 for phases 1 and 2 (including minimum creator phase 2e) pass on staging; exact deployment evidence for attribution, metro switches, consent/identity, pass redemption and manual reconciliation. Advanced phase 4 features remain gated.

☐ The oversell test (T-20) and the cancellation test (T-27) pass with 50 concurrent customers

☐ With live payments set to owner only, one real payment, scan, refund and settlement has been run end to end in production on a hidden test drop

☐ Failed-job alerts have been triggered on purpose and received

☐ CLAIMS_PAUSED has been tried and existing passes still open and redeem

☐ Every database change can be rolled back

☐ Tax treatment of prepaid passes is decided

☐ Rules on prepaid passes that expire are confirmed for Texas

☐ Refund wording is final

☐ SMS consent wording meets the SMS provider's requirements

☐ Apple Pay and Google Pay are tested inside Instagram's in-app browser on a current iPhone and Android phone

☐ A support number is staffed for every pickup window

☐ Before the creator program is turned on: creator disclosure wording is confirmed, and tax handling of creator payments is decided

☐ Launch creator pilot: 2–3 approved local creators, approved footage and creator agreements, published margin-checked pilot rates, real-phone link-to-redemption evidence and a reconciled manual payout rehearsal; independent review and founder activation. No live activation follows simply from staging success.

## 14. Non-functional requirements

N-1. On a mid-range phone on 4G, the first drop's poster, name, price and button show within 2 seconds, from the first server response and before any script runs.

N-2. Processed videos are about 1 MB. Posters are under 150 KB. The next slide's text and poster are loaded ahead.

N-3. Every job and every notice handler is idempotent and safe to run twice.

N-4. The server clock is the only clock. No decision uses the customer's device time.

N-5. Every control is reachable by keyboard with a visible focus ring and a spoken label. Tap targets are 44 px. White text on video keeps 4.5 to 1 contrast.

N-6. With reduced motion: no autoplay, no nudge, no bobbing arrow, sheets appear without sliding.

N-7. Card data never touches HelloDrop servers.

N-8. Pass tokens and codes are unguessable. Text codes expire in 10 minutes with 5 attempts.

N-9. Cookies are HTTP-only, Secure, SameSite=Lax.

N-10. Access rules are enforced in the database layer.

N-11. A customer can ask for their data to be deleted. Contact details are removed and financial records are kept without them.

N-12. Events are used for totals only, never to target a person, and are kept 90 days. Recorded events: drop_viewed, drop_swiped, drop_switched, menu_tapped, details_opened, playback_toggled, share_tapped, claim_started, claim_paid, claim_failed, pass_opened, pass_used, remind_saved, follow_saved, droplist_joined, creator_link_opened, creator_tag_created, creator_video_uploaded.

N-13. Existing regression tests pass before any merge, and section 16 is added to that suite. The existing release gates are followed.

## 15. Later phases, specified but switched off

The proposed cuisine controls in F-1–F-10 and F-18 and their tests T-93–T-98 remain inactive. The December 16 dish navigation in section 5 takes precedence for the approved screen. Reconcile the future filter design before enabling it. None of this section is built for launch. The launch build must not block it.

Filter mode (FILTER_MODE_RELEASED). Reference: the mockup "HelloDrop at scale mockup".

F-1. An area enters filter mode when a cuisine has two or more restaurants, or the area has more than MAX_RESTAURANTS_PER_AREA.

F-2. The menu shows each cuisine once. In the main feed, the cuisine of the restaurant in view is bold.

F-3. The main feed holds 7 restaurants in rank order with at most 2 per cuisine, filling from the skipped ones if short.

F-4. Tapping a cuisine replaces the feed with all of that cuisine's restaurants. The word becomes a white pill with a count of distinct restaurants ("Indian 5"), other words fade, and an "All" word appears first.

F-5. "All", or the picked word again, returns to the main feed. Tapping another cuisine switches directly.

F-6. The restaurant in view is kept when it belongs to the new feed. The change is instant.

F-7. A filter lasts for the visit, is not kept between visits and is never part of a link.

F-8. Feeds load 5 restaurants at a time. A small location line ("Indian · 5 restaurants") is shown for the first two months, then reviewed.

F-9. Each area has a ceiling on runs live at once. Beyond it, new runs take the next opening, shared fairly.

F-10. For launch: build the menu from the feed, keep the feed query separate from the menu, and assume one restaurant per cuisine only in R-5.

Dine-in passes (DINE_IN_ENABLED)

F-11. A dine-in run stores valid weekdays and daily hours as well as first and last date, enforced at redemption. It states how many people a pass covers. No table is booked: "Walk in. Seating is first come, first served." If the restaurant cannot seat a holder, staff mark it and the customer chooses a refund or another valid day.

Embedded checkout (CHECKOUT_MODE = embedded)

F-12. Wallet buttons and the card form sit inside the checkout sheet for a two-tap claim. Sections 6 and 7 apply unchanged. If wallet payment is unavailable in an in-app browser, an "Open in browser" link carries a signed, single-use, 30-minute token so creator credit survives the move.

Pass transfers (PASS_TRANSFER_ENABLED)

F-13. Only a signed-in holder (X-12) can transfer, only an unused pass, once, and not to a number already at its limit for that run. The old link stops working at once. Attribution stays with the original claim.

Also later

F-14. Trusted creators whose videos go live without review. Automated creator payouts. A monthly leaderboard by new customers who used their pass. Creator head-start texts before a run opens.

F-15. Early access for DropList members. Not advertised until built.

F-16. Restaurant self-service, local sponsors, group orders, return-visit offers.

F-17. Restaurant sourcing is a separate workstream with its own requirements, and this build does not depend on it or redefine it. The existing roles stand. Scout: restaurant discovery. Hunter: restaurant vetting, menu engineering, exceptional dish selection, Drop recommendations, pricing intelligence and customer trust; Hunter remains the primary product curation intelligence, working to Costco-like quality standards. DropLab: validation, experimentation and refinement of proposed Drops, with detailed responsibilities to be specified separately. Gravity: demand generation and customer acquisition. DropList: audience building, customer understanding and retention. For the pilot, sourcing and approval are done by hand against those standards.

F-18. Filter mode also needs, when built: a one-time message on first use ("Showing all 5 Indian restaurants. Tap All to see everything."); a change of area clears the filter; a creator's credit is unaffected by filtering; a direct link opens the main feed with no cuisine picked.

F-19. Not planned at all: a native app, an activity line on the drop ("4 claimed in the last hour"), demand pledges, neighbourhood pickup points, customer referral rewards, and public ratings.

**Pre-negotiated restaurant Drops and AI discovery**

**Recommendation for the pilot.** Start with three restaurants in one area. Choose a different cuisine for each, one proven dish per restaurant and a predictable pickup window. Use local creators and direct links to sell ahead of the kitchen cutoff. For example, a restaurant might offer 25 Friday biryani trays at $20 each, normally $30, for pickup from 6 to 8 pm. At 15% commission the restaurant receives $17 per tray before its own costs. HelloDrop has $3 before processing and any creator fee. Check that the restaurant can fulfil even one paid order on those terms. The restaurant sets a cap of 25 and accepts any volume up to that cap. The first buyer gets a firm reservation on payment without waiting for a group to form.

Measure units paid by cutoff, refunds, on-time pickup, repeat buyers and contribution after processing and creator fees. Expand only if both sides can repeat the offer profitably. Then test one assistant as a distribution partner for the same supply. Measure additional first-time buyers who redeem. Compare similar runs with and without that channel. A referral alone does not prove an extra sale. Defer wider integrations until the pilot shows additional profitable redemptions. These are pilot recommendations. Launch scope and settings stay unchanged.

F-21. Negotiate before listing so buyers can prepay immediately for a later pickup. No minimum group size or post-payment renegotiation. Record exactly what the restaurant commits to HelloDrop for that run. Distinguish an exclusive price, an exclusive dish or bundle, and reserved capacity. Record the units, portion, price, claim cutoff, pickup window and permitted distribution channels. Claim exclusivity only within the agreed scope. Show savings only against a verified price for the same portion and pickup terms. The restaurant confirms the exact offer and the founder authorizes publication (R-1, R-2, O-9). Apply R-20 to both approvals. Withhold partner distribution on any change to those terms until both reconfirm.

F-22. AI discovery is read-only, off by default and requires separate owner approval. Only surface a public, approved live run with claims enabled, units available and permission for this channel. Return its restaurant, area, dish, portion, total price, dated cutoff and pickup window with time zone, remaining units (D-17), time checked and permanent link (L-10). Suppress unavailable, paused, expired, cancelled, unapproved or unverifiable offers. Exclude test inventory, private terms and customer data. Never imply a platform partnership, guaranteed placement or guaranteed lowest price.

F-23. An assistant can refer a customer to HelloDrop. A search, click or estimate creates no hold, order, consent or payment. Collect no private chat history. Show current terms on arrival and require the customer's explicit choice before checkout. Recheck run, price, eligibility and capacity at hold. Availability is a snapshot until the hold succeeds. A changed offer requires fresh confirmation. All channels share one inventory pool and the same per-phone limit, atomic hold, prepaid checkout, pass, redemption, refund and settlement rules (§§6–7, 12). No autonomous purchases. Record referral source separately from creator attribution (§§10–11). An assistant referral alone cannot overwrite creator credit or earn a commission.

F-20. Restaurant competition stays off. Public rankings, comparative benchmarks and weekly winners require a later owner decision once sufficient comparable local demand exists. Evaluate equivalent batch sizes, refund and pickup outcomes, offer quality and genuine inventory before comparing speeds. No paid placement or change to feed order.

## 16. Acceptance tests

These replace all earlier tests. Seed data: the creator example in section 9, a 24-hour window with last qualified click and first paid purchase consumption, fee rates of 150 cents new / 75 cents returning, approved DFW coverage unless stated, and max_units_per_phone of 4 unless stated.

Phase 1: drop experience

T-1. Given two live drops closing Wed 9 PM and Thu 8 PM, one scheduled and one sold out, then the order is Wed, Thu, scheduled, sold out.

T-2. Given a link to the scheduled drop, then that restaurant is first and the rest follow in order.

T-3. Given two live Drops from one restaurant in a dish group, tap the second thumbnail. The restaurant count stays the same and all D-50 fields, video, details and address switch together.

T-4. After choosing the second Drop, swipe away and back. That restaurant still shows the chosen Drop.

T-5. With 6 units free show 6 left. At 48 hours show LIVE and the local closing weekday and time. At 47:59:59 show LIVE · CLOSES IN and 47 HR, 59 MIN, 59 SEC.

T-6. Given a run that opened at 10:00 and sold its last unit at 13:05, then "Sold out in 3 hours" and "Tell me next time".

T-7. Given a swipe to the next slide, then the previous video stops and the new one plays muted. Given a video finishes its loop, then the same drop stays in view.

T-8. On a phone, scroll vertically from the video without navigation, swipe sideways once, check the hint disappears and only the active video plays. Open details and return to the same Drop. Verify the live seconds, cover on error, Claim, single-Drop and empty states, guide and footer. Desktop buttons change Drops without advancing automatically.

T-9. Given reduced motion, then nothing autoplays and the screen is complete with posters.

T-10. With four Biryani restaurants in the display-only sample fixture for All areas (not pilot activation data), hide the single Biryani tab and show four choices and “4 restaurants”. Switching restaurants preserves the active tab. Changing tabs and returning restores the selected Biryani for this area.

T-101. In the display-only sample feed (not pilot activation data), All areas shows four Biryani restaurants. Separately use eligible pilot fixtures from at least three live areas to check that D-26 ranking uses UTC, D-28 is applied independently per area, each Drop uses its actual pickup time zone and its own L-11 address, direct entry is scoped to that area, and R-5 is never bypassed. Prosper shows Chicken and Paneer. Frisco opens Goat directly. Change to Pulav and back. No offer outside the selected area appears. An empty area uses D-42.

T-102. Select Goat, Paneer and Egg quickly, then choose Chicken from comparison. Verify the actual playing clip, poster, title, price, pickup and claim target agree after every settled selection. Delay an older clip and block the last clip in separate runs. No old image or audio may return. The correct poster and retry remain usable.

T-103. Compare two restaurants offering Chicken in display-only fixtures (not pilot activation data). Check distinguishing labels, all three sorts and the selected marker. Tap anywhere on the other row. The sheet closes and D-50 updates once. Dismiss without selecting and confirm the same Drop stays visible.

T-104. On the Studio homepage, tap More info and return to the selected Drop with zero holds or purchases. A vertical swipe scrolls the page. In the legacy test harness, open details by tap and by swipe for the same Drop. Compare all D-38 fields, pass and feature gates, and the action against the face. Scroll to the bottom without moving the feed. Close by each D-53 path. Check focus, selection, pause state and zero holds or purchases.

T-105. Use fixtures with 1, 2, 4, 5, 10 and 11 choices. Verify D-51, distinct counts, duplicate variants and no hidden selected option. Test keyboard and reduced motion, short phones and safe areas. Check a direct link and its creator credit after switching choices.

T-11. Given a customer on the third slide when the first restaurant sells out, then slide order is unchanged and the first slide shows sold out.

T-12. Given 9 units free and another customer pays for 1, then within 30 seconds the line reads "8 left" without a reload.

T-13. Given 9 active restaurants and a link to the one ranked ninth, then the feed has 8 slides with that one first.

T-14. Given a retired drop with no replacement, then its link lands on the area feed with no error.

T-15. Given a drop link fetched with scripts off, then the response has the preview image, title and description. Given a creator link, then the description includes "HelloDrop partner".

T-16. Given an area with no runs in 14 days, then the empty screen shows the signup and no menu.

T-17. Given filter mode is not released: activating a second Indian restaurant is refused, and activating an eighth restaurant of a new cuisine is refused.

T-18. Given a run is cancelled, then it is never shown and its drop falls back to the previous run's state.

T-69. Given a live drop with units free and a customer who follows the restaurant, then the button is "Claim for ${price}", not "You're on the list". Given a customer who owns 1 unit of a 4-per-phone run with units free, then the button is the claim button and the details sheet shows "Your pass". Given they own 4, then "Show my pass".

T-70. Given live payments are off, then the button place shows "Back soon" and is not tappable, and My passes is hidden. Given DropList is off, then a scheduled drop shows "Opens {day} {time}" as plain text, and no heart, signup or DropList box appears anywhere. Given the creator program is off, then a creator link redirects to the plain link and "Shared by" is absent.

T-71. Given an admin creates a restaurant, then cuisine is chosen from the fixed list and cannot be typed.

T-72. With 42 minutes left show LIVE · CLOSES IN and 42 MIN, 00 SEC. In the last minute show seconds alone and remove LIVE at the exact close.

T-73. Given an approved scheduled run, when its price is edited, then approval is cleared, the run is not shown, and it does not open at its opening time until approved again. Given only its quantity is lowered, then approval stands.

Phase 2: commerce

T-19. Given a live run, when a customer pays for 2 units, then the claim is paid, held_units falls by 2, paid_units rises by 2, one pass stating quantity 2 is issued and texted.

T-20. Given 5 units free, when 50 customers each try to buy 1 at the same moment, then exactly 5 units are sold, no one is charged without a pass, and the run is sold out.

T-21. Given the last unit is held, then other customers see "All being claimed" and "Check again", and the run is not sold out. When the provider confirms that session expired, then within 10 seconds they see "1 left".

T-22. Given the last unit's hold time ends and the provider reports the session was paid, then that customer gets the pass and no other customer was able to buy that unit.

T-23. Given a hold time ends and the provider cannot be reached, then the claim stays held, the units are not released, and the check is retried each minute.

T-24. Given a customer pays and closes the browser before returning, then the pass exists, the pass text is sent, counters are updated and attribution is recorded.

T-25. Given the same payment notice arrives twice, then one claim, one pass and one earning exist.

T-26. Given a phone number that holds 4 units on one device, when it tries to hold more on another, then it is refused. Given it owns 3, then the stepper stops at 1. Given a run with a limit of 1, then checkout shows "Quantity: 1" with no stepper.

T-27. Given three customers are on the payment page when the run is cancelled, then no new hold can start, their sessions are expired, any payment that still succeeds is refunded at once, and no pass for that run can be redeemed. The same holds with 50 customers.

T-28. Given a hold taken 2 minutes before closes_at and paid 2 minutes after, then a pass is issued and the final count includes it.

T-29. Given a claim still held when the count limit is reached, then the count is sent without it and an admin is alerted.

T-30. Given a sold-out run and a refund before closes_at, then the run is live with those units free, no text is sent, and a later sell-out still reports the first duration.

T-31. Given a refund is started, then the pass is invalid at once and the refund is pending. When the provider confirms, then it is refunded and the customer told. When it fails, then it is retried and an admin alerted.

T-32. Given a $24 drop and 2 units, then exactly 4800 cents is charged and no fee line appears anywhere.

T-33. Given a paid pass: a scan marks it used; a second scan is refused with the first time; another restaurant's cashier is refused; a scan outside the window is refused.

T-34. Given a forwarded pass link opened on another phone, then that one pass shows and My passes asks for a code.

T-35. Given a pass bought for run 3 and run 4 now live, then My passes shows run 3's date, price and window.

T-36. Given a cashier taps "Can't fulfil", then the customer is refunded and texted, an incident is opened and any earning is void.

T-37. Given two incidents at a restaurant in 60 days, then its future runs are paused.

T-38. Given a run with one refund still pending, then settlement waits. Given a settlement transfer succeeded but the app crashed before recording it, when the job reruns, then the restaurant is paid once.

T-39. Given the pass text cannot be delivered, then it is retried, the pass link is emailed, and an admin is alerted if that fails.

T-40. Given CLAIMS_PAUSED is on, then the button reads "Back soon" and no hold can start, while existing passes open and redeem.

T-41. Given a provider payment with no pass and no refund, when reconciliation runs, then it is refunded and reported.

T-42. Given a customer taps Pay twice, then one hold and one session exist. Given a second device enters the same number while that hold is open, then it is shown the wait message and never the first device's session.

T-74. Given the server stops after the provider created a session and before its reference was stored, then the recovery job obtains the same session with the same key, no second session exists, and a payment on it issues one pass.

T-75. Given a payment that completed in time but is discovered after the pickup window ended, then it is refunded in full, the customer is told, and no pass is issued.

T-76. Given checkout is opened, then only cards and wallets are offered.

T-77. Given a used pass and an incident showing the restaurant gave the wrong item, when an admin refunds it, then the customer is refunded, the earning is void or clawed back, and a settlement adjustment is created for the restaurant.

T-78. Given a scan and a refund reach the same pass at the same moment, then exactly one succeeds and the other is refused with the reason.

T-79. Given a paid pass unused when the pickup window ends, then it is expired, no refund is made, the restaurant is still paid and the earning is void. Given an admin then refunds it as goodwill, then HelloDrop bears it and no restaurant adjustment is made.

T-80. Given a run that sold 10 units at $25 with 2 refunded before settlement, then eligible sales are $200, commission is $30 and net payout is $170.

T-81. Given that run has settled and one more $25 claim is refunded for a restaurant failure, then the customer is refunded at once and the restaurant's next settlement is reduced by $21.25.

T-82. Given a chargeback on an order the restaurant honoured, then the restaurant's payout is unchanged and the earning is void or clawed back.

T-83. Given offline pickups entered within 24 hours, then each pass is marked used at its pickup time. Given one of them was refunded in the meantime, then it is not applied and an incident is opened. Given an entry after 24 hours, then it is refused.

T-84. Given live payments are owner only, then a number not on the allow-list sees "Back soon", an allow-listed signed-in browser can claim the hidden test drop, and that drop appears in no feed, menu or preview.

T-85. Given a failed settlement transfer, when it is retried, then the same id and key are used and the restaurant is paid once.

Phase 3: DropList

T-43. Given checkout with the box unticked, then the customer gets the pass text and no DropList entry exists.

T-44. Given the box ticked, then the entry is pending and the pass shows "Reply YES to our text to join". After YES, then it shows the filled heart.

T-45. Given "Tell me next time" from an unconfirmed number, when that restaurant's run goes live, then nothing is sent. After YES, then the text is sent.

T-46. Given a reminder on run 3, when run 4 goes live, then no reminder is sent for it.

T-47. Given a customer matched by a restaurant follow and the area list, then one text is sent for that run.

T-48. Given 5 followed restaurants going live in one week, then 3 marketing texts are sent, followed restaurants first.

T-49. Given a marketing text due at 10 PM, then it is sent at 9 AM, or not at all if the run has closed.

T-50. Given a customer replied STOP, then no marketing or reminder is sent, and a later purchase delivers the pass on screen and by email.

T-51. Given a pass is used, then one feedback text follows after the delay. Given an unused pass, then none. Given a reply of 3, then an incident is opened.

T-86. Given a browser that is not signed in, when a confirmed number is typed into "Tell me next time", then one confirmation text is sent and no entry changes until YES.

T-87. Given a browser that is not signed in, when the heart is tapped to remove a follow, then nothing is removed and sign-in is offered.

T-88. Given DropList is on and a customer changes area, then existing entries are unchanged and the optional tick for the new area is offered.

Phase 2e: launch creators (advanced phase 4 items are separately gated)

T-52. Given a deliberate user arrival through /@marco/taco-family-box, the taco drop is first, marco's approved video plays and one qualified visit is recorded; a prefetch or reload does not qualify or extend it.

T-53. Given that visit, when the follower swipes to Two Pies + Knots in the same approved metro, the address is the plain one and an otherwise eligible claim there is credited to marco.

T-54. Given dev has not tagged Thali for Two, then /@dev/thali-for-two redirects to the plain link and starts no credit.

T-55. Given marco's qualifying click 2 hours ago followed by dev's qualifying click, the latest dev visit is credited, not marco. Given dev's visit is reserved, consumed or expired, no older visit is used as fallback.

T-56. Given marco's qualified visit 23h 59m ago and a direct return before any paid order, it is credited; at exactly 24h and after 4 days it is not. Refresh/navigation does not extend the window.

T-57. Given marco's qualifying click on a phone 3 hours ago, priya's on a laptop 1 hour ago, and a claim on the phone now: when both browsers are signed in with a text code, priya is credited. When the laptop was never signed in, marco is credited from the phone's own visit.

T-58. Given marco claims through his own link with his own number, then the earning is void as self_claim.

T-59. Given an attributed claim, when it is later refunded, retried or reconciled, then its attribution fields are unchanged.

T-60. Given /@marco opens, then the feed holds only Taco Family Box and Dim Sum Night.

T-61. Given a run of 15 units, then the drop accepts 2 tags and a third creator sees "Full for this run".

T-62. Given a creator uploads a video, then it is not shown until approved. Given a new run priced 25% higher, then the video returns to pending, the link still credits the creator, and the restaurant's video plays.

T-63. Given an eligible first accepted paid claim by a verified new buyer, a pending earning of 150 cents exists; given a fresh referral of a verified returning buyer on another run, 75 cents exists. On use and reconciliation and no unresolved holds, payable; when added to payout, in_payout; when confirmed, paid. If the pass is never used, then void. Unverified new classification is held, not paid automatically.

T-64. Given an earning in a payout that is sending, when the payout job runs again, then it is in no second payout. Given a transfer succeeded before a crash, then the creator is paid once.

T-65. Given a signed-in creator, then every response holds only their own data and no customer phone number.

T-66. Given Thali for Two sold out last week and a new run is scheduled, then priya's old link shows the new run.

T-67. Given a creator is suspended, then their links redirect, new claims earn nothing and unpaid earnings are void.

T-68. Manual check on real phones: a follower taps a creator link in Instagram, pays, and receives the pass without leaving the in-app browser.

T-123. A local reviewer with pickup-area engagement and a larger account with no local evidence apply for a small run with one available tag. Only the qualified, approved reviewer can join the pilot. Rotation cannot bypass a full cap.

T-124. A 15-second social edit with a clear tasting disclosure may be approved for social use. It cannot replace the website loop. Missing rights, an unsupported savings claim, a changed edit or a changed offer price blocks sharing until corrected and approved again.

T-125. A follower opens a creator Story twice, prepays for two units in one eligible claim and presents the QR twice. Record one paid order, one redemption and one earning. Without separate consent there is no DropList join. A million views alone earns zero.

T-126. With verified reporting enabled, 24 paid units plus one hold in a batch of 25 provide no sell-out proof. Payment fills the batch. Two confirmed requests from the same non-buyer and one pending request count as one. A refund reopens the run and hides the proof. When that requester buys the last unit, requests fall to zero and the original sell-out duration stands.

T-127. Under the illustrative terms in K-27, 25 redeemed orders leave $30.50 before other costs. A different run with zero redemptions shows N/A for creator cost per redemption. With immature repeat data or no founder decision, neither run authorizes expansion or a bonus.

T-89. Given a creator opens their own link and types another person's number into a form in that browser, then no visit is linked to that person and a later purchase by them elsewhere is not credited to the creator.

T-90. Given two live drops in one area, then their sharing keywords differ.

T-91. Given a payout that failed with no money moved, then its earnings return to payable only after reconciliation, and the next payout pays them once.

T-92. Given a new run is scheduled for a tagged drop, then each tagged creator receives one text saying what changed.

T-106. Given a Frisco creator qualified visit, switching to Prosper, McKinney, a different cuisine and an untagged drop within approved DFW preserves credit without resetting the clock. Switching to Austin does not permit commission unless Austin was approved at click and hold; purchasing remains available. No older fallback.

T-107. Given a qualified visit, a terminal nonpaid hold permits reuse only while latest and unexpired. A retry reuses its claim. Two concurrent holds cannot reserve the same visit, and payment notice retries consume it once; after first accepted paid purchase the direct second purchase has no commission, even if the first is refunded. A separately qualified fresh referral on a different run may earn.

T-108. Given multiple simultaneous/split claims by a customer on one run via different creators, including multiple quantities, the immutable first eligible payment earns once. Across runs a new customer acquisition premium can be selected only once; uncertain identity, self-referrals and duplicate activity are held/voided under A-11–A-14 and never gain another buyer's history.

T-109. Given a low-price run with negative projected contribution under the new-customer rate, launch approval requires the founder's recorded override. Published fee policy is visible before creator tagging; changes do not alter a reserved/paid claim or prior earning. Customer total and restaurant payout unchanged.

T-110. Given two or three approved creators on the pilot, a 10 to 20 second social clip with approved truthful food/portion and disclosure can be shared with the tracked link; its separate website loop remains 6 to 10 seconds and is approved. Pending creators earn nothing; pending assets are not shown and an existing approved link can use restaurant fallback media under K-10. Advanced controls remain hidden and both publication approvals and live-payment gates hold.

T-111. Given redeemed, pending, unused, refunded, held, already-paid and void earnings, the weekly manual payout statement contains only eligible reconciled payable amounts once, records authorized transfer evidence, and cannot resend on retry; subsequent clawbacks are negative adjustments, not overwritten history.

T-112. Given recorded eligible and expired visits, Gravity reports click-to-hold timing and shadow windows from 1h to 7d separately, first-time vs repeat, redeemed and 30-day repeat outcomes; only the 24h paid policy determines the actual ledger. No retroactive payouts, private customer data or claims of incrementality from clicks alone.

Later phases. These apply when the feature in section 15 is built.

AI discovery tests for the later phase (#376)

T-118. A restaurant approves 25 trays at $20 with no minimum. With founder authorization, a single paid claim stands even if no one else buys. Changing the price or permitted channel removes the offer from assistant results until both parties reconfirm.

T-119. With discovery off, even an approved run returns no offer. When enabled for an authorized channel, a 25-unit live run with 18 paid and 2 held returns 5 available, current public terms, local deadlines, time checked and the permanent link. A fixture or missing approval returns nothing.

T-120. A saved result opens after a pause, sell-out, cutoff or cancellation. Its link still resolves under §3, but the unavailable run cannot accept a new hold. If the link now shows a later run, the customer must confirm its current terms before checkout.

T-121. Reading an offer repeatedly changes no inventory. An assistant referral and a direct buyer then request the last unit together. At most one hold succeeds. A buyer already at the phone limit is refused across channels.

T-122. A customer with eligible creator credit returns through an assistant and redeems one paid order. Reporting shows one order and one redemption. The creator rules apply once. The referral grants no additional payout or marketing consent.

Other later-phase tests

T-93. Filter mode: given 13 restaurants (5 Indian, 4 Mexican, 2 pizza, 1 BBQ, 1 dim sum that is sold out), then the main feed holds 7 with at most 2 per cuisine.

T-94. Filter mode: when "Indian" is tapped, then the feed holds 5, the word is a white pill reading "Indian 5", other words fade and "All" appears first. When "All" or "Indian" is tapped, then the main feed returns.

T-95. Filter mode: given the customer is on an Indian restaurant in the main feed, when "Indian" is tapped, then the same restaurant stays in view.

T-96. Filter mode: given dim sum is not in the main feed, when "Dim sum" is tapped, then its restaurant is shown.

T-97. Filter mode: given 8 restaurants in 8 cuisines, then the main feed holds 7 and the eighth is reached from its word with a count of 1. A restaurant with two drops counts once.

T-98. Filter mode: given a follower arrived on a creator link and picks a cuisine, then a claim there is credited to that creator.

T-99. Dine-in: given a pass valid Mon to Thu, 5 to 9 PM, when it is scanned on Saturday, then it is refused with the next valid time.

T-100. Transfers: given a used pass, then transfer is unavailable. Given the recipient is at their limit for that run, then it is refused.

Demand and restaurant sharing · #366

T-113. Given a 25-unit batch, 24 paid units and one held, no card exists. Completing the last payment creates one eligible report. Retried notices change no totals. Multi-unit quantities, orders, buyers and ten-minute velocity are distinct.

T-114. A pre-close refund hides the card until resale and preserves the first sell-out duration. A retained post-close refund, cancellation, chargeback or post-opening capacity cut cannot create a marketing achievement.

T-115. For one sold-out run, pending consent, ordinary follows and buyers add zero requests. A confirmed request counts once. STOP or unfollow removes it. Another run does not inherit it. No private details appear on the card.

T-116. A 1080 × 1920 restaurant PNG can be saved on a phone or desktop. Simulated sales are visibly marked. When file sharing is supported it sends only that PNG on a deliberate tap. Cancellation or failure leaves download available.

T-117. The rehearsal remains isolated to staging with live payments disabled. Browser reload preserves the result. No automatic social posts, standings or cross-restaurant comparisons appear.

## 17. Open items for the owner

None of these blocks phase 1. Each has a working value in section 1, so the build proceeds on that value unless the owner changes it.

| Item | Working value | Decide before |
|---|---|---|
| Units per phone | Up to 4, with 1 available per run | Phase 2 |
| Who pays card processing | HelloDrop, from commission | First restaurant agreement |
| Chargebacks | Absorbed by HelloDrop in the pilot | First restaurant agreement |
| Creator fee | $1.50 new / $0.75 returning per eligible redeemed customer/run; margin-checked pilot | Phase 2e |
| Pay creators for returning customers | Yes, fresh qualifying click only; organic repeat excluded | Phase 2e |
| Dine-in passes | Off | After the pickup pilot |
| One restaurant per cuisine | On until filter mode ships | When an area nears 7 restaurants |
| Legal: tax, prepaid pass expiry, refund wording, SMS consent, creator disclosure | Open | Live payments (section 13 gates) |

Restaurant sourcing and commercial terms each need their own short document and are not covered here.

# History (superseded)

Superseded. Do not build from this tab. It is the record of how the requirements developed, across 28 sections and several rounds of amendments that conflict with each other in places. The "Build spec v9" tab is the only source of truth.

# HelloDrop drop screen and creator program requirements

Dec 15, 2026 · @Kumar

## 1. Purpose, scope and build order

This document specifies two things for HelloDrop: the customer drop screen, and the creator (influencer) program that sends customers to it. It is written so a coding agent can build from it without the conversation that produced it.

The drop is the product. Every drop uses one fixed template. A customer sees one drop per screen, swipes sideways to other restaurants in the same area, swipes up for details, and claims with one button.

Build in this order. Each phase is usable alone, so stop at any phase boundary and still have a working product.

Phase

What it delivers

Sections

P0

Drop and run data model, drop screen with swipe, menu, details sheet, states

4, 5, 6, 12, 13

P1

Claim, payment, pass, redemption hook, reminders and next-drop list

7, 8

P2

Creator accounts, Get my link, creator links and pages, attribution stamped on claims

9, 10

P3

Earnings ledger, creator dashboard numbers, payouts

11

P4

Creator head-start texts, trusted tier, leaderboard, directory polish

9

P0 and P1 are the realistic target for one evening. P2 records attribution before anyone is paid, so it is safe to ship ahead of P3. Pay the first creators by hand from the earnings ledger.

Requirement ids (for example DS-12, CR-4) are stable. Use them in commit messages and tests.

## 2. Decisions already agreed

These are settled. Do not redesign them.

Product rules

The customer never pays a fee. The price shown is the whole price. No service fee, no tip screen, no paid membership.

No upsells and no low-quality drops. HelloDrop approves every drop and every video.

A drop is a limited batch. A customer either claims it or does not. Claims close at a cutoff time or when the batch is gone, whichever comes first.

Early batches are small (10 to 15). Scarcity must be real: no fake counts, no fake timers.

Two formats exist: dine-in pass and pickup.

Everyone who misses a drop is asked for a phone number so they hear about the next one.

Screen rules

The drop fills the whole screen. One restaurant per screen.

Sideways swipe changes restaurant. Upward swipe opens details.

The face of a drop shows only: restaurant name, drop name, price, one status fact, one button, one quiet line with when and where.

A restaurant with two drops shows a two-option switch inside its own screen. It never takes two positions in the swipe.

A food menu at the top (Tacos, Indian, Pizza, Dim sum) jumps between restaurants.

Order is by rule, never paid: closing soonest first, then opening soonest, then sold out.

Every drop has its own permanent link.

Creator rules

Tags are per drop, not per restaurant. A creator tags a drop by tapping Get my link.

Credit rule (Option B): a creator is paid for any claim made by a customer they brought, whichever drop that customer claims.

Credit lasts 7 days from the link open.

A creator's credit is protected for 24 hours. After that, the most recent creator link wins.

Earnings become payable when the pass is used, not when it is claimed.

A creator earns nothing on their own claims.

One published rate for all creators. It is funded from the sale at the restaurant that received the claim, by default out of HelloDrop's commission (section 11). The customer never pays it.

The number of creators on a drop is capped by batch size.

A creator link is permanent. It survives every repeat of the drop.

Creator videos never state the price.

## 3. Assumptions and open decisions

Assumptions for the builder

The existing HelloDrop repository is the base. Reuse its tables, auth, payment and redemption code where they exist. Names in this document are logical: map them to what the repo already has before creating anything new.

Examples assume a Postgres database, a server-rendered web app, Stripe for payments and an SMS provider. Nothing here depends on a specific framework.

The product is a mobile web page. There is no native app.

All times are stored in UTC and shown in the restaurant's local time zone.

Money is stored as integer cents.

Open decisions. Each has a default so the build is not blocked. Keep every one of these as a named configuration value, not a literal in code.

Decision

Default to build with

Config key

Creator fee per used pass

150 cents flat

CREATOR_FEE_CENTS

Flat fee per approved first video

0 (paid by hand for now)

CREATOR_VIDEO_FEE_CENTS

Credit window

7 days

ATTRIBUTION_DAYS

Protection window for the first creator

24 hours

ATTRIBUTION_PROTECT_HOURS

Creator cap per run

1 per 10 passes, minimum 1

CREATORS_PER_10_PASSES

Max restaurants in one area's swipe

7

MAX_RESTAURANTS_PER_AREA

Max live drops per restaurant

2

MAX_DROPS_PER_RESTAURANT

Passes per phone number per run

1

MAX_CLAIMS_PER_PHONE

Price change that needs creator confirmation

more than 20% up

PRICE_JUMP_CONFIRM_PCT

Video length

6 to 10 seconds

VIDEO_MIN_S, VIDEO_MAX_S

Payout schedule

weekly, Monday

PAYOUT_WEEKDAY

Pass expiry rules

none shown until the Texas position is checked

n/a

Not yet confirmed by a lawyer. Prepaid passes that expire, SMS consent wording, and creator disclosure wording all have legal rules. Build the fields and the hooks; treat the exact wording as editable copy.

## 4. Links and routing

Every route below renders the same feed component. The route only decides which restaurants are in the feed, which drop is first, whose video plays and whether a creator is credited.

Id

Route

Feed contents

First drop

Credit

RT-1

/

Area chosen by RT-8

By order rule

None

RT-2

/{area}

All restaurants in the area

By order rule

None

RT-3

/{area}/{restaurant}/{drop}

All restaurants in the area

That drop

None

RT-4

/@{handle}/{drop}

All restaurants in the drop's area

That drop, creator's video

That creator

RT-5

/@{handle}

Only drops the creator has tagged

By order rule, creator's videos

That creator

RT-6

/{area}/creators

Directory, not a feed

n/a

None

RT-7

/creator

Creator dashboard, signed in

n/a

n/a

Rules

RT-8. With no area in the address, pick the area from the customer's last visit, then from the device location if already granted, then the default area. Never show a location permission prompt on first load.

RT-9. Slugs are lowercase letters, digits and hyphens. The drop slug is unique across all of HelloDrop, so a creator link is never ambiguous. If a new drop's slug is taken, append the restaurant slug. The handle is unique across HelloDrop, 3 to 24 characters, letters, digits and underscore.

RT-10. A drop link never contains a date or a run id. It always resolves to the drop's current run (section 12).

RT-11. Swiping updates the address to the drop in view without adding history entries, so Share always copies the right link. On a creator route the address keeps the creator form only for drops that creator has tagged (RT-18); for those it keeps the @{handle} prefix.

RT-12. RT-4 is valid only when a creator_drops row exists for the pair and the creator is active. If not, redirect to RT-3 for that drop and credit nobody.

RT-13. A retired drop redirects to the same restaurant's current drop. If the restaurant has none, redirect to /{area}. Never show an error page for an old link.

RT-14. An unknown handle redirects to /.

RT-15. Every drop link has a preview image, title and description for messaging apps: the drop's poster frame, "{Drop name} at {Restaurant}", and "${price}. Limited batch." A creator link adds "HelloDrop partner" to the description.

## 5. Data model

A drop is the permanent offer. A run is one dated batch of it. Creators attach to drops. Claims attach to runs. Every table has id (uuid), created_at and updated_at.

areas

slug (unique), name, time_zone, is_default

restaurants

area_id, slug (unique within area), name, address, lat, lng

cuisine_label: the menu word, for example "Indian". One or two words.

status: draft, active, paused

accepts_creator_claims: boolean, must be true to go active

drops (permanent)

restaurant_id, slug (unique across HelloDrop)

dish_key: a stable identifier of the dish. A different dish is a new drop.

status: draft, active, retired

redirect_drop_id: where a retired drop sends its links, nullable

drop_runs (one per batch)

drop_id, run_number (1, 2, 3 within the drop)

name (max 4 words, max 28 characters), short_name (max 10 characters, used in the two-drop switch)

description (max 120 characters), rule_line (max 90 characters)

price_cents (whole dollars only), quantity, claimed_count

format: dine_in or pickup

opens_at, closes_at

use_window_text (for example "Mon-Thu, Jan 4-14" or "Thu, 5-8 PM"), use_starts_at, use_ends_at

video_url, poster_url (the restaurant's own video)

status: scheduled, live, sold_out, closed, cancelled

sold_out_at, nullable

Constraint: at most one run per drop with status scheduled or live.

Constraint: claimed_count never exceeds quantity. Enforce in the database, not only in code.

customers

phone (unique, E.164), sms_consent_at, area_id

claims

run_id, customer_id, price_cents

status: pending_payment, paid, used, refunded, expired

pass_code (unique, 6 to 8 characters, no ambiguous letters), used_at

payment_ref

attributed_creator_id, visit_id, attribution_source (cookie, phone, none). Written once at creation and never updated.

Constraint: unique on (run_id, customer_id) while MAX_CLAIMS_PER_PHONE is 1.

notify_requests (reminders and next-drop list)

customer_id, drop_id, kind (remind_open, next_run), sent_at

Unique on (customer_id, drop_id, kind).

creators

handle (unique), display_name, phone (unique), area_id

instagram_handle, tiktok_handle, avatar_url

status: pending, active, suspended

tier: standard, trusted

payout_account_ref, nullable

creator_drops (the tag)

creator_id, drop_id, unique on the pair

video_url, poster_url

video_status: none, pending, approved, rejected

price_confirm_needed: boolean (section 12)

status: active, removed

visits

visitor_id (uuid from a first-party cookie), creator_id, landed_drop_id, customer_id (nullable, filled once the phone is known), user_agent, created_at

creator_earnings

claim_id (unique), creator_id, restaurant_id, amount_cents

status: pending, payable, paid, void

void_reason, payable_at, payout_id

payouts

creator_id, period_start, period_end, amount_cents, transfer_ref, status

Access rules

DM-1. A creator can read only their own creator_drops, visits, creator_earnings and payouts.

DM-2. A creator never sees a customer's phone number or name. Dashboard figures are counts and sums only.

DM-3. Public reads are limited to active areas, active restaurants, active drops, their current run, and approved creator videos.

## 6. Drop screen

The reference for look and behaviour is the mockup titled "HelloDrop full-screen drop mockup". Where this text and the mockup differ, this text wins.

Layout

DS-1. The screen is one phone-height view with no vertical page scroll. On wide screens the feed is a centred column, 430 px at most, on a black background.

DS-2. Each restaurant is one full-height slide. Slides sit in a horizontal row that snaps one slide at a time.

DS-3. The video fills the slide edge to edge. A dark fade covers the lower 60% so white text stays readable on any video.

DS-4. Fixed over the feed at the top, and not moving with the swipe: a thin loop-progress line, the HelloDrop wordmark, a round "?" button, and the food menu.

The face of a drop, bottom of the slide, in this order:

DS-5. Restaurant name. 15 px, 72% white.

DS-6. The two-drop switch, only when the restaurant has two live or scheduled drops: two pills using short_name. The selected pill is white.

DS-7. Drop name. 36 px, extra bold, at most two lines.

DS-8. Facts line: price in whole dollars, then one status fact (DS-10). 20 px.

DS-9. One button, full width, 56 px tall, white with dark text (DS-11).

DS-10. Status fact by state.

Run state

Status fact

Example

live, closes in more than 24 hours

{remaining} left

6 left

live, closes within 24 hours

{remaining} left · closes in {h}h {mm}m updating each minute

6 left · closes in 3h 12m

scheduled

Opens {day} {time}

Opens Fri 10 AM

sold_out

Sold out in {duration} from opens_at to sold_out_at

Sold out in 3 hours

closed with passes unclaimed

Closed

Closed

DS-11. Button label by state.

Situation

Label

Action

live, customer has not claimed

Claim

Open the checkout sheet (sections 7 and 18). The label carries the price: "Claim for $25"

live, this customer already claimed

Show my pass

Open the pass

scheduled

Remind me

Phone sheet (section 8)

sold_out or closed

Tell me next time

Phone sheet (section 8)

reminder or next-time already saved

You're on the list

None, shown dimmed

DS-12. Under the button: a small upward arrow that bobs gently, and one quiet line, {use_window_text} · {area name} · {n} min away. Leave out the distance when location is unknown. Tapping this line opens details.

DS-13. Nothing else appears on the face. No badges, no creator name, no activity line, no fine print, no arrows, no position counter.

Food menu

DS-14. One text item per restaurant in the feed, showing cuisine_label, in feed order. The item for the slide in view is white, bold and underlined. The others are 72% white.

DS-15. Tapping an item scrolls to that restaurant. The menu scrolls sideways when it does not fit and keeps the active item in view.

DS-16. Two restaurants in one area must not share a cuisine_label. Enforce when a restaurant is activated, and only while ONE_RESTAURANT_PER_CUISINE is on (default on). When it is off, the menu shows each cuisine once and tapping it jumps to the first restaurant of that cuisine.

Order of restaurants

DS-17. Rank each restaurant by its best drop: live drops by closes_at ascending, then scheduled drops by opens_at ascending, then sold out or closed by most recent sold_out_at.

DS-18. Ties are broken by a daily rotating seed, so no restaurant is always first.

DS-19. No field, flag or payment can move a restaurant up. There is no "featured" slot.

DS-20. A restaurant with no live, scheduled or sold-out run in the last 14 days is not in the feed.

DS-21. A direct drop link (RT-3, RT-4) puts that restaurant first. The rest follow in normal order.

DS-22. Show at most MAX_RESTAURANTS_PER_AREA restaurants.

Two drops at one restaurant

DS-23. The switch changes the drop name, facts, button, quiet line, details and video together.

DS-24. The drop shown first is the one named in the link, otherwise the restaurant's best-ranked drop.

DS-25. A restaurant may have at most MAX_DROPS_PER_RESTAURANT drops with a live or scheduled run.

Gestures

DS-26. Swipe left or right: next or previous restaurant.

DS-27. Swipe up anywhere on a slide (more vertical than horizontal, at least 50 px): open details.

DS-28. Swipe down on a sheet when it is scrolled to its top, or tap its handle, or tap outside it: close.

DS-29. Keyboard: left and right arrows change restaurant, up arrow opens details, Escape closes a sheet.

DS-30. On a customer's first ever visit, nudge the feed 64 px sideways and back once, about one second after load. Never again for that browser. Skip when reduced motion is on.

Video

DS-31. Only the slide in view plays. All others are paused and show their poster.

DS-32. Videos autoplay muted, loop, and play inline. Tapping the video toggles sound for that drop. Sound resets to muted on swipe.

DS-33. The poster image shows first and stays if the video cannot play (Low Power Mode, slow network, reduced motion). The screen must be complete with the poster alone.

DS-34. Preload the poster of the next slide. Do not preload its video until the swipe starts.

DS-35. The progress line at the top restarts when the slide changes and tracks the current video's position.

DS-36. Video choice: on a creator route, that creator's approved video for the drop; otherwise the run's own video. If the creator has no approved video, use the run's.

DS-37. A sold-out or closed drop shows its video in greyscale, dimmed, and paused.

Details sheet

DS-38. Slides up from the bottom over the feed. Contents, top to bottom: drop name; description; rows for Where (restaurant, area, distance), How (Dine-in pass or Pickup), When (use_window_text), Price ("$24 total. No fees."); the rule line; a "Shared by" row (CR-17) when creators are tagged; a Share button; and the same main button as the face.

DS-39. Share uses the device share sheet with the link for the current route, keeping any @{handle}.

The "?" sheet

DS-40. Holds everything that is not about a single drop: how drops work in three lines, the general text-alert signup (section 8), a link for restaurants, a link for creators, terms and privacy.

## 7. Claim, payment and pass

A claim takes two taps: Claim, then confirm payment. The customer types nothing when a phone wallet is available.

Claim

CL-1. The customer taps Claim. A sheet shows the drop name, "${price} total. No fees.", the restaurant, format and when.

CL-2. The sheet offers the phone's wallet payment (Apple Pay or Google Pay) as the main button, labelled "Pay ${price}". Request the customer's phone number through the wallet so no form is needed.

CL-3. When no wallet is available, show a card form plus one mobile number field. This is the only case with typing.

CL-4. On payment success the server, in one transaction: finds or creates the customer by phone, checks CL-6 to CL-9, increments claimed_count, creates the claim as paid with its pass code, stamps attribution (section 10), and creates the pending earning if a creator is credited.

CL-5. The pass appears immediately, and the same pass is sent by text.

Guards

CL-6. A claim is refused when the run is not live, closes_at has passed, or no passes remain. The message is "This drop just sold out" or "This drop has closed", with the Tell me next time action.

CL-7. Two customers must never get the last pass. Reserve the pass with an atomic database update before charging. Release it if payment fails or is abandoned after 5 minutes. The full lifecycle is in CL-21 to CL-26.

CL-8. One pass per phone number per run. A second attempt from the browser that made the claim shows the existing pass. From any other browser it re-sends the pass link by text to that number and shows nothing on screen, so knowing a phone number never reveals a pass.

CL-9. The amount charged always equals price_cents. No fee line exists anywhere in the flow.

CL-10. When claimed_count reaches quantity through paid claims alone (CL-38), set the run to sold_out and record sold_out_at in the same transaction.

CL-11. Payment webhooks are idempotent. A repeated event never creates a second claim or earning.

Pass

CL-12. The pass shows: restaurant, drop name, format, when, a scannable code and the pass code in text. It is a dark ticket, as in the mockup.

CL-13. Buttons: Add to Wallet, Add to Calendar, and "Tell a friend I got one", which opens the share sheet with the drop's plain link (RT-3).

CL-14. The pass has its own address the customer can reopen from the text message. Opening it does not require a login, only the unguessable address.

CL-15. A customer can send a pass to a friend: enter the friend's mobile number, the pass moves to that number, and the old link stops working. A pass can be transferred once.

Redemption

CL-16. The restaurant scans the code or types the pass code on the existing cashier page. A cashier session can redeem only passes for its own restaurant, and only inside the run's use window. A valid pass moves the claim to used and records used_at.

CL-17. A used, refunded or expired pass is refused with the reason and the time it was used.

CL-18. Marking a claim used triggers the earning to become payable (section 11).

Refunds and no-shows

CL-19. No-shows are not refunded. This is stated in the rule line and in the pay sheet.

CL-20. If the restaurant cancels a run, every paid claim is refunded in full and each customer gets a text. Related earnings are voided.

## 8. Reminders, the next-drop list and phone capture

The phone list is the main asset. Every state of a drop has a way to join it, and each asks for one field only.

PH-1. "Remind me" (scheduled run) and "Tell me next time" (sold out or closed) open the same sheet: a title, one mobile number field, the consent line, and one button.

PH-2. A customer whose phone is already known on this browser is not asked again. The request saves with one tap.

PH-3. Saving creates a notify_requests row and, after consent, sets sms_consent_at. The button then reads "You're on the list".

PH-4. Remind me sends one text when that run goes live.

PH-5. Tell me next time sends one text when the drop's next run goes live. Early access before the public opening is not part of this build.

PH-6. The general signup in the "?" sheet adds the customer to their area's list. They get one text per new drop in that area, at most 3 per week.

PH-7. Every text names HelloDrop, carries the drop link, and ends with "Reply STOP to opt out". STOP removes consent at once and is honoured across all lists.

PH-8. The consent line sits directly above the button in every sheet that collects a number. Its wording is stored as editable copy.

PH-9. Phone numbers are validated as US mobile numbers and stored in E.164 form. An invalid number shows "Enter a 10-digit mobile number" under the field.

PH-10. If a creator link brought this visitor, saving a phone number also links the visit to the customer (AT-6).

PH-11. Do not show any notice that texting is "not live yet". The SMS provider must be connected before launch. If it is unavailable, still save the consented request, but the confirmation must not promise a text: show "Saved" only.

## 9. Creators

A creator is an influencer with a HelloDrop account. They tag drops, share permanent links, and are paid for customers they bring.

Worked example (used again in section 15)

Four drops are live in one area. Three creators have tagged them.

Drop

Tagged creators

Taco Family Box

marco, dev

Thali for Two

priya

Two Pies + Knots

dev

Dim Sum Night

priya, marco

That is six tags, so six creator links exist, for example /@marco/taco-family-box. Marco's page /@marco shows two drops. The plain area link shows all four and credits nobody.

Account

CR-1. Sign-up asks for: mobile number (verified by a text code), handle, display name, Instagram or TikTok handle, and area.

CR-2. A new creator is pending until HelloDrop approves them. Pending creators can browse drops but cannot get links.

CR-3. Handles are unique and cannot be changed after approval, because links depend on them.

CR-4. A suspended creator's links redirect to the plain drop link and earn nothing.

Tagging a drop ("Get my link")

CR-5. The dashboard lists every active drop in the creator's area with its current run state, price and pass count.

CR-6. Tapping Get my link creates the creator_drops row and shows the link with a Copy button. This tap is the tag. No one maps creators to drops by hand.

CR-7. The cap: a drop accepts at most ceil(quantity / 10) * CREATORS_PER_10_PASSES active tags, minimum 1, based on the current or next run. When full, the button reads "Full for this run" and offers "Tell me when a spot opens".

CR-8. A creator can remove a tag. Their link then redirects to the plain drop link. Earnings already recorded stay.

CR-9. A creator cannot tag a drop at a restaurant they own or work at. Collect this as a declaration at sign-up and enforce on request.

Video

CR-10. A creator may upload one video per tagged drop: vertical, 6 to 10 seconds, at most 30 MB before processing. The server makes a compressed version of about 1 MB and a poster image.

CR-11. Guidelines shown at upload: one dish, no text or logos burned into the video, no spoken or written price, filmed at the restaurant.

CR-12. Videos from standard creators are pending until HelloDrop approves them. The trusted tier is switched off for launch: every creator video is approved by hand for at least the first 100 drops.

CR-13. A rejected video carries a one-line reason the creator can see.

CR-14. A video is approved once per drop. It stays approved across runs unless section 12 requires reconfirmation.

Creator page

CR-15. /@{handle} is the standard feed limited to the creator's tagged drops, in the standard order, playing the creator's videos. It is the creator's link-in-bio and needs no upkeep.

CR-16. When the creator has no tagged drop with a current run, the page shows the full area feed and still credits the creator.

Creators shown to customers

CR-17. The details sheet has a "Shared by" row: avatars and handles of creators with an active tag and an approved video for that drop, at most 5, ordered by most recent approved video. Tapping one opens their page.

CR-18. Creator names never appear on the face of a drop.

CR-19. /{area}/creators lists active creators in the area with avatar, handle, social link and number of tagged drops.

Dashboard

CR-20. Per tagged drop: link opens, claims, passes used, earnings pending, payable and paid.

CR-21. Totals for this week, this month and all time.

CR-22. After a run sells out, a shareable card: "{Drop} sold out in {duration}. {n} claims from your link."

CR-23. Figures refresh within 5 minutes of the underlying event.

Messages to creators (P4)

CR-24. A text 24 to 48 hours before a run opens for every creator tagged on that drop, with the open time.

CR-25. A text when a new drop becomes available to tag in their area.

CR-26. A text when a run's details change (section 12).

CR-27. A monthly leaderboard per area by new paying customers who used their pass, not by raw pass count.

Disclosure

CR-28. Creator link previews include "HelloDrop partner" (RT-15).

CR-29. The Copy link screen reminds the creator to mark the post as a paid partnership. The reminder text is editable copy.

## 10. Attribution

Attribution answers one question at the moment of payment: which creator, if any, brought this customer. The answer is written onto the claim once and never changed.

Recording a visit

AT-1. When RT-4 or RT-5 is opened, the server sets a first-party, HTTP-only cookie hd_ref holding creator_id, visit_id and set_at, with a life of ATTRIBUTION_DAYS. Set it from the server response, not from page script.

AT-2. The server also sets a long-lived hd_vid cookie with a random visitor id if none exists, and writes a visits row.

AT-3. The creator id is also kept in page state for the session and sent with the claim request, as a backup when the cookie is blocked.

Which creator holds the credit

AT-4. If no hd_ref exists, the new creator takes the credit.

AT-5. If hd_ref exists for a different creator and was set less than ATTRIBUTION_PROTECT_HOURS ago, keep the existing creator. Record the new visit but do not change the cookie.

AT-5a. If hd_ref exists for a different creator and is older than the protection window, the new creator replaces it. This is "last link wins".

AT-5b. Reopening the same creator's link refreshes set_at only after the protection window has passed, so a creator cannot extend their own protection.

Following the customer across browsers

AT-6. When a visitor's phone becomes known (claim, reminder, next-time request, alert signup), set visits.customer_id on their visits from this browser.

AT-7. At claim time the server resolves the credited creator in this order: the valid hd_ref cookie; the creator id sent from page state, if it matches a visit for this visitor; the most recent qualifying visit linked to this customer's phone under AT-4 to AT-5b. First match wins, except that when the customer's phone is verified, AT-21 decides.

AT-8. A match is valid only if the visit or cookie is within ATTRIBUTION_DAYS of the claim.

Stamping the claim

AT-9. On payment success, write attributed_creator_id, visit_id and attribution_source on the claim in the same transaction that creates it. These fields are write-once.

AT-10. Credit applies to any drop in any area the customer claims in that window, not only the drop the creator linked (Option B).

AT-11. Copy the creator id into the payment record's metadata for audit.

AT-12. A claim with no valid match has null attribution and creates no earning.

Exclusions

AT-13. If the claiming customer's phone equals the credited creator's phone, the claim is stamped but its earning is created as void with reason self_claim.

AT-14. A suspended or pending creator is never credited.

AT-15. A transferred pass (CL-15) keeps the attribution of the original claim.

AT-16. The creator's own account never shows which customer claimed. It shows counts only (DM-2).

Known gap

AT-17. A follower who opens a creator link inside one app's browser and later claims in another browser, without ever giving a phone number in the first, is not attributed. Tell creators this in the dashboard help text.

## 11. Earnings and payouts

An earning is one row per attributed claim. It moves through four states and is paid only after the pass is used.

Event

Earning status

Attributed claim is paid

pending

Pass is marked used

payable

Included in a completed payout

paid

Refund, run cancelled, self-claim, creator suspended before payout

void

EA-1. amount_cents is CREATOR_FEE_CENTS at the time of the claim. Later changes to the rate do not alter existing earnings.

EA-2. claim_id is unique in creator_earnings. A retried webhook or job never creates a second row.

EA-3. A pending earning whose pass is never used by use_ends_at plus 24 hours becomes void with reason not_used.

EA-4. A void earning is never reopened. A correction is a row in a separate earning_adjustments table with a note, so the one-earning-per-claim rule is untouched.

EA-5. The creator fee is paid out of HelloDrop's own commission on that sale (CREATOR_FEE_SOURCE = commission, the default). It becomes an extra charge to the restaurant only if that setting is changed to restaurant. The customer's price is unchanged. The restaurant's statement shows a line per run: passes sold, passes brought by creators, creator fees.

EA-6. A weekly job on PAYOUT_WEEKDAY sums each creator's payable earnings, creates a payouts row, sends the transfer, and marks the earnings paid when the transfer succeeds. A failed transfer leaves earnings payable and flags the payout for review.

EA-7. A creator with no payout account keeps accruing payable earnings. The dashboard shows "Add payout details to get paid".

EA-8. Until payouts are automated (P3), an admin screen lists payable totals per creator with a "Mark paid" action that records a manual transfer reference.

EA-9. Every change of earning status writes an audit row: who or what changed it, when, and why.

## 12. Repeating drops

A drop's link is permanent. Repeating a drop means adding a run, never creating a new drop, so every link and every approved creator video keeps working.

What a link shows

RP-1. A drop link resolves to the drop's current run, chosen in this order: the live run; else the scheduled run; else the most recent sold-out or closed run.

RP-2. With a live run the customer can claim. With a scheduled run they see "Opens {day} {time}" and Remind me. With only a past run they see "Sold out in {duration}" or "Closed" and Tell me next time.

RP-3. A drop that has never had a run is not public.

What can change between runs

Field

Can change on a new run

Notes

Price

Yes

RP-6 applies

Quantity

Yes

Recalculates the creator cap (CR-7)

Open, close and use times

Yes

Name, short name, description, rule line

Yes

Same dish only

Format (dine-in or pickup)

Yes

Restaurant's own video and poster

Yes

Dish

No

A different dish is a new drop with a new slug

Restaurant

No

RP-4. A new run starts as a copy of the previous run's fields, so a straight repeat needs only new dates.

RP-5. Fields of a live run cannot be edited, except to cancel the run or reduce quantity to no less than claimed_count.

Effect on creators

RP-6. When a new run's price is more than PRICE_JUMP_CONFIRM_PCT above the previous run's, set price_confirm_needed on every tag for that drop. Until the creator confirms, their link still works and still earns, but their video is replaced by the restaurant's.

RP-7. When a new run is scheduled, each tagged creator gets one text with what changed, for example "Thali for Two is back Friday at $26, up from $24".

RP-8. Tags carry over to every run. If a smaller batch lowers the cap below the number of existing tags, existing tags stay and no new ones are accepted.

RP-9. Creator earnings are per claim, so each run earns again on the same link with no action from the creator.

Retiring a drop

RP-10. Retiring sets the drop to retired and requires choosing redirect_drop_id or accepting the default redirect (RT-13).

RP-11. Tags on a retired drop become removed. Creators are told once, with the link to the replacement drop if there is one.

## 13. The drop template and admin inputs

Every drop is the same template. A restaurant or admin fills in fields and cannot change layout, colours, order or emphasis. This is what keeps one restaurant from out-shouting another.

Fields to create a run

Field

Rule

Name

Required. At most 4 words and 28 characters. No price, no exclamation marks, not all capitals

Short name

Required when the restaurant has two drops. At most 10 characters

Description

Required. At most 120 characters. One sentence on what you get

Price

Required. Whole dollars, 5 to 200

Quantity

Required. 5 to 500

Format

Dine-in pass or Pickup

Opens at

Required. In the future

Closes at

Required. After Opens at, and at least the run's preparation lead time before the use window starts (CL-27)

Use window

Required. Start and end, plus the display text

Rule line

Chosen from a fixed list per format, not free text

Video

Required to go live. Vertical, 6 to 10 seconds

Poster

Generated from the video's first frame; can be replaced

TP-1. Rule line options for pickup: "Pay now. Pick up at the restaurant." For dine-in: "One pass per phone number. You can send your pass to a friend."

TP-2. A run cannot be scheduled until HelloDrop approves its video and copy. Approval also covers taste, portion, value for the price, the kitchen's capacity for the batch, and the restaurant's record of honouring passes. Approval is recorded with who and when.

TP-3. Validation errors name the field and the rule, for example "Name is 31 characters. The limit is 28."

TP-4. Restaurant fields: name, address, area, cuisine label (unique in the area, DS-16), and the accepts_creator_claims agreement, which is required.

Admin screens (plain tables and forms are enough)

AD-1. Restaurants: create, edit, activate, pause.

AD-2. Drops and runs: create a drop, add a run (prefilled per RP-4), approve, cancel, retire.

AD-3. Creators: approve, suspend, set tier.

AD-4. Videos: queue of pending creator videos with approve and reject-with-reason.

AD-5. Claims: search by phone or pass code, view status, refund.

AD-6. Earnings: payable totals per creator, mark paid, void with reason.

AD-7. A run page showing: claims over time, share of claims with a creator, passes used, and time to sell out.

## 14. Non-functional requirements

Speed

NF-1. On a mid-range phone on 4G, the first drop's poster, name, price and button are visible within 2 seconds.

NF-2. The first drop's content is in the server response. The screen must be readable before any script runs.

NF-3. Processed videos are about 1 MB each. Posters are under 150 KB.

NF-4. Swiping never waits on the network: the next slide's text and poster are already loaded.

Correctness under load

NF-5. Remaining count shown to a customer is at most 30 seconds stale and is rechecked on the server at claim.

NF-6. Overselling is impossible (CL-7), verified by a test that fires 50 concurrent claims at a run with 5 passes left.

NF-7. Scheduled jobs (run opens, run closes, reminders, earnings void, payouts) are idempotent and safe to run twice.

Accessibility

NF-8. Every control is reachable by keyboard and has a visible focus ring and a spoken label.

NF-9. White text on video keeps a contrast of at least 4.5 to 1 through the dark fade.

NF-10. With reduced motion on: no autoplay, no nudge, no bobbing arrow, sheets appear without sliding.

NF-11. Tap targets are at least 44 by 44 px.

Security and privacy

NF-12. Access rules DM-1 to DM-3 are enforced in the database layer, not only in the interface.

NF-13. Pass addresses and pass codes are unguessable and rate-limited: 5 wrong pass-code attempts per cashier session per minute.

NF-14. Phone verification codes expire in 10 minutes and allow 5 attempts.

NF-15. hd_ref and hd_vid are HTTP-only, Secure, SameSite=Lax cookies.

NF-16. Card data never touches HelloDrop servers. Use the payment provider's hosted fields or wallet sheet.

NF-17. Creators never receive customer phone numbers or names.

Events to record (one table, events: name, visitor id, customer id, drop id, run id, creator id, time)

drop_viewed, drop_swiped, menu_tapped, details_opened, sound_toggled

claim_started, claim_paid, claim_failed, pass_opened, pass_used, pass_transferred

remind_saved, next_time_saved, alerts_joined, share_tapped

creator_link_opened, creator_tag_created, creator_video_uploaded

Numbers to report from day one, per run: time to sell out, share of buyers new to HelloDrop, share of buyers who bought a previous drop, share of claims with a creator, share of passes used.

## 15. Acceptance tests

Each scenario is written to be automated. Seed data is the worked example in section 9: four drops, creators marco, dev and priya, with CREATOR_FEE_CENTS 150, a 7-day window and 24-hour protection.

Drop screen

T-1. Given two live drops closing Wed 9 PM and Thu 8 PM, one scheduled and one sold out, when the area link opens, then the order is: Wed, Thu, scheduled, sold out.

T-2. Given a link to the scheduled drop, when it opens, then that restaurant is first and the others follow in normal order.

T-3. Given a restaurant with two live drops, when the customer taps the second pill, then the name, price, status fact, quiet line, video and details all change, and the feed position does not.

T-4. Given a live run with 6 of 15 left closing in 30 hours, then the fact reads "6 left". Given the same run closing in 3 hours 12 minutes, then it reads "6 left · closes in 3h 12m".

T-5. Given a sold-out run that opened at 10:00 and sold out at 13:05, then the fact reads "Sold out in 3 hours" and the button reads "Tell me next time".

T-6. Given the customer swipes to the next slide, then the previous video pauses and the new one plays muted from its start.

T-7. Given a swipe up of 80 px with 10 px sideways drift, then details open. Given 80 px sideways with 30 px up, then the restaurant changes and details stay closed.

T-8. Given reduced motion is on, then no video autoplays and the screen is complete with posters.

T-9. Given two restaurants in one area, when the second is activated with the same cuisine label, then activation is refused.

Claim and pass

T-10. Given a live run with passes left, when a customer pays, then a claim exists as paid, claimed_count rises by one, and the pass is shown and texted.

T-11. Given 5 passes left, when 50 customers pay at the same moment, then exactly 5 claims are paid, 45 are refused without a charge, and the run is sold out.

T-12. Given a customer who already claimed this run, when they tap the button, then it reads "Show my pass" and no second claim can be made.

T-13. Given a $24 drop, then the amount charged is exactly 2400 cents and no fee line appears on any screen.

T-14. Given a paid pass, when the cashier scans it, then the claim is used. When it is scanned again, then it is refused with the time it was first used.

T-15. Given a run is cancelled, then every paid claim is refunded and every related earning is void.

Reminders

T-16. Given a scheduled run and a saved reminder, when the run goes live, then exactly one text is sent to that number.

T-17. Given a customer replies STOP, then no further texts are sent from any list.

Creator links and attribution

T-18. Given marco is tagged on Taco Family Box, when /@marco/taco-family-box opens, then the taco drop is first, marco's approved video plays, and a visit is recorded for marco.

T-19. Given that visit, when the same follower swipes to Two Pies + Knots (which marco has not tagged) and claims it, then the claim is attributed to marco.

T-20. Given dev is not tagged on Thali for Two, when /@dev/thali-for-two opens, then it redirects to the plain thali link and no visit is credited to dev.

T-21. Given a follower opened marco's link 2 hours ago, when she opens dev's link and claims, then the claim is attributed to marco.

T-22. Given a follower opened marco's link 30 hours ago, when she opens dev's link and claims, then the claim is attributed to dev.

T-23. Given a follower opened marco's link 4 days ago, when she types the home address and claims, then the claim is attributed to marco.

T-24. Given a follower opened marco's link 8 days ago and no other link since, when she claims, then the claim has no attribution and no earning.

T-25. Given a follower opened marco's link in one browser and saved a reminder with her phone number, when she claims 2 days later in a different browser with the same number, then the claim is attributed to marco with source phone.

T-26. Given marco opens his own link and claims with his own number, then the earning is void with reason self_claim.

T-27. Given a claim attributed to marco, when later code paths run (refund, transfer, webhook retry), then attributed_creator_id is unchanged.

T-28. Given /@marco opens, then the feed contains only Taco Family Box and Dim Sum Night.

Tagging and caps

T-29. Given a run of 15 passes and a cap of 1 creator per 10 passes, then the drop accepts 2 tags and the third creator sees "Full for this run".

T-30. Given a pending creator, then Get my link is unavailable.

T-31. Given a standard creator uploads a video, then it is not shown until approved. The same holds for a trusted creator while the trusted tier is off.

Earnings

T-32. Given an attributed paid claim, then a pending earning of 150 cents exists. When the pass is used, then it is payable. When the weekly payout completes, then it is paid.

T-33. Given a pending earning whose pass is unused 24 hours after the use window ends, then it is void with reason not_used.

T-34. Given the payment webhook is delivered twice, then one claim and one earning exist.

T-35. Given a creator signs in, then they can read only their own tags, visits, earnings and payouts, and no customer phone number appears in any response.

Repeats

T-36. Given Thali for Two sold out last week and a new run is scheduled, when priya's old link for it opens, then it shows the new run's price and "Opens {day} {time}".

T-37. Given the new run is priced 25% above the last, then priya's tag needs confirmation, her link still credits her, and the restaurant's video plays until she confirms.

T-38. Given a drop is retired with no replacement, when its old link opens, then the customer lands on the area feed with no error.

## 16. Out of scope for this build

These were discussed and deliberately left out. Do not build them now.

Any charge to the customer beyond the drop price: service fees, memberships, tips.

Add-ons or upsells at checkout.

Paid or sponsored placement in the feed.

Local sponsors funding a drop, group or office orders, and the return-visit offer at pickup. These are planned for after the first drops prove out.

Neighbourhood pickup points and demand pledges.

Customer referral rewards beyond the share button on the pass.

A native app, and any interface for AI agents.

Restaurant self-service. For now an admin enters restaurants, drops and runs.

Scout, Hunter, Gravity and DropLab.

An activity line ("4 claimed in the last hour") and creator names on the face of a drop.

Automatic fraud scoring of creators. Review by hand: watch for creators whose claims arrive within minutes of another creator's link.

Before launch, outside the code

☐ Confirm Texas rules on prepaid passes that expire

☐ Confirm SMS consent wording with the SMS provider's requirements

☐ Confirm creator disclosure wording

☐ Agree the creator fee and who signs the restaurant agreement that includes it

☐ Shoot or approve one real video per launch drop

## 17. Additions from review

These requirements were added after an outside review of sections 1 to 16. Earlier sections have been corrected where they conflicted, so the whole document is consistent.

Do not replace working behaviour silently

RV-1. Before changing anything, the builder lists every place this document differs from the current app and waits for a yes on each. Known differences: dine-in passes, one pass per phone number, whole-dollar prices, and the new routes.

RV-2. Every public link that works today keeps working, including existing /r/{slug} restaurant links. Redirect them to the matching new route.

DropList

DL-1. The phone list is called DropList wherever a customer sees it, with the heart icon used on the current site.

DL-2. The details sheet has a heart button, "Add to DropList", for the restaurant. It works in every run state, including when passes are available.

DL-3. Store follows in droplist_follows: customer_id, restaurant_id, drop_id (nullable), source, created_at. Unique on customer and restaurant.

DL-4. Tell me next time and the details heart create a follow for that restaurant. Remind me covers one run only and creates no follow (DL-9). A claim creates one only when the customer ticks Join DropList at checkout (CL-31).

DL-5. A follower gets one text when a run at that restaurant goes live, never when it is only scheduled, under the consent and STOP rules in section 8.

DL-6. A customer known on this browser is never asked for their number again for any DropList action.

DL-7. Per customer, keep follows and claims as the record of interest. Do not record anything else about behaviour without a privacy review.

Payment and reservation lifecycle

State

Meaning

Counts against quantity

available

No hold

No

reserved

Held for one customer for 5 minutes

Yes

payment_pending

Payment started, result not known

Yes

paid

Pass issued

Yes

failed or expired

Hold released

No

CL-21. A hold is a row with expires_at. claimed_count equals paid claims plus unexpired holds, kept as two separate counters, paid_count and held_count (CL-38). RP-5 quantity reductions use this same number.

CL-22. A job releases expired holds every minute.

CL-23. Payment succeeds after the hold expired: if a pass is still available and the run is live, take it and issue the pass. If not, refund in full in the same handler and text the customer.

CL-24. The run is cancelled or closes while a payment is in flight: refund in full automatically.

CL-25. A duplicate payment event is a no-op.

CL-26. Every 15 minutes a reconciliation job compares successful payments with claims. Any payment with neither a pass nor a refund is refunded and reported to an admin. No customer is ever left charged without a pass or a refund.

Preparation cutoff: sell first, prepare second

CL-27. Each run has prep_lead_minutes, agreed with the restaurant. closes_at must be at least that long before use_starts_at.

CL-28. At closes_at plus 5 minutes every hold has ended. The final count is then confirmed and sent as PS-8 to PS-11 describe.

Economics check

TP-5. The run approval screen shows projected contribution per pass: commission, minus payment processing, minus the creator fee. A run with a negative figure cannot be approved without an override and a note.

TP-6. With a 15% commission, card processing near 2.9% plus 30 cents, and a $1.50 creator fee, a $25 pass leaves about $1.22 and a $15 pass leaves about 1 cent. Drops under about $15 lose money on creator-brought claims.

Creators and attribution

CR-30. Any material change on a new run (format, contents, portion, packaging, sides) returns every creator video for that drop to pending. The restaurant's video plays meanwhile and creator links keep earning. This extends RP-6, which covered price only.

CR-31. The program's public name is a setting, CREATOR_PROGRAM_NAME, so it can read "Tastemakers".

AT-18. Credit comes only from visit records the server wrote. Matching by phone (AT-7) is allowed only for verified numbers, as defined in VF-1.

AT-19. Each earning records is_new_customer: true when this is the customer's first paid claim on HelloDrop. Both kinds are paid by default (CREATOR_PAYS_RETURNING on) and reported separately.

AT-20. An earning is held for manual review when: the claim came within 10 minutes of a different creator's visit; more than 30% of that creator's claims in the last 30 days were refunded or unused; or several claims share one payment card. Held earnings are not paid until an admin releases them.

EA-10. The payout job is unique per creator and period, so a rerun cannot pay twice.

EA-11. A refund or chargeback after an earning was paid creates a negative adjustment, deducted from that creator's next payout.

AD-8. A creator quality view per creator: new paying customers, passes used, DropList joins, 30-day repeat rate of the customers they brought, refund rate, and fees paid.

Release safety

NF-18. Staging and production are fully separate: database, payment keys in test mode on staging, and SMS sending to test numbers only.

NF-19. Existing regression tests pass before any merge, and the tests in section 15 are added to that suite.

NF-20. Every database change is reversible, and the creator program sits behind a feature flag that defaults to off.

NF-21. Follow the release gates already used for HelloDrop.

Settings added

Setting

Default

ONE_RESTAURANT_PER_CUISINE

on

CREATOR_FEE_SOURCE

commission

HELLODROP_COMMISSION_PCT

15

CREATOR_PAYS_RETURNING

on

TRUSTED_TIER_ENABLED

off

CREATOR_PROGRAM_NAME

Creators

RESERVATION_MINUTES

5

Added to the pre-launch list

☐ Confirm the tax treatment of prepaid passes and of creator payments

☐ Decide whether early access for DropList members is built, and only then advertise it

## 18. Checkout and purchase focus

The drop screen has one job, which is to sell the drop. Checkout has two jobs: take the payment, and offer DropList without getting in the way of it.

Drop screen

DS-41. The feed never advances by itself. A video loops in place until the customer swipes, taps the menu or presses an arrow key.

DS-42. The live button reads "Claim for ${price}", for example "Claim for $25".

DS-43. No raw link text is shown to customers anywhere. Sharing is a share icon that opens the device share sheet.

DS-44. The DropList heart is not on the face of a drop. It is in the details sheet (DL-2) and in checkout.

Checkout sheet

CL-30. Checkout is a full-height sheet over the drop, not a separate page. While it is open the feed cannot be swiped, the video is paused and nothing behind it can be tapped. Closing it returns to the same drop.

CL-31. Contents, in this order: drop name; restaurant and when ("Casa Lumbre · Thursday, 5-8 PM"); "Quantity: 1", fixed, with no stepper and no cart; the price as "$25.00"; a Join DropList tick box with the heart and the line "Hear about future Drops. Always free."; the pay button "Pay $25.00".

CL-32. Join DropList is optional, unticked by default, and never required to pay.

CL-33. DropList consent is stored separately from transactional messages. The pass text and any message about this order are sent to every buyer. Marketing texts go only to customers who ticked the box or joined another way, with the time of consent recorded.

CL-34. The wallet path is unchanged: Claim, then one confirm. The tick box sits above the pay button, so there is still no typing.

CL-35. Before payment, a pickup drop's rule line reads "Pay now. Pick up at the restaurant." After payment, the pass reads "Already paid. Show this pass at the counter." Checkout collects no name, so redemption is by scanning the pass or typing its code.

Confirmation

CL-36. When the customer joined, the pass screen shows a filled red heart and "You're on the DropList".

CL-37. When they did not, the pass screen shows an outline heart and "Join DropList" once. Tapping it joins with no further input, since the number is known.

Tests added

T-39. Given a video finishes its loop, then the same drop stays in view.

T-40. Given the checkout sheet is open, when the customer swipes sideways, then the drop behind does not change.

T-41. Given a customer pays without ticking Join DropList, then they receive the pass text, no follow is created and no marketing consent is recorded.

T-42. Given a customer ticks Join DropList and pays, then a follow exists for that restaurant and the pass screen shows the filled heart.

## 19. The three signature interactions in detail

Three parts of the drop screen carry most of the experience: the price and how-many-left line, the two-drop switch, and the small food menu at the top. This section specifies each one fully. It adds to section 6 and does not replace it.

A. Price and how-many-left line

FL-1. The line holds exactly two items on one baseline, 14 px apart: the price, then the status fact.

FL-2. Price is whole dollars with a dollar sign and nothing else: "$32". No cents, no "from", no crossed-out earlier price, no per-person figure. 20 px, bold, white.

FL-3. The status fact is 20 px, regular weight, 72% white. Its wording by state is in DS-10.

FL-4. Remaining equals quantity minus claimed_count, where claimed_count includes unexpired holds (CL-21). It reads "{n} left", including "1 left".

FL-5. The count stays calm. No "only", no "hurry", no exclamation mark, no colour change at low numbers.

FL-6. The face never shows the batch size, a percentage or a progress bar. The batch size may appear in the details sheet as "Batch of 20".

FL-7. The count comes with the page, refreshes every 30 seconds while its slide is in view, and refreshes at once when the customer returns to the tab.

FL-8. When the number changes it ticks to the new value in about 150 ms. With reduced motion it changes without animation.

FL-9. If the last pass goes while the customer is looking, the line becomes "Sold out in {duration}", the button becomes "Tell me next time" and the video turns grey, all without a reload.

FL-10. In the last 24 hours the line adds the countdown (DS-10). Under one hour it reads "closes in 42m". Under one minute it reads "closes in under 1m".

FL-11. The price in the line and the price in the button come from the same value and can never differ.

FL-12. After this customer has claimed, the line still shows what is left for others and the button reads "Show my pass".

B. Two-drop switch

SW-1. The switch appears only when a restaurant has exactly two drops with a current run that belongs in the feed: live, scheduled, or sold out within the last 14 days.

SW-2. It is two pills between the restaurant name and the drop name. Each shows the drop's short_name, at most 10 characters. Pills are 32 px tall with a tap area of at least 44 px, 6 px apart.

SW-3. The selected pill is solid white with dark text. The other has a thin white outline at 35% and white text.

SW-4. Pill order is the restaurant's better-ranked drop first, by the order rule in DS-17. The order does not change during a visit.

SW-5. Tapping a pill changes, together and at once: drop name, price, status fact, button label, the when-and-where line, the details sheet, the video, the share link and the address in the address bar.

SW-6. Tapping a pill does not change: the restaurant in view, the position in the feed, or the top menu.

SW-7. The change has no sideways motion, so it never reads as a swipe to another restaurant. The video cross-fades in about 150 ms. Sound resets to muted.

SW-8. A pill shows no price, count or badge. The state of the other drop is seen by tapping it.

SW-9. The drop shown first is the one named in the link (a creator link to the biryani opens the Indian slide with Biryani selected). With no drop in the link it is the better-ranked one.

SW-10. The choice is remembered per restaurant for the visit, so swiping away and back keeps it.

SW-11. A sideways swipe that starts on the pills still changes restaurant. The pills are buttons, not a scrolling strip.

SW-12. A restaurant with one drop shows no pills and no empty gap. Three or more are not allowed (DS-25).

SW-13. The restaurant counts once in the feed and once in the top menu, however many drops it has.

SW-14. For screen readers the pills are a tab list with the selected state announced. They are reached with the Tab key and switched with Space or Enter, because the arrow keys belong to the feed.

SW-15. Record a drop_switched event with both drop ids.

C. Top food menu

MN-1. The menu is a single row of plain words under the logo, one per restaurant in the feed, in feed order. It has no boxes, icons, counts or dots.

MN-2. Each word is the restaurant's cuisine_label: one or two words, at most 12 characters, sentence case ("Dim sum").

MN-3. Words are 15 px, 18 px apart. The word for the restaurant in view is white, bold, with a 2 px white underline. The others are regular weight at 72% white with no underline.

MN-4. The highlighted word changes when a swipe passes the half-way point, not when it finishes.

MN-5. Tapping a word moves the feed to that restaurant with the same motion as a swipe.

MN-6. When the row is wider than the screen it scrolls sideways with no visible scrollbar, and keeps the highlighted word in view.

MN-7. The menu stays fixed while slides move beneath it, and stays readable over any video by sitting on a soft dark fade at the top of the screen.

MN-8. With one restaurant in the feed the menu is hidden.

MN-9. On a creator's page (RT-5) the menu lists only that creator's restaurants.

MN-10. Each word has a tap area at least 44 px tall.

MN-11. Record menu_tapped with the restaurant id.

Logo

DS-45. The mark centred at the top of the screen is the HelloDrop logo: the red speech bubble with white "hello DROP" lettering and the drop in the O, tilted slightly, about 40 px tall. It replaces the plain text wordmark. Nothing sits to its left, and the only other item on that row is the "?" button at the right. Tapping the logo returns to the first drop in the feed.

Tests added

T-43. Given a restaurant with two live drops, when the second pill is tapped, then name, price, count, button, when-and-where line, video and address all show the second drop, and the highlighted menu word is unchanged.

T-44. Given the second pill is selected, when the customer swipes to the next restaurant and back, then the second pill is still selected.

T-45. Given a creator link to the second drop of a two-drop restaurant, when it opens, then that restaurant is first and the second pill is selected.

T-46. Given 9 passes left and another customer pays, then within 30 seconds the line reads "8 left" without a reload.

T-47. Given 1 pass left and another customer pays while this customer is viewing, then the line reads "Sold out in {duration}" and the button reads "Tell me next time".

T-48. Given a $32 drop, then the line shows "$32" and the button shows "Claim for $32".

T-49. Given the customer swipes slowly from the first restaurant to the second, then the highlighted menu word changes at the half-way point.

T-50. Given a feed with one restaurant, then no menu is shown.

## 20. The top of the screen, final

The top of the drop screen is one row and nothing else. This replaces DS-4, DS-40's entry point, DS-45 and MN-1's "under the logo".

TOP-1. One row, left to right: a small HelloDrop mark, then the food menu words.

TOP-2. The mark is the red speech bubble with the white drop inside, about 34 px wide, with no lettering. It is the only brand element on the drop screen.

TOP-3. Tapping the mark opens the about sheet: the full "hello DROP" logo, how drops work, the general DropList signup, and the links for restaurants and creators. There is no separate "?" button.

TOP-4. There is no progress line, no wordmark, no label and no other control at the top.

TOP-5. The row sits on a soft dark fade so it stays readable over any video.

TOP-6. The full logo with lettering appears in three places only: the about sheet, the pass, and link previews.

T-51. Given the drop screen, then the top holds exactly one mark and the menu words, and tapping the mark opens the about sheet.

## 21. How creators share links on Instagram

A creator's link reaches followers in four ways. A link in a Reel or post caption cannot be tapped on most accounts, so the product must make the other four easy.

Where the creator shares

Which link

Works for all accounts

Story, with the link sticker

Drop link /@{handle}/{drop}

Yes

Link in bio

Creator page /@{handle}

Yes

Direct message, group chat or broadcast channel

Drop link

Yes

Reel or post: "comment a keyword", then the link arrives by DM

Drop link

Yes, with a DM automation tool

Tappable link on a Reel or post itself

Drop link

Not assumed. Reported as limited to paid Meta subscriptions; confirm before relying on it

What the creator dashboard gives them

SH-1. For each tagged drop, two Copy buttons: "Copy drop link" and "Copy my page link". Each shows a short note on where it goes: Stories and DMs for the drop link, bio for the page link.

SH-2. A keyword per drop, shown beside the links, for comment-to-DM. It is one word in capitals, 3 to 10 letters, unique across live drops in the area, for example TACO. It is generated from the drop's short name and can be edited by an admin.

SH-3. A ready-to-paste DM for that keyword: one line naming the drop, then the creator's drop link. The text is editable copy and contains no price.

SH-4. A ready-to-paste caption line: "Comment {KEYWORD} and I'll send you the link." followed by the paid-partnership reminder from CR-29.

SH-5. HelloDrop does not run the DM automation in this build. The creator sets the keyword and message up in their own tool. Sending DMs on a creator's behalf is out of scope.

SH-6. A short how-to in the dashboard covering the four ways above, in that order.

Link previews

SH-7. Every drop link and creator link returns preview data that chat apps read: the drop's poster image at 1200 by 630 px, the title "{Drop name} at {Restaurant}", and the description "${price}. Limited batch." Creator links add "HelloDrop partner".

SH-8. The preview image is the food, not the logo. It is generated when a run is approved and regenerated when the run's poster or price changes.

SH-9. A creator page link previews with the creator's avatar, "Drops picked by @{handle}" and "Limited batches near {area}".

SH-10. Preview data is in the first server response and does not depend on script, because chat apps do not run it.

SH-11. A sold-out or closed drop keeps its preview and its page (RP-2). It never previews as an error.

Inside Instagram's browser

A link tapped in Instagram opens in Instagram's own in-app browser, which does not share cookies with Safari or Chrome.

SH-12. The whole flow, from landing to pass, must work inside the in-app browser with no step that requires leaving it.

SH-13. Detect when wallet payment is not available and show the card form with one mobile number field at once (CL-3). Never show a wallet button that does nothing.

SH-14. When wallet payment is unavailable, offer a secondary "Open in browser" link on the checkout sheet. The address it opens carries a short-lived signed token for the creator visit, so attribution survives the move. The token is valid for 30 minutes and for one use.

SH-15. Attribution inside the in-app browser follows section 10 unchanged. Capturing the phone number there (Remind me, DropList, checkout) is what lets a later claim in another browser be credited (AT-6, AT-7).

SH-16. The pass text message is the customer's way back. Its link opens the pass in the phone's default browser without needing the in-app browser's cookies (CL-14).

SH-17. Record the browser type on each visit (in_app_instagram, in_app_other, standard) so claim rates can be compared.

To verify on real phones before launch

☐ Apple Pay and Google Pay inside Instagram's in-app browser, on a current iPhone and a current Android phone

☐ The link sticker, bio link and DM link each open the drop with the right preview

☐ Whether tappable links on Reels and posts are available to the first creators' accounts

☐ The same checks in TikTok's and Facebook's in-app browsers

Tests added

T-52. Given a drop link is fetched with scripts disabled, then the response contains the preview image, title and description for that drop.

T-53. Given a creator link, then its preview description includes "HelloDrop partner".

T-54. Given a browser with no wallet payment, when the customer taps Claim, then the card form and one mobile number field are shown and no wallet button appears.

T-55. Given a follower opens marco's link in an in-app browser and taps "Open in browser" within 30 minutes, when she claims in the second browser, then the claim is attributed to marco.

T-56. Given that token is used a second time or after 30 minutes, then it grants no attribution.

T-57. Given two live drops in one area, then their keywords differ.

## 22. Corrections from the second review

These close gaps found in a second outside review. Earlier lines that conflicted have been corrected in place.

Holds are not sales

CL-38. A run keeps two counters: paid_count and held_count. Remaining to show equals quantity minus both. Turning a hold into a paid claim moves one from held_count to paid_count and never counts twice.

CL-39. A run is sold out only when paid_count equals quantity. sold_out_at is the time of the last payment. A hold never produces a sold-out state or a "Sold out in" time.

CL-40. When every remaining pass is held but not all are paid, the face shows "All being claimed" in place of the count, and the button reads "Check again". The screen rechecks every 10 seconds and returns to "Claim for ${price}" the moment a hold is released.

Condition

Status fact

Button

Passes available

{n} left

Claim for ${price}

All remaining passes held

All being claimed

Check again

All passes paid

Sold out in {duration}

Tell me next time

Creator credit is separate from the address

RT-18. Credit lives in the attribution record (section 10), never in the address. After arriving on a creator link, a swipe to a drop that creator has tagged shows /@{handle}/{drop}. A swipe to any other drop shows that drop's plain address.

RT-19. In both cases the creator's credit continues under the 7-day rule. Reloading or sharing a plain address does not remove it.

RT-20. RT-12 still applies to a fresh arrival: a creator-form link for a drop the creator has not tagged redirects to the plain link and starts no new credit.

DropList has three scopes

What the customer did

Scope stored

Texts they get

Remind me on a scheduled run

That run only (run_id)

One, when that run opens

Tell me next time, or the heart in details

That restaurant

One per new run at that restaurant

Join DropList at checkout, or the signup in the about sheet

Their area

One per selected new drop in the area, at most 3 a week

DL-8. Store the scope on each request: run, restaurant or area. The customer sees no preference screen.

DL-9. A reminder is tied to one run. A new run of the same drop needs a new reminder, unless the customer follows the restaurant.

DL-10. A customer gets at most one text per run, whichever scopes match.

DL-11. STOP ends all three. Unfollowing a restaurant from the details heart ends only that one.

DL-12. Ticking Join DropList at checkout stores the area scope and a follow for that restaurant.

DL-13. Wording never promises an advantage that is not built. Until early access exists, sold-out copy reads "Be the first to hear about their next Drop."

My passes

MP-1. The about sheet has a "My passes" entry. Nothing is added to the drop screen.

MP-2. On the browser that made a claim it shows only the passes bought in that browser. On any other browser the customer enters their mobile number and a text code first. A phone number alone never shows a pass.

MP-3. The list shows upcoming passes first, then used and expired ones, each with drop name, restaurant, date and status.

MP-4. A pass always shows the run it was bought for: that run's date, price and use window, even after the drop has a newer run.

Dine-in passes

DI-1. Dine-in is behind DINE_IN_ENABLED. The data model supports both formats either way.

DI-2. A dine-in run stores the days of the week and the daily hours it can be used, as well as the first and last date. "Mon-Thu, Jan 4-14, 5-9 PM" is enforced exactly at redemption.

DI-3. A dine-in run states how many people one pass covers (covers), shown in details and on the pass.

DI-4. No table booking is made. Details and pass carry the line "Walk in. Seating is first come, first served."

DI-5. If the restaurant cannot seat a pass holder on a valid day, staff mark the pass "could not seat" on the cashier page. The customer chooses a refund or another valid day.

DI-6. A cashier scan outside the allowed days or hours is refused with the next valid time.

Attribution across devices

AT-21. When the claiming customer's phone is verified, the server decides credit from all visits linked to that customer on any device, plus this browser's visits, on one timeline. It applies the 24-hour protection and last-link-wins rules to that timeline. The cookie is one input, not the answer.

AT-22. A phone number typed into a form does not link devices until it is verified as defined in VF-1.

AT-23. Example: Monday, Marco's link on a phone. Wednesday, Priya's link on a laptop where the customer is verified. Thursday, a claim on the phone. Priya is credited, because hers is the latest qualifying visit.

Payouts

EA-12. Every transfer is sent with the payment provider's idempotency key set to the payout id, so a retry after a crash cannot pay twice.

EA-13. A payout moves through created, sending, sent, failed. A job reconciles every payout in sending against the provider before any retry.

EA-14. Earnings have a fifth state, held, for manual review (AT-20). Held earnings are excluded from payouts until released or voided.

Smaller corrections

SW-16. The switch shows the restaurant's two best-ranked drops. Live and scheduled runs rank above sold-out ones, so an older sold-out drop is dropped from the switch when two newer ones exist.

DS-46. A cancelled run is never shown. The drop falls back to its previous run's state, or leaves the feed if it has none. Buyers are refunded and told by text (CL-20).

DS-47. The when-and-where line shows a weekday and time for dates within 6 days, and the calendar date beyond that. Travel time appears only when the customer has shared location and a route time is available.

CL-42. Checkout shows the format beside the time ("Thursday, 5-8 PM · Restaurant pickup") and the line "No HelloDrop service fees." under the total.

PR-1. The events table is for totals only. It is not used to target individuals, is kept 90 days, and carries a customer id only on claim, pass and DropList events. This is consistent with DL-7.

RV-3. The current app lets a customer buy 1 to 4 of a drop. This document specifies one pass per phone number. Do not change the existing quantity flow without an explicit yes.

DS-48. One restaurant per cuisine and the 7-restaurant limit are pilot settings. Before an area passes 7 good restaurants, decide how the rest are discovered. Do not build that navigation now.

Setting added

Setting

Default

DINE_IN_ENABLED

off until the owner decides (section 24). A dine-in drop such as a thali pass needs it on

Tests added

T-58. Given 1 pass left and a customer holding it in checkout, then other customers see "All being claimed" and "Check again", and the run is not sold out.

T-59. Given that hold expires unpaid, then within 10 seconds other customers see "1 left" and "Claim for ${price}".

T-60. Given a hold becomes a paid claim, then paid_count rises by one, held_count falls by one and remaining is unchanged.

T-61. Given a follower arrived on marco's taco link and swipes to the pizza, then the address is the pizza's plain address and a claim there is still credited to marco.

T-62. Given a reminder set on run 3 of a drop, when run 4 is scheduled, then no reminder text is sent for run 4 unless the customer follows the restaurant.

T-63. Given a customer matches a run by both restaurant follow and area list, then they receive one text for that run.

T-64. Given a pass bought for run 3, when run 4 is live, then My passes shows run 3's date, price and use window.

T-65. Given a different browser, when a phone number is entered without the text code, then no pass is shown.

T-66. Given a dine-in pass valid Mon-Thu 5-9 PM, when it is scanned on Saturday, then it is refused with the next valid time.

T-67. Given the example in AT-23, then the claim is attributed to priya.

T-68. Given a transfer succeeded but the app crashed before recording it, when the payout job reruns, then the creator is paid once.

## 23. Discovery beyond the pilot

This section is not part of the first build. It records how discovery grows when an area has several good restaurants in one cuisine, so the pilot is built in a way that does not block it.

Discovery is cuisine-first. In the pilot each cuisine has one restaurant, so a menu word is both a cuisine and a restaurant. At scale a menu word becomes a filter, and the one-drop-per-screen experience stays exactly as it is.

The two modes

Pilot mode

Filter mode

When

Every cuisine in the area has one restaurant

Any cuisine in the area has two or more

Menu words

One per restaurant

One per cuisine, each shown once

Tapping a word

Jumps to that restaurant

Narrows the feed to that cuisine's restaurants

Default feed

Every restaurant, up to 7

A curated set of up to 7, described below

Setting

ONE_RESTAURANT_PER_CUISINE on

off

Filter mode rules

SC-1. The default feed is called the main feed. It holds at most 7 restaurants, ordered by the same rule as today (DS-17).

SC-2. The main feed is spread across cuisines: no cuisine takes more than 2 of the 7 places while another cuisine with a live or scheduled drop has none.

SC-3. Tapping a cuisine word narrows the feed to that cuisine. The feed then holds every restaurant of that cuisine with a current run, in the same order rule, with no limit of 2.

SC-4. The chosen word is highlighted as today and carries a small count, for example "Indian 5". Tapping it again returns to the main feed.

SC-5. Swiping, the two-drop switch, swipe-up details, the button and checkout are unchanged in both feeds.

SC-6. A direct drop link opens with that restaurant first in the main feed, whether or not it would otherwise have a place there.

SC-7. A creator page (RT-5) is unaffected: it shows that creator's drops.

SC-8. An area changes mode by itself when its second restaurant in any cuisine is activated, or when it passes 7 restaurants (FM-39). No redesign and no new screen is involved.

Staying a curated platform, not a directory

SC-9. HelloDrop approves every restaurant and every run, at any scale.

SC-10. Each area has a ceiling on runs that are live at the same time (MAX_LIVE_RUNS_PER_AREA, starting at 12). Beyond it, new runs are scheduled into the next free opening rather than added.

SC-11. When restaurants outnumber openings, HelloDrop's calendar gives each approved restaurant a fair turn. Position is never sold (DS-19).

SC-12. There is no search box, no list view, no map, no ratings and no sort control.

SC-13. Before filter mode is needed, prefer splitting a large area into two smaller ones by distance, so each feed stays short.

What the pilot build must respect

SC-14. Store cuisine_label on the restaurant and treat the menu as a list built from the feed, never as fixed items.

SC-15. Keep the feed query separate from the menu, so a cuisine filter can be added as one extra condition.

SC-16. Do not write logic that assumes one restaurant per cuisine anywhere except the activation check behind the setting.

## 24. Third review: decisions, payment states and remaining gaps

The visual design is frozen. This section settles the remaining engineering gaps and lists the three decisions only the owner can make.

Owner decisions needed before payments are built

Decision

Options

Built as until decided

Quantity per customer

One pass per phone number, or the current 1 to 4

Existing 1 to 4 flow left untouched (RV-3)

Formats at launch

Pickup only, or pickup and dine-in

Pickup only; dine-in behind DINE_IN_ENABLED

Payment integration

Hosted checkout page, or checkout embedded in the sheet

Hosted (PAY-2)

Payment integration

PAY-1. Shared payment links cannot hold a pass for one customer, so they cannot meet CL-7. Each claim needs its own checkout session created by the server after the hold is taken.

PAY-2. Hosted mode (CHECKOUT_MODE = hosted, the default): the checkout sheet shows the summary and the DropList box, then sends the customer to the payment provider's hosted page for that session, and back to the pass. This reuses most of a hosted-checkout setup.

PAY-3. Embedded mode (CHECKOUT_MODE = embedded): wallet buttons and the card form sit inside the checkout sheet, giving the two-tap claim in CL-34. This is a larger change and can follow the first launch.

PAY-4. The provider's hosted sessions cannot be set to expire sooner than 30 minutes. The 5-minute hold is therefore enforced by HelloDrop: when a hold ends, the server expires the session through the provider's API.

PAY-5. Before building either mode, inspect the current payment code and state which parts are reused and which are replaced. Do not remove the working flow until the new one passes T-10 to T-15 and T-69 to T-74 on staging.

The payment and inventory state machine

This table is the single authority. Where CL-7, CL-21 to CL-28 or CL-38 to CL-40 differ from it, this table wins.

From

Event

To

Counters

Money and messages

available

Customer opens checkout and a pass is free

held

held +1

Session created

held

Payment succeeds while the hold is valid, including a hold that runs up to 5 minutes past closes_at

paid

held -1, paid +1

Pass issued and texted

held

Payment fails, customer leaves, or 5 minutes pass

released

held -1

Session expired at the provider

released

Payment succeeds late, run live, a pass is free

paid

paid +1

Pass issued and texted

released

Payment succeeds late, no pass free or run not live

refunded

none

Full refund at once, text sent

paid

Cashier scans the pass

used

none

Earning becomes payable

paid

Run cancelled, or admin refund

refunded

paid -1

Full refund, text sent, earning void

PS-1. At closes_at no new hold can start. Holds already open may finish within their 5 minutes.

PS-2. At closes_at plus 5 minutes no hold remains. The final count is confirmed and sent under PS-8 to PS-11, which decide by when a payment completed, not when its notice arrived.

PS-3. A refund before closes_at returns the pass to available. After closes_at it does not.

PS-4. Every transition is one database transaction and is safe to repeat.

PS-5. The 15-minute reconciliation (CL-26) checks each successful payment against this table and repairs any that fit no row.

When a phone number counts as verified

VF-1. A number is verified only when its holder has entered a code texted to it, or has replied YES to a confirmation text sent to it.

VF-2. A number supplied by a payment wallet or typed into a form is unverified. It may receive the pass text and order messages, and nothing else.

VF-3. A text code is required before: showing My passes on a new browser, transferring a pass, linking visits across devices for creator credit, and creator sign-in.

VF-4. Opening a pass link shows that one pass and nothing else. It does not verify the number and never unlocks My passes (PX-1).

Pass transfers

PT-1. Only the verified holder can transfer, from the pass screen.

PT-2. Only an unused, unexpired, unrefunded pass can be transferred, and only once.

PT-3. The recipient must not already hold a pass for that run when the quantity limit is one.

PT-4. The recipient gets a new pass address and code by text. The old address and code stop working at once.

PT-5. Transfers are off by default (PASS_TRANSFER_ENABLED) and are not needed for first launch. Copy that mentions sending a pass to a friend is hidden while it is off.

Payout locking

EA-15. When a payout is created, each earning in it is stamped with that payout's id in the same transaction. An earning with a payout id is never selected for another payout.

EA-16. If a payout fails, its earnings are released by clearing the payout id, and only after reconciliation confirms no money moved.

Empty feed

EF-1. When an area has no live, scheduled or recently sold-out run, the screen shows the logo mark, the line "No Drops near {area} right now", and one DropList signup: a mobile number field and "Tell me when one opens".

EF-2. There is no menu, no placeholder card and no sample content.

EF-3. If the next area over has drops, add one line under the signup: "See Drops in {other area}".

Direct links are never blocked by limits

RT-21. A valid drop link always opens that drop, even when its restaurant is outside the 7-restaurant limit, outside a cuisine filter, or would otherwise be left out. It is added to the feed as the first slide for that visit.

RT-22. A drop link fails only when the drop is retired (RT-13) or the restaurant is paused, and then it redirects rather than erroring.

Creator fee

EA-17. CREATOR_FEE_CENTS stays a setting and is described to creators as the pilot rate. Review it after 10 runs using new customers per dollar paid and their 30-day repeat rate.

Launch order

Drop experience: video, swipe, food menu, two-drop switch.

Purchase: checkout, hold, payment, pass, pickup redemption.

DropList: optional enrolment, restaurant follows, notifications, consent.

Creator distribution: permanent links, verified attribution, creator reporting.

Creator payments: manual first, automated after reconciliation is proven.

Settings added

Setting

Default

CHECKOUT_MODE

hosted

PASS_TRANSFER_ENABLED

off

Tests added

T-69. Given a hold ends unpaid, then the provider session is expired and cannot be paid.

T-70. Given a payment succeeds 7 minutes after checkout opened and a pass is free, then a pass is issued. Given no pass is free, then a full refund is made and a text is sent.

T-71. Given closes_at has passed by 6 minutes, when a payment succeeds, then it is refunded and the restaurant's final count is unchanged.

T-72. Given a refund 1 hour before closes_at, then that pass is available again.

T-73. Given a number supplied only by a wallet, then it receives the pass text, and My passes on another browser still asks for a code.

T-74. Given anyone opens a pass link, then that one pass is shown and My passes still asks for a code.

T-75. Given a used pass, then transfer is unavailable. Given the recipient already holds a pass for that run, then the transfer is refused.

T-76. Given an earning already in a payout that is sending, when the payout job runs again, then that earning is not in any second payout.

T-77. Given an area with no runs in the last 14 days, then the empty screen shows the signup and no menu.

T-78. Given an area with 9 active restaurants, when a link to the ninth by rank opens, then its drop is the first slide.

## 25. Filter mode in detail

This section specifies filter mode fully. It refines SC-1 to SC-8 in section 23, and where they differ this section wins. The reference for look and behaviour is the mockup titled "HelloDrop at scale mockup", which shows 13 sample restaurants in one area.

Filter mode is phase P5. It is built after the first launch, and an area switches to it by itself when its second restaurant in any cuisine goes live (SC-8). The pilot build must still follow SC-14 to SC-16 so nothing has to be rebuilt.

Worked example (used by the tests below)

Cuisine

Restaurants

In the main feed

Mexican

4

2

Indian

5

2

Pizza

2

2

BBQ

1

1

Dim sum

1 (sold out)

0

Total

13

7

The menu

FM-1. The menu shows each cuisine once, as a plain word. A cuisine appears when at least one of its restaurants has a run that belongs in the feed: live, scheduled, or sold out within 14 days.

FM-2. Cuisine order is the order in which each cuisine first appears in the area's full ranked list (DS-17). It does not change when a filter is chosen.

FM-3. The menu has two visual states for a word, and they must be easy to tell apart.

State

When

Look

Here

Main feed, and this is the cuisine of the restaurant in view

White, bold, no background

Picked

The customer tapped this cuisine

Solid white pill, dark bold text, followed by the count in grey, for example "Indian 5"

FM-4. While a cuisine is picked, the other words drop to 60% strength. No word shows the "here" state.

FM-5. The count is the number of restaurants in the filtered feed for that cuisine. It is shown only on the picked word, never in the main feed.

FM-6. The menu scrolls sideways when it is wider than the screen and keeps the here or picked word in view.

FM-7. Words are at least 34 px tall with a tap area of at least 44 px.

The main feed

FM-8. The main feed is what opens by default. It takes the area's full ranked list and keeps the first 7 restaurants, skipping any restaurant whose cuisine already has 2 places.

FM-9. If fewer than 7 are chosen that way and restaurants remain, fill the remaining places from the skipped ones in rank order.

FM-10. As the customer swipes, the here state moves to the cuisine of the restaurant in view, at the half-way point of the swipe.

FM-11. A cuisine with no place in the main feed still appears in the menu and is reached by tapping it. In the example, Dim sum is such a cuisine.

A filtered feed

FM-12. Tapping a cuisine replaces the feed with every restaurant of that cuisine that has a run belonging in the feed, in rank order, with no limit of 2 and no limit of 7.

FM-13. If the restaurant in view belongs to the tapped cuisine, the filtered feed opens on it. Otherwise it opens on the first.

FM-14. Tapping the picked word again returns to the main feed. If the restaurant in view is in the main feed it stays in view. Otherwise the main feed opens at its start.

FM-15. Tapping a different cuisine while one is picked switches straight to that cuisine's feed.

FM-16. The change of feed is instant, with no sideways slide, so it never reads as a swipe.

FM-17. A filter with one restaurant is allowed and shows "BBQ 1". Swiping does nothing further and no end marker is shown.

FM-18. The first time a customer picks a cuisine, show one short message for about four seconds: "Showing all 5 Indian restaurants. Tap Indian again to see everything." Never show it again on that browser.

FM-19. The filter is kept for the visit. Opening a details sheet, checkout or pass and closing it returns to the same feed and restaurant.

FM-20. The filter is not kept between visits and is not part of any shared link. A link always opens the main feed with its drop first (SC-6, RT-21).

What does not change

FM-21. One restaurant per screen, the face of a drop, the two-drop switch, swipe-up details, the single button, checkout, the pass and all creator rules are identical in both feeds.

FM-22. Creator credit is unaffected by filtering. A follower who arrives on a creator link and then filters is still credited to that creator (RT-18, RT-19).

FM-23. A creator's page (RT-5) shows a menu built from that creator's drops only. If those span one cuisine, no menu is shown (MN-8).

Optional location line

FM-24. A single small line under the menu may state where the customer is: "Main feed · 7 of 13 restaurants" or "Indian · 5 restaurants". It is behind SHOW_FEED_LINE, default on for the first two months of filter mode. Then decide from real use whether to keep it.

Events

FM-25. Record cuisine_picked and cuisine_cleared with the cuisine and the number of restaurants shown.

Tests added

T-79. Given the example area, when the main feed opens, then it holds 7 restaurants with at most 2 from any cuisine, in rank order.

T-80. Given the main feed, when the customer swipes from a Mexican restaurant to an Indian one, then "Indian" becomes bold at the half-way point and no word is a pill.

T-81. Given the main feed, when "Indian" is tapped, then the feed holds 5 restaurants, "Indian" is a white pill reading "Indian 5", and the other words are faded.

T-82. Given the customer is viewing an Indian restaurant in the main feed, when "Indian" is tapped, then the same restaurant is still in view.

T-83. Given "Indian" is picked, when it is tapped again, then the main feed returns with 7 restaurants and no pill.

T-84. Given "Indian" is picked, when "Pizza" is tapped, then the feed holds the 2 pizza restaurants and the pill reads "Pizza 2".

T-85. Given Dim sum's only restaurant is sold out and not in the main feed, when "Dim sum" is tapped, then that restaurant is shown with "Tell me next time".

T-86. Given a filtered feed, when the customer opens and closes checkout, then the same filter and restaurant are shown.

T-87. Given a drop link for the fifth-ranked Indian restaurant, when it opens, then that drop is the first slide of the main feed and no cuisine is picked.

T-88. Given a follower arrived on a creator link, when she picks a cuisine and claims a drop there, then the claim is credited to that creator.

T-89. Given an area where every cuisine has one restaurant, then the menu behaves as in the pilot: tapping a word jumps to that restaurant and no pill or count appears.

T-90. Given the first-time message has been shown once, when a cuisine is picked again, then no message appears.

## 26. Filter mode: returning, areas and limits

These close the gaps found when the at-scale mockup was reviewed. They add to section 25.

Returning to everything

FM-26. While a cuisine is picked, the menu gains one extra word at its start: "All". It is white and bold, at full strength.

FM-27. Tapping "All" returns to the main feed, exactly as tapping the picked word again does (FM-14). Both ways stay available.

FM-28. "All" is not shown in the main feed, and never in pilot mode.

FM-29. The HelloDrop mark keeps its single job of opening the about sheet (TOP-3). It does not double as a way back, because one control with two behaviours is harder to learn than one extra word.

FM-30. The first-time message (FM-18) reads: "Showing all 5 Indian restaurants. Tap All to see everything."

Changing area

AR-1. The about sheet shows the current area with a "Change" action, for example "Prosper · Change".

AR-2. Change opens a short list of active areas, nearest first when location is shared, otherwise alphabetical. There is no map and no search.

AR-3. Choosing an area reloads the main feed for it, clears any cuisine filter and is remembered on that browser for later visits (RT-8).

AR-4. Changing area does not change DropList scopes already saved. The sheet offers "Also get texts for {new area}" as one optional tick.

AR-5. Creator credit is unaffected by a change of area (AT-10).

Activation guard

FM-31. ONE_RESTAURANT_PER_CUISINE cannot be turned off for an area until filter mode is released, recorded by FILTER_MODE_RELEASED.

FM-32. Until then, activating a second restaurant with a cuisine already present in the area is refused with the reason: "Filter mode is not released. This area already has an {cuisine} restaurant."

Direct links and the limit of 7

FM-33. A direct drop link to a restaurant outside the main feed adds it as an eighth slide, placed first. It does not replace any of the 7.

FM-34. That extra slide lasts for the visit. Its cuisine's menu word behaves normally.

Large cuisines

FM-35. A feed loads its first 5 restaurants in full, then the next 5 each time the customer comes within 2 slides of the end of what is loaded.

FM-36. Only the slide in view and the next one hold a video. Slides further away hold a poster only (DS-34).

FM-37. When one cuisine in an area passes 12 restaurants, an admin notice recommends splitting the area (SC-13).

Counts

FM-38. Every count in the menu and in the location line is a count of distinct restaurants. A restaurant with two drops counts once.

Settings added

Setting

Default

FILTER_MODE_RELEASED

off

SHOW_FEED_LINE

on, reviewed after two months of filter mode

Tests added

T-91. Given "Indian" is picked, then "All" is the first menu word. When "All" is tapped, then the main feed returns and "All" is no longer shown.

T-92. Given the main feed, then no "All" word is shown.

T-93. Given filter mode is not released, when a second Indian restaurant is activated in an area that has one, then activation is refused with the stated reason.

T-94. Given a link to a restaurant ranked ninth, when it opens, then the feed holds 8 slides with that restaurant first.

T-95. Given a cuisine with 25 restaurants, when it is picked, then 5 restaurants load, and 5 more load as the customer nears the fifth.

T-96. Given Saffron Table has two drops, then it adds 1 to the Indian count.

T-97. Given the customer changes area in the about sheet, then the new area's main feed loads with no cuisine picked, and the choice is remembered on the next visit.

## 27. Final rule fixes before build

The visual design is frozen. These are business rules and consistency fixes from the last review. Two earlier lines were corrected in place: the held-to-paid row of the state machine, and SC-8.

More than 7 restaurants with no shared cuisine

FM-39. An area enters filter mode when either is true: a cuisine has two or more restaurants, or the area has more than 7 restaurants in the feed. With 8 restaurants in 8 cuisines, the main feed shows 7 and every cuisine word still reaches its restaurant.

FM-40. In that case a picked cuisine shows a count of 1, and "All" returns to the main feed as usual.

Payment cutoff

PS-6. A customer whose hold began before closes_at can finish paying until that hold ends, which may be up to 5 minutes after closes_at. Such a payment issues a pass.

PS-7. Only a payment that succeeds with no valid hold after closes_at is refunded (PS-2). The restaurant's final count is sent after the last hold has ended.

When a number may receive marketing texts

DL-14. A number is eligible for DropList marketing texts only when both are true: the customer gave consent (ticked the box, tapped the heart, or submitted a signup), and the number is verified under VF-1.

DL-15. When the DropList box was ticked at checkout, the pass text carries one extra line: "Reply YES for DropList texts." Marketing eligibility starts when the customer replies YES.

DL-16. A number typed into "Remind me", "Tell me next time" or the general signup gets one confirmation text at once: "HelloDrop: reply YES to get texts about Drops. Reply STOP to cancel." Eligibility starts when the customer replies YES.

DL-17. An unconfirmed request is kept for 7 days and then deleted. No reminder or marketing text is sent to an unconfirmed number.

DL-18. The screen says "Check your texts to confirm" after such a request, in place of "You're on the list", until confirmation arrives.

One limit on all marketing texts

NC-1. A customer receives at most 3 marketing texts in any 7 days, across the area list and every restaurant they follow (MAX_MARKETING_TEXTS_PER_WEEK).

NC-2. When more runs qualify than the limit allows, send in this order: restaurants the customer follows, then restaurants they have bought from, then the rest of the area by rank.

NC-3. A one-time "Remind me" text the customer asked for does not count toward the limit. Pass and order texts never count.

NC-4. No marketing text is sent between 9 PM and 9 AM in the area's time zone. A text due in that window waits until 9 AM, and is dropped if its run has closed by then.

Cuisine names

CU-1. Cuisines are a fixed list managed by HelloDrop, each with an id, a slug and a display label of at most 12 characters. A restaurant points to one cuisine id. Free-text cuisine labels are not allowed.

CU-2. This replaces the free-text cuisine_label field on the restaurant (section 5). Menu words come from the cuisine's display label.

CU-3. Adding or renaming a cuisine is an admin action. "Indian", "South Indian" and "Indian Food" cannot coexist by accident.

Feed stability

FS-1. The order of restaurants is fixed when a feed is built and does not change while the customer is on it, even when counts change or a drop sells out.

FS-2. Counts, status facts and buttons still update live in place (FL-7, FL-9).

FS-3. The order is recalculated on the next visit, on a change of area, or when a cuisine is picked or cleared.

Feedback after pickup

FB-1. Two hours after a pass is used, the customer gets one text: "How was your {drop name}? Reply 1 great, 2 okay, 3 not good." It counts as an order message, not marketing.

FB-2. Only a used pass can produce feedback, so every answer comes from a real buyer. One answer per claim.

FB-3. Answers are never shown to customers. There are no public ratings or reviews.

FB-4. Answers appear on the admin run page and feed the restaurant's approval record (TP-2) and the creator quality view (AD-8).

FB-5. A reply of 3 prompts one follow-up, "Sorry to hear that. What went wrong?", and flags the run for an admin to review.

Restaurant sourcing

SO-1. Finding and vetting restaurants is a separate workstream from this document and has its own owner. Nothing here depends on it being automated. For the pilot it is done by hand.

Settings added

Setting

Default

MAX_MARKETING_TEXTS_PER_WEEK

3

QUIET_HOURS

9 PM to 9 AM local

FEEDBACK_DELAY_MINUTES

120

Tests added

T-98. Given 8 restaurants in 8 cuisines, then the main feed holds 7, all 8 cuisine words are shown, and tapping the eighth shows its restaurant with a count of 1.

T-99. Given a hold that began 2 minutes before closes_at, when payment succeeds 2 minutes after closes_at, then a pass is issued and the restaurant's final count includes it.

T-100. Given a number typed into "Tell me next time" and not confirmed, when that restaurant's next run goes live, then no text is sent.

T-101. Given the same number after replying YES, then the text is sent.

T-102. Given a customer who follows 5 restaurants that all go live in one week, then they receive 3 marketing texts that week.

T-103. Given a marketing text due at 10 PM, then it is sent at 9 AM the next day, or not at all if the run has closed.

T-104. Given a customer is on the third slide when the first restaurant sells out, then the slide order is unchanged and the first slide shows "Sold out in {duration}".

T-105. Given a pass is used, then one feedback text is sent two hours later. Given a pass was never used, then none is sent.

T-106. Given an admin creates a restaurant, then cuisine is chosen from the fixed list and cannot be typed.

## 28. Payment cutoff, pass security and operations

These are the last findings before real payments are accepted. Eight earlier lines were corrected in place so they agree with this section. No customer-facing design changes are introduced.

Confirming the final count

A payment notice can arrive after the payment itself completed. The count sent to the restaurant must reflect payments, not notices.

PS-8. Every decision about whether a payment was in time uses the completion time recorded by the payment provider, never the time HelloDrop received the notice.

PS-9. After the last hold ends, HelloDrop asks the provider directly for the status of every session opened for that run that is not yet paid, refunded or expired. The count is final only when each one is resolved.

PS-10. Resolution has a limit of 10 minutes after the last hold ends. The final count therefore reaches the restaurant no later than 15 minutes after closes_at, by text and on the cashier page.

PS-11. prep_lead_minutes must cover this: closes_at is at least the restaurant's own preparation time plus 15 minutes before use_starts_at.

PS-12. If a session is still unresolved at the limit, the count is sent with it excluded and an admin is alerted. If it later proves to have been paid in time, the pass is issued, the restaurant is told at once that the count rose by one, and an admin confirms with the restaurant by phone. If the restaurant cannot add it, the customer is refunded in full and told before the pickup window.

PS-13. The restaurant's message states the count as final and names a contact for any change, for example "Final count: 15 Biryani Family Trays for Fri 5-8 PM."

Pass access is not account access

PX-1. A pass link opens one pass. It grants nothing else: no other passes, no purchase history, no DropList settings, no ability to transfer.

PX-2. Seeing more than one pass, on any browser other than the one that bought them, requires a text code entered in that browser. A forwarded pass link never satisfies this.

PX-3. A verified session for My passes lasts 30 days on that browser and can be ended with "Sign out".

PX-4. A pass link can be forwarded on purpose, for example to a family member collecting the order. That is allowed and is the reason a pass link must never reveal anything beyond its own pass.

A sold-out run can reopen

RO-1. If a refund before closes_at returns a pass (PS-3), the run moves from sold_out back to live in the same transaction. The face returns to "{n} left" and "Claim for ${price}".

RO-2. The run keeps first_sold_out_at. "Sold out in {duration}" always uses that first time, including if it sells out again.

RO-3. Reopening sends no DropList or reminder text. Each customer is told about a run at most once (DL-10).

RO-4. Customers who tapped "Tell me next time" while it was sold out are not told about the reopened pass. Their request stays for the next run.

When a restaurant does not deliver

What happened

Customer gets

Restaurant

Ran out of food

Full refund

Incident recorded

Wrong or incomplete item

Full refund, or a partial refund the customer accepts

Incident recorded

Closed unexpectedly

Full refund

Incident recorded, current runs cancelled

Staff refused a valid pass

Full refund

Incident recorded, admin calls the owner the same day

FX-1. Every pass has one line: "Problem with this order? Text us." It opens a text to the HelloDrop support number with the pass code filled in.

FX-2. The cashier page has a "Can't fulfil" action per pass, with a reason. It refunds the customer in full and texts them at once.

FX-3. A named person owns each incident from report to refund. For the pilot that is the owner. The aim is a reply within 15 minutes during any pickup window.

FX-4. A refund for a restaurant failure is never delayed for investigation. The customer is made whole first.

FX-5. Two incidents at one restaurant within 60 days pause that restaurant's future runs until an admin reviews it.

FX-6. Earnings on refunded claims are void (EA-3, EA-11).

Paying the restaurant

RS-1. Each run has one settlement record with these lines: gross sales, refunds and chargebacks, HelloDrop commission, payment processing, creator fees, net payout, payout status, payout reference and date.

RS-2. Net payout equals gross sales, minus refunds and chargebacks, minus commission. Processing and creator fees come out of the commission by default (PROCESSING_PAID_BY and CREATOR_FEE_SOURCE), so the restaurant sees them for information only.

RS-3. A run settles 2 days after its use window ends, so late refunds are already in the figure (SETTLEMENT_DELAY_DAYS).

RS-4. A chargeback after settlement is deducted from that restaurant's next payout and shown as its own line.

RS-5. The restaurant receives a one-page statement per run by email. No dashboard is required for the pilot.

RS-6. Reuse whatever settlement or payout code the current app has. List what exists before building any of this.

No eighth restaurant before filter mode

FM-41. Until FILTER_MODE_RELEASED is on, an activation that would put more than MAX_RESTAURANTS_PER_AREA restaurants in an area's feed is refused, whatever their cuisines.

Quantity: one model, never a mixture

The owner chooses one of two models with QUANTITY_MODEL. The builder implements exactly one. Until the choice is made, the current behaviour stays and no payment code is changed.

one_per_phone

up_to_four (current behaviour)

Checkout

"Quantity: 1", fixed

Stepper from 1 to 4, capped by what is left

Inventory held

1

The quantity chosen

Charge

Price

Price times quantity

Pass

One pass

One pass that states the quantity

Redemption

Whole pass, once

Whole pass, once. No partial redemption

Refund

Full

Full only. No partial refund

Creator fee

One per claim

One per claim, whatever the quantity

Limit

1 pass per phone number per run

4 units per phone number per run, across all claims

Status fact

"{n} left"

"{n} left", counted in units

QM-1. Under up_to_four, CL-31's fixed quantity and T-12 are replaced by the right-hand column. Everything else in this document is unchanged.

QM-2. A run may override the area's model downward: a small batch can be set to one per phone even when the area allows four.

Launch configuration

Setting

Launch value

Formats

Pickup only

Checkout

Hosted

Quantity

Existing behaviour until the owner decides

Creator fee

$1.50 pilot rate

Creator payouts

Manual

Pass transfers

Off

Trusted creators

Off

Video approval

Manual

Filter mode

After the pilot

DropList

Free, optional, verified

Tests added

T-107. Given 15 passes, 14 notices received, and one payment that completed before its hold ended but whose notice is late, when the count is confirmed, then the provider is queried and the restaurant is told 15.

T-108. Given a session still unresolved 10 minutes after the last hold, then the count is sent without it and an admin is alerted.

T-109. Given a forwarded pass link opened on another phone, then that pass is shown and My passes asks for a code.

T-110. Given a run sold out at 15 of 15 and one refund before closes_at, then the run is live with "1 left", no text is sent, and a later sell-out still reports the first sell-out duration.

T-111. Given a cashier taps "Can't fulfil", then the customer is refunded in full and texted, an incident is recorded and the creator earning is void.

T-112. Given two incidents at one restaurant in 60 days, then its scheduled runs are paused.

T-113. Given a settled run with one later chargeback, then the next payout to that restaurant is reduced by it and shows it as a line.

T-114. Given filter mode is not released and an area has 7 active restaurants, when an eighth of a new cuisine is activated, then activation is refused.

T-115. Given QUANTITY_MODEL is up_to_four and 3 units remain, then the stepper stops at 3, one pass states the quantity, and one creator earning is created.
