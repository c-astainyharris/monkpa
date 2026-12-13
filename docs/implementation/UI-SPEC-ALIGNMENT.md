# MonKpa UI and Specification Alignment
Version: 1.1
Baseline: Product & Engineering Specification v3.2 (13 Dec 2026)
Design source: `design-reference/stitch_monkpa_rental_marketplace_prototype/` (26 exported Stitch screens)
Implementation baseline: `main` at commit `099f6fafbbb878fef312c2b8a2421612cfb9511e`

## 1. Rules for implementation

1. The Product & Engineering Specification v3.0 is the functional source of truth; Stitch is the visual/layout reference.
2. A Stitch export is not proof that its screen is implemented. A screen is complete only when its route, data, permissions, error/loading/empty states, responsive behaviour and acceptance tests exist.
3. Phase 1 launch features must be implemented. Features explicitly described as later/switched-off must remain inaccessible in the UI and API until enabled in System Settings.
4. Preserve the MonKpa visual language and mobile-first intent. Do not redesign a screen without identifying a specification conflict first.
5. Do not expose owner phone numbers in public HTML or API responses. Contact reveal requires an authenticated user and server-side limits.
6. Do not publish a listing before super-admin approval. Never treat a successful build or seeded sample data as feature completion.

## 2. Stitch screen inventory and alignment

Status definitions:
- **Partial**: a route or basic UI exists, but required behaviour/data/security is incomplete.
- **Design only**: exported Stitch screen exists, but no corresponding complete application route/workflow exists.
- **Backend foundation**: related data model or API concept exists, but the complete feature is not implemented.

| # | Stitch export | Specification mapping | Current implementation status | Required work |
|---:|---|---|---|---|
| 1 | `homepage_desktop` | Guest discovery; empty-room-first; search entry; trust/freshness; safety | Partial | Align content and ranking with enabled categories, fresh listings, real badges and desktop responsive criteria. |
| 2 | `homepage_mobile` | Same as desktop; 360px mobile-first; bottom navigation; low-data | Built (mobile) | `pages/Home.tsx` follows the mockup markup: header with low-data switch, search card with location, Empty Room tile first, category tiles, featured communities from `/popular-communities`, recently confirmed rooms, verified highlight, how it works, safety banner, five-tab bar. Missing: payload budget test. |
| 3 | `search_results_desktop` | REQ-SRCH-001; County > District > Community > Category > Price; filters and sort | Partial | Add hierarchical location, price range, bedrooms, bathroom type, water, current, furnished, verified-only, sort and map-on-tap. |
| 4 | `search_results_mobile` | Same search requirements; mobile filter interaction | Built (mobile) | `pages/Search.tsx`: collapsible filter panel (category, currency, price, bathroom, water, electricity, fence, furnished, verified), sort, compact/large toggle, map on tap (pins only, no tiles), empty state, filters kept in the address. Cursor paging ("Show more") and "≈" prices with the rate used are in. |
| 5 | `listing_details_mobile` | REQ-CON-001, REQ-VER-001, REQ-RPT-001, REQ-SEO-001 | Built | `pages/ListingDetails.tsx`: gallery, availability and freshness, fixed scam warning, dated badge with what was checked, room specifications, owner card, sticky Call/WhatsApp with sign-in sheet and real reveal, six-reason report sheet, save and share. Share hands out the stable address /l/{county}/{community}/{slug}-{id}; that address serves the WhatsApp/Open Graph preview (REQ-SEO-001). |
| 6 | `location_selection_mobile` | REQ-LOC-001; county/district/community hierarchy and aliases | Built | `pages/SelectLocation.tsx`: alias quick filter, County → District → Community from the gazetteer API, recent locations, popular communities, sticky confirm. |
| 7 | `sign_in_otp_mobile` | REQ-AUTH-001; OTP request/verify and secure sessions | Built | `SignIn.tsx` in the mockup layout with the spec's 18+ confirmation and real codes (no demo code). The same steps run in the room page's sign-in sheet. |
| 8 | `safety_centre_mobile` | Safety principles; report and scam-prevention guidance | Built | `pages/Info.tsx`. The mockup's demo hotline and email are replaced by the real route: Report this listing. |
| 9 | `create_listing_wizard_mobile` | REQ-LST-001; dynamic category fields; draft and submit | Built | `pages/CreateListing.tsx`: 7 steps as in the mockup, fields from the category registry, gazetteer selects and pin, photo upload with phone-side shrinking, optional walkthrough video, preview, submitted / in line. Also edits an existing listing (`/my-listings/:id/edit`). |
| 10 | `my_listings_mobile` | REQ-LST-001; owner-only listing management and status flow | Built | `pages/MyListings.tsx`: status tabs, edit, view, still-available confirmation, close (rented/sold/withdrawn), delete, rejection reason shown. |
| 11 | `lister_dashboard_desktop` | REQ-DASH-001; views, call taps, WhatsApp taps and leads | Built | `pages/Dashboard.tsx` at `/dashboard`: welcome, attention items (confirm due/overdue with one-tap confirm, badge proof needed, needs changes with reason), listing and lead tiles (30 days), tap note, recent listing activity with per-listing figures. The sidebar links for pricing, boosts, business and agent portals are not shown (those features are switched off). |
| 12 | `availability_management_mobile` | REQ-AVL-001; confirmation, rank drop, hide and expiry | Design only | Owner confirmation and seeker request flows, signed one-use tokens, scheduled freshness transitions. |
| 13 | `favourites_mobile` | REQ-FAV-001 | Built | `pages/Saved.tsx` on GET/PUT/DELETE /favorites; hearts on every card share one saved state. |
| 14 | `contact_history_mobile` | REQ-FAV-001; user's own contact history | Built | `pages/Saved.tsx` (ContactHistoryPage) on GET /users/me/contacts; rented or hidden rooms show as no longer available. |
| 15 | `lister_analytics_mobile` | REQ-DASH-001 | Built | `/my-listings/:id/analytics`: tap note, views, phone reveals, call taps, WhatsApp taps, people who reached out, saves; performance by date for 7 or 30 days. |
| 16 | `lister_profile_settings_mobile` | User profile and account settings | Partial | `pages/Account.tsx`: name, WhatsApp number, sign out. Notification preferences wait for REQ-NOT-001. |
| 17 | `verification_info_mobile` | REQ-VER-001; Verified vs MonKpa Certified explanation | Built | `pages/Info.tsx`; example dates follow the spec (Verified 60 days, Certified 90 days). |
| 18 | `verification_request_mobile` | REQ-VER-001; verification request rules | Built | `pages/Verification.tsx` at `/my-listings/:id/verify`: requirements, listing, walkthrough video check, proof kind and private files, call window, status, staff note, more proof, badge with dates and renewal. The mockup shows a 90-day expiry for Verified; the spec's 60 days is used. |
| 19 | `admin_overview_queue_desktop` | REQ-MOD-001; super-admin review queue | Built | `pages/Admin.tsx`: live metrics, queue tabs (pending, in line, on hold), risk flags, review panel with photos, details, lister phone, history and reports; approve/reject with reason code. Charts from the mockup wait for REQ-DASH-001 data. |
| 20 | `admin_review_verification_desktop` | REQ-MOD-001 and REQ-VER-001 | Built | `pages/AdminVerify.tsx` under Review & Verify in `/admin` (super admin): queue by call time, photos and video, lister, private proof via 5-minute logged links, call checklist, ask for more proof, approve Verified or Certified (GPS within 50 m), reject, revoke, timeline. |
| 21 | `admin_reports_users_desktop` | REQ-RPT-001; admin user management | Built | `pages/AdminReports.tsx` in Admin ("Reports & Cases", "Users & Appeals"): case queue with priority, reasons and due time; case panel with listing, owner, every report and reporter, listing history and steps taken; claim for 30 minutes; dismiss, warn, hold or remove with reason code. User search by phone or name; user panel with listings and reports; restrict, suspend or restore with reason; appeals queue. The person sees decisions and appeals on Account, a notice on My listings, and a suspended notice with an appeal form at sign-in. |
| 22 | `admin_settings_audit_logs_desktop` | REQ-ADM-001; feature switches and immutable audit | Built | `pages/AdminSettings.tsx` under Settings & Audit (super admin): grouped settings and switches with defaults and last editor, change with reason and fresh authenticator code, locked MFA rule; audit log with filters, details and paging. `pages/AdminMfa.tsx`: authenticator setup (QR, key, recovery codes) and the 8-hour code check. |
| 23 | `lister_pricing_sponsored_rules_mobile` | Free first 12 months; future pay-to-post and promotions switches | Design only | Show free-period rules; keep payment/promotions controls hidden or disabled while switches are off. Never sell verification. |
| 24 | `mobile_money_payment_flow_mobile` | Future payments; `feature.payments` / `feature.paid_listings` off | Design only; switched off | Do not connect or expose payment collection in launch. Keep provider/pass-through design behind switches. |
| 25 | `business_owner_dashboard_mobile` | Lister dashboard applied to business categories | Design only | Reuse lister permissions and analytics with category-specific fields/hours/menu only where enabled. |
| 26 | `agent_dashboard_mobile` | Field-agent consent listing workflow; agent portal is later/off | Built for field agents (staff); portal off | `pages/AdminField.tsx` "Field work" in Admin: assigned communities, listings made for owners with the owner's confirmation and "Send link again", site visit with the phone's position. The wizard's last step has "For an owner I am helping" (owner number, name, how they agreed, consent). `pages/OwnerConfirm.tsx` at /owner-confirm/:token for the owner. Admin "Field agents": assign communities, figures, listings per agent. The public agent/agency portal (50+ listings) stays off. |

## 3. Specification requirements mapped to screens and implementation

| Requirement | Priority | Primary screens | Current status |
|---|---|---|---|
| REQ-AUTH-001 Phone OTP | P0 | Sign-in OTP; all protected actions | API and UI done and tested end to end: HMAC-hashed codes, per-number/per-IP limits, resend wait, lockout, rotating refresh with family revocation, httpOnly cookies, CSRF double-submit + Origin check. Missing: real SMS provider (Orange), WhatsApp delivery, new-device alert, super-admin TOTP, Redis rate limits |
| REQ-LOC-001 Gazetteer | P0 | Location selection; search; create listing; admin locations | API and data done: 15 counties, 139 districts, 165 Greater Monrovia communities with aliases; alias search; pin-in-county check on create and submit; audited super-admin edit API. Admin edit screens, community coordinates and communities outside Greater Monrovia absent |
| REQ-CAT-001 Category registry | P0 | Home; search; create listing; admin categories | Done and tested: Category.groupKey, sortOrder and fields JSON (type, required, filterable, options); disabled category → 422 category.disabled; missing required field → 422 naming it. Admin screen to edit categories waits for REQ-ADM-001 |
| REQ-LST-001 Listing lifecycle | P0 | Create wizard; My listings; admin queue | Done and tested: create, PATCH with If-Match (428/412), autosave, phone/link stripping with notice, submit checks, per-lister and daily caps, close, soft delete, material edit → pending with badge suspended. Idempotency-Key storage still to add |
| REQ-MED-001 Cloudinary media | P0 | Create wizard; verification | Done: signed Cloudinary upload (folder per listing, presets for size/format/metadata/phash, upload-signature check on register), local dev mode, 3–5 photos and 1 video limits, SVG refused, phone-side resize to 1,600 px, perceptual hash and duplicate_image flag. Cloudinary path tested by signature unit tests only (no keys in the test environment) |
| REQ-MOD-001 Review before publish | P0 | Admin queue and review detail | Done and tested: queue ordered by risk, approve/reject with reason code (422 without), status history + audit (actor, before, after, reason) in one transaction, one winner under concurrency, queued → pending next day oldest first, suspended listings cleared or removed |
| REQ-AVL-001 Freshness | P0 | Cards; details; availability screen; reminder links | Not implemented |
| REQ-VER-001 Badges | P0 | Cards; details; verification screens; admin review | Done: request, call, private proof, decisions with reasons, 60/90-day expiry job, proof deleted after 90 days, badge suspended by material edits |
| REQ-SRCH-001 Search/filter/sort | P0 | Home; desktop/mobile search | Done: FULLTEXT (natural language) on title and description plus partial words and community aliases; ranking by text, freshness, verification, completeness, named place; cursor paging { data, nextCursor, hasMore } (20, max 50); only active and needs_confirmation; p95 about 40 ms with 1,100 listings |
| REQ-CON-001 Contact | P0 | Listing details; contact history | Done and tested: POST /listings/{id}/contact-reveal (sign-in, 30/h and 100/day with Retry-After, contact_events row, number never in the listing response), tel: and pre-filled WhatsApp links, POST /contact-events for taps. Idempotency-Key header not yet stored (a repeat reveal within 24 h is free instead) |
| REQ-RPT-001 Reports | P0 | Listing details; safety; admin reports | Done and tested: six reasons, one open report per user per listing (409), moderation case per listing, high priority on scam or 3 reporters in 7 days, scam report suspends the listing behind report.scam.auto_hide, 10/day; on-hold queue clears or removes it. Two-"already rented" rule belongs to REQ-AVL-001; admin case workflow built (claim, dismiss/warn/hold/remove with reason, reporters told the outcome) |
| REQ-ADM-001 Settings/audit | P0 | Admin settings/audit | Done: TOTP for every staff role (8-hour admin sessions, replay and lock protection, recovery codes, operator reset), settings API with step-up code, reason and optimistic version, feature gates (404 when off, /config lists only enabled), audit log viewer, UPDATE/DELETE on AuditLog refused by database triggers |
| REQ-NOT-001 Notifications | P1 | Availability; lister dashboard; admin | Done: Notification queue (one row per channel, dedupe key), push and email first, SMS only for the last reminder, 5 texts a day per person, quiet hours 22:00–06:00, 3 attempts with backoff then failed, Orange SMS, SMTP email, Web Push with service worker; Account → Notifications; admin Messages log with retry |
| REQ-CUR-001 USD/LRD rate | P1 | Listing cards/details; lister form; admin | Done: ExchangeRate history with source and date, admin rate card (super admin, audited), price filters convert with the latest rate, "≈" price on search cards, the listing page and as a hint on the listing form (no silent conversion), admin overview warning when no rate is newer than 7 days |
| REQ-FAV-001 Favourites/history | P1 | Favourites; contact history; listing cards | Done and tested: idempotent PUT/DELETE /favorites/{id}, GET /favorites, GET /users/me/contacts |
| REQ-DASH-001 Lister dashboard | P1 | Lister dashboard; analytics; business dashboard | Done: ListingView (once per viewer per day, hashed viewer, bots/headless/owner excluded, recorded by the page after it opens), GET /dashboard/overview and /dashboard/listings/{id}/stats (owner only), taps labelled as taps |
| REQ-SEO-001 Shareable listing pages | P1 | Listing details | Done: /l/{county}/{community}/{slug}-{id} served by the API as the app's index.html with title, price, community, current badge and first photo (1200×630 JPEG) in Open Graph tags; 301 from old titles or places; hidden listings noindex, others 404; phone numbers never in the HTML; Share uses this address |

## 4. Where the screens differ from the mockups, and why

The mobile screens copy the mockups' layout and Tailwind classes. These parts follow the specification instead:

- No demo sign-in code (123456) and no "SMS sent (simulated)"; real codes, with the 18+ confirmation the spec requires.
- Badge example dates use the spec's validity: Verified 60 days, Certified 90 days.
- Report reasons are the spec's six (the mockup shows four).
- The owner's number appears only after sign-in and reveal, never in the page.
- The converted second price ("≈ $24" beside L$4,500) shows only once the super admin has set a USD/LRD rate (REQ-CUR-001).
- No demo hotline or email on the Safety Centre; it points to "Report this listing".
- Paid listings, mobile money, agent and business dashboards stay hidden while their switches are off.
- The wizard's period choices are the spec's (Monthly, Yearly, Per night, One-time), not the mockup's Daily.

## 5. Critical design/specification corrections to preserve

- **Listing publication:** every listing waits for super-admin review while `moderation.review_all` is enabled. Draft, queued, pending, active, needs_confirmation, hidden, closed, expired, rejected and suspended are distinct states.
- **Freshness:** room listings require confirmation every 14 days; after 15 days they lose freshness/rank; after 21 days they are hidden from search; after 45 days they expire. Category-specific values come from settings.
- **Media:** 3–5 photos are required to publish. A Verified badge additionally requires a walkthrough video and admin call. Certified requires the specified site visit/check.
- **Safety:** every listing page must show “Never pay before you see the room and meet the owner.” A badge describes what was checked; it must never claim a place is safe.
- **Contact privacy:** phone numbers are never rendered in public page source. Reveal requires phone sign-in and configured per-hour/per-day limits. Call/WhatsApp events are recorded as taps.
- **Search:** empty single room is the lead category. Search is by county, district, community, category and price, with the specification's filters and sorting.
- **Low-data:** no video autoplay; video and maps load only on tap; small thumbnails; 360px layouts; respect data saver and reduced motion.
- **Switches:** chat, pay-to-post, payments, booking, reviews, AI search, agent portal, promotions, bulk upload, offline cache and disputes remain off until their readiness gates are met.
- **Payments:** MonKpa does not collect or hold renter deposits or rent. No payment workflow is active at launch.

## 6. Current route coverage (from the application entry point)

Routes: `/`, `/search`, `/location`, `/listing/:id`, `/sign-in`, `/account`, `/saved`, `/contacts`, `/safety`, `/verification`, `/create-listing`, `/my-listings`, `/my-listings/:id/edit`, `/admin`.

Missing dedicated routes: availability management screen and reminder links (REQ-AVL-001), and business and agency workspaces (switched off).

## 7. Stage 1 exit criteria

Stage 1 is complete when:
- Every one of the 26 Stitch exports is mapped to specification requirements and a route/workflow.
- Conflicts between the design and specification are recorded; the specification wins for behaviour.
- Every Phase 1 requirement has a screen owner, API dependency, permission rule and testable acceptance criteria.
- Launch features are distinguished from built-but-disabled later features.
- The approved screen map is used to guide Stage 2 schema/API work and later frontend integration.

## 8. Stage 2 dependencies identified before further UI wiring

The current schema/API is not yet aligned with the specification's full data model. Before connecting more UI, Stage 2 must assess and plan migrations for: permissions and role-permission relations; OTP challenges and rotating sessions; aliases and geospatial location data; category field schemas and freshness settings; listing county/district/slug/attributes and full status history; confirmation tokens and availability requests; verification events; listing views; moderation actions/case priority; exchange rates; immutable audit metadata/hash; idempotency keys; outbox and notifications; and required indexes/hand-written MySQL SQL.

Do not replace the current database schema wholesale. Reconcile it against existing migrations and seeded data, then add reviewed, forward-only migrations.


## Desktop and tablet layouts (December 2026)

The mockups cover phones only. From 768 px the screens use a desktop layout built from the same tokens (colours, type scale, spacing, radius) rather than a stretched phone column:

| Screen | Phone (mockup) | Tablet and desktop |
|---|---|---|
| All | Header, bottom tab bar | Top navigation with Home, Find a place, Saved, Safety, Post a listing; site footer |
| Home | Single column | Hero with search row and Empty rooms card, five type tiles, four-column communities, three-column listings |
| Search | Filters open on tap | Filter sidebar (1024 px and up), type chips, two or three result columns |
| Listing | Sticky Call/WhatsApp bar | Photos and details on the left, sticky price, owner and contact card on the right |
| Location | Stacked selects | Search and step-by-step selects on the left, chosen place and button on the right |
| Post a listing | Numbered step row, fixed bottom buttons | Step list on the left, form card with Back and Continue |
| Sign in | Single card | Short explanation beside the sign-in card |
| Saved, My listings, Account, Safety | Single column | Centred content; My listings in a card grid |

The posting form and listing page take their wording, fields, price label and periods from the listing type (`apps/web/src/ui/listingTypes.ts` and the category registry) instead of room wording.

Admin console, "Locations and categories": built as **Locations & Categories** in Admin (`pages/AdminLocations.tsx`): categories on/off with readiness, names, order and freshness days; county › district › community browser with counts, add, rename, spellings, merge and delete; the review of communities added by listers. Changes are the super admin's; admins can view.


## Later features (v3.2): screens built, shown only while their switch is on

The Stitch exports have no screens for these; they use the same components, tokens and layouts as the launch screens. While a switch is off none of these routes, links or buttons render (the pages show a "not open yet" state if opened directly), and the API answers 404.

| Feature (switch) | Routes and entry points | Admin |
|---|---|---|
| Chat (`feature.messaging`) | "Message the owner" on a listing; `/messages`, `/messages/new`, `/messages/:id`; Account → Messages | Reports & Cases → Reported chat messages |
| Reviews (`feature.reviews`) | Reviews section on the listing page (write, reply, report) | Reports & Cases → Reported reviews |
| Pay-to-post (`feature.paid_listings`) | Submit in the posting form opens `/my-listings/:id/pay`; "Paid listing" label on search cards | Settings & Audit → Payments |
| Payments (`feature.payments`) | Account → Payments (`/account/payments`) | Settings & Audit → Payments (refunds, reconciliation) |
| Booking (`feature.booking`) | "Request to book" on hotels and guest houses; `/book/:listingId`, `/bookings`, `/bookings/:id` | — |
| Promotions (`feature.promotions`) | "Promote" in My listings; `/my-listings/:id/promote`, `/promotions`; Featured strip and Sponsored line above search results | Reports & Cases → Sponsored banners to check |
| Agent portal (`feature.agent_portal`) | Account → Agent portal (`/agent-portal`) | Users & Appeals → Property agents |
| AI search (`feature.ai_search`) | "Ask in your own words" box on search | — |
| Offline cache (`feature.offline_cache`) | "You are offline" banner on every page | — |
| Disputes (`feature.disputes`) | "Open a dispute" on a booking, "Dispute" on a payment; `/disputes`, `/disputes/new`, `/disputes/:id` | Reports & Cases → Disputes |
| Bulk upload (`feature.bulk_upload`) | Account → Bulk upload (`/bulk`) for the bulk_uploader role | Users & Appeals → give the Bulk uploader role |
